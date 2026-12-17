package com.clonex.pro;

import android.accounts.AccountManager;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private ServerSocket activeLoopbackSocket;

    @PluginMethod
    public void pickGoogleAccount(PluginCall call) {
        try {
            Intent intent = AccountManager.newChooseAccountIntent(
                null,
                null,
                new String[] { "com.google" },
                null,
                null,
                null,
                null
            );
            startActivityForResult(call, intent, "handlePickAccountResult");
        } catch (Exception e) {
            call.reject("Unable to open Google account picker: " + e.getMessage());
        }
    }

    @ActivityCallback
    private void handlePickAccountResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("Google sign-in cancelled.");
            return;
        }
        Intent data = result.getData();
        String email = data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
        String type = data.getStringExtra(AccountManager.KEY_ACCOUNT_TYPE);
        if (email == null || email.trim().isEmpty()) {
            call.reject("No Gmail account selected.");
            return;
        }
        String cleanEmail = email.trim();
        String localPart = cleanEmail.contains("@")
            ? cleanEmail.substring(0, cleanEmail.indexOf('@'))
            : cleanEmail;
        String displayName = localPart.replace('.', ' ').replace('_', ' ').trim();
        if (!displayName.isEmpty()) {
            displayName = Character.toUpperCase(displayName.charAt(0)) + displayName.substring(1);
        }

        JSObject ret = new JSObject();
        ret.put("email", cleanEmail);
        ret.put("name", displayName.isEmpty() ? cleanEmail : displayName);
        ret.put("accountType", type != null ? type : "com.google");
        call.resolve(ret);
    }

    @PluginMethod
    public synchronized void prepareLoopbackServer(PluginCall call) {
        closeLoopbackQuietly();
        try {
            activeLoopbackSocket = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
            activeLoopbackSocket.setSoTimeout(120_000);
            int port = activeLoopbackSocket.getLocalPort();
            JSObject ret = new JSObject();
            ret.put("port", port);
            ret.put("redirectUri", "http://127.0.0.1:" + port);
            call.resolve(ret);
        } catch (Exception e) {
            closeLoopbackQuietly();
            call.reject("Failed to bind local OAuth callback port: " + e.getMessage());
        }
    }

    @PluginMethod
    public void awaitOAuthCallback(PluginCall call) {
        String authUrl = call.getString("authUrl", "");
        if (authUrl == null || authUrl.trim().isEmpty()) {
            call.reject("Missing authUrl for OAuth callback.");
            return;
        }
        ServerSocket sock = activeLoopbackSocket;
        if (sock == null || sock.isClosed()) {
            call.reject("OAuth loopback listener not prepared.");
            return;
        }

        try {
            Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(authUrl.trim()));
            browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(browserIntent);
        } catch (Exception e) {
            closeLoopbackQuietly();
            call.reject("Unable to launch browser for Google OAuth: " + e.getMessage());
            return;
        }

        executor.execute(() -> {
            try (Socket client = sock.accept()) {
                BufferedReader reader = new BufferedReader(
                    new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8)
                );
                String requestLine = reader.readLine();
                String code = "";
                String state = "";
                String err = "";

                if (requestLine != null && requestLine.contains(" ")) {
                    String[] parts = requestLine.split(" ");
                    if (parts.length >= 2 && parts[1].contains("?")) {
                        String query = parts[1].substring(parts[1].indexOf('?') + 1);
                        for (String pair : query.split("&")) {
                            int eq = pair.indexOf('=');
                            if (eq > 0) {
                                String k = URLDecoder.decode(pair.substring(0, eq), "UTF-8");
                                String v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                                if ("code".equals(k)) code = v;
                                else if ("state".equals(k)) state = v;
                                else if ("error".equals(k)) err = v;
                            }
                        }
                    }
                }

                String html =
                    "<!doctype html><html><body style='background:#05080d;color:#f8fafc;font-family:sans-serif;text-align:center;padding:40px;'>"
                        + "<h2 style='color:#38bdf8;'>Clone X Pro</h2>"
                        + "<p>"
                        + (err.isEmpty()
                            ? "Google Sign-In completed! You can return to Clone X Pro."
                            : "Sign-in status: " + err)
                        + "</p></body></html>";
                byte[] bodyBytes = html.getBytes(StandardCharsets.UTF_8);
                String response =
                    "HTTP/1.1 200 OK\r\n"
                        + "Content-Type: text/html; charset=utf-8\r\n"
                        + "Content-Length: "
                        + bodyBytes.length
                        + "\r\nConnection: close\r\n\r\n";
                OutputStream os = client.getOutputStream();
                os.write(response.getBytes(StandardCharsets.US_ASCII));
                os.write(bodyBytes);
                os.flush();

                JSObject ret = new JSObject();
                ret.put("code", code);
                ret.put("state", state);
                ret.put("error", err);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Google OAuth timed out or was cancelled: " + e.getMessage());
            } finally {
                closeLoopbackQuietly();
            }
        });
    }

    private synchronized void closeLoopbackQuietly() {
        if (activeLoopbackSocket != null) {
            try {
                activeLoopbackSocket.close();
            } catch (Exception ignored) {
                // Ignore close error
            }
            activeLoopbackSocket = null;
        }
    }
}
