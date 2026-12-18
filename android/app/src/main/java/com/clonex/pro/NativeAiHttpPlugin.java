package com.clonex.pro;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "NativeAiHttp")
public class NativeAiHttpPlugin extends Plugin {

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, HttpURLConnection> activeConnections =
        new ConcurrentHashMap<>();

    @PluginMethod
    public void startStream(PluginCall call) {
        final String requestId = call.getString("requestId");
        final String urlStr = call.getString("url");
        final String method = call.getString("method", "POST");
        final JSObject headersObj = call.getObject("headers", new JSObject());
        final String body = call.getString("body", "");

        if (requestId == null || requestId.isEmpty() || urlStr == null || urlStr.isEmpty()) {
            call.reject("Missing requestId or url");
            return;
        }

        JSObject ack = new JSObject();
        ack.put("started", true);
        call.resolve(ack);

        executor.execute(() -> runHttpStream(requestId, urlStr, method, headersObj, body));
    }

    @PluginMethod
    public void abortStream(PluginCall call) {
        final String requestId = call.getString("requestId");
        if (requestId != null) {
            HttpURLConnection conn = activeConnections.remove(requestId);
            if (conn != null) {
                executor.execute(conn::disconnect);
            }
        }
        call.resolve();
    }

    private void runHttpStream(
        String requestId,
        String urlStr,
        String method,
        JSObject headersObj,
        String body
    ) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod(method);
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(45000);
            conn.setRequestProperty("Connection", "keep-alive");
            conn.setDoInput(true);

            Iterator<String> keys = headersObj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = headersObj.getString(k);
                if (v != null) {
                    conn.setRequestProperty(k, v);
                }
            }

            if ("POST".equalsIgnoreCase(method) && body != null && !body.isEmpty()) {
                conn.setDoOutput(true);
                byte[] outBytes = body.getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(outBytes);
                    os.flush();
                }
            }

            activeConnections.put(requestId, conn);
            int status = conn.getResponseCode();

            JSObject respHeaders = new JSObject();
            for (Map.Entry<String, List<String>> entry : conn.getHeaderFields().entrySet()) {
                if (entry.getKey() != null && entry.getValue() != null && !entry.getValue().isEmpty()) {
                    respHeaders.put(entry.getKey().toLowerCase(Locale.US), entry.getValue().get(0));
                }
            }

            if (status >= 400) {
                String errText = readFully(conn.getErrorStream());
                JSObject errPayload = new JSObject();
                errPayload.put("requestId", requestId);
                errPayload.put("status", status);
                errPayload.put("headers", respHeaders);
                errPayload.put("error", errText);
                notifyListeners("streamError", errPayload);
                return;
            }

            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                StringBuilder lineBuf = new StringBuilder();
                int chInt;
                while ((chInt = reader.read()) != -1) {
                    char c = (char) chInt;
                    lineBuf.append(c);
                    if (c == '\n' || lineBuf.length() >= 128 || !reader.ready()) {
                        JSObject chunkPayload = new JSObject();
                        chunkPayload.put("requestId", requestId);
                        chunkPayload.put("chunk", lineBuf.toString());
                        notifyListeners("streamChunk", chunkPayload);
                        lineBuf.setLength(0);
                    }
                }
                if (lineBuf.length() > 0) {
                    JSObject chunkPayload = new JSObject();
                    chunkPayload.put("requestId", requestId);
                    chunkPayload.put("chunk", lineBuf.toString());
                    notifyListeners("streamChunk", chunkPayload);
                }
            }

            JSObject donePayload = new JSObject();
            donePayload.put("requestId", requestId);
            donePayload.put("status", status);
            notifyListeners("streamDone", donePayload);
        } catch (Exception ex) {
            JSObject errPayload = new JSObject();
            errPayload.put("requestId", requestId);
            errPayload.put("status", 500);
            errPayload.put("error", ex.getMessage() != null ? ex.getMessage() : "Network error");
            notifyListeners("streamError", errPayload);
        } finally {
            activeConnections.remove(requestId);
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private String readFully(InputStream stream) {
        if (stream == null) return "";
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(
            new InputStreamReader(stream, StandardCharsets.UTF_8)
        )) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (sb.length() > 0) sb.append('\n');
                sb.append(line);
                if (sb.length() > 8192) break;
            }
        } catch (Exception ignored) {
        }
        return sb.toString();
    }
}
