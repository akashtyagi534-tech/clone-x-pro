package com.clonex.pro;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Native Speech & Neural Voice bridge:
 * - Voice Dictation via Android SpeechRecognizer (microphone input)
 * - Human-like Neural Voice synthesis via Microsoft Edge Neural WebSocket TTS
 * - Last-resort native Android TextToSpeech fallback (only used when neural TTS fails,
 *   because WebView window.speechSynthesis is often silent on Android)
 */
@CapacitorPlugin(name = "NativeSpeech")
public class NativeSpeechPlugin extends Plugin {
    private static final String EDGE_TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
    private static final String EDGE_SEC_MS_GEC_VERSION = "1-130.0.2849.68";
    private static final double WIN_EPOCH_OFFSET_SEC = 11644473600.0;

    private final ExecutorService ttsExecutor = Executors.newCachedThreadPool();
    private TextToSpeech fallbackTts;
    private volatile boolean fallbackTtsReady = false;
    private volatile PluginCall pendingFallbackCall;

    @Override
    public void load() {
        fallbackTts = new TextToSpeech(getContext(), status -> {
            fallbackTtsReady = status == TextToSpeech.SUCCESS;
            if (!fallbackTtsReady || fallbackTts == null) return;
            fallbackTts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                }

                @Override
                public void onDone(String utteranceId) {
                    resolvePendingFallback();
                }

                @Override
                public void onError(String utteranceId) {
                    rejectPendingFallback("Android TTS playback error");
                }

                @Override
                public void onError(String utteranceId, int errorCode) {
                    rejectPendingFallback("Android TTS error (" + errorCode + ")");
                }
            });
        });
    }

    private synchronized void resolvePendingFallback() {
        PluginCall call = pendingFallbackCall;
        pendingFallbackCall = null;
        if (call != null) {
            JSObject ret = new JSObject();
            ret.put("spoken", true);
            call.resolve(ret);
        }
    }

    private synchronized void rejectPendingFallback(String reason) {
        PluginCall call = pendingFallbackCall;
        pendingFallbackCall = null;
        if (call != null) {
            call.reject(reason);
        }
    }

    /**
     * Speaks text through the Android system TTS engine. Used only as a fallback when the
     * neural voice chain cannot produce audio, so the Listen button never silently fails.
     */
    @PluginMethod
    public void speakFallback(PluginCall call) {
        String rawText = call.getString("text", "");
        if (rawText == null || rawText.trim().isEmpty()) {
            call.reject("Empty speech text");
            return;
        }
        if (!fallbackTtsReady || fallbackTts == null) {
            call.reject("Android TextToSpeech engine is not available on this device");
            return;
        }

        String text = rawText.trim();
        String requestedLang = call.getString("language");
        if (requestedLang == null || requestedLang.trim().isEmpty()) {
            requestedLang = text.matches(".*[\\u0900-\\u097F].*") ? "hi-IN" : "en-IN";
        }
        Locale locale = Locale.forLanguageTag(requestedLang);
        int availability = fallbackTts.setLanguage(locale);
        if (availability == TextToSpeech.LANG_MISSING_DATA
            || availability == TextToSpeech.LANG_NOT_SUPPORTED) {
            locale = Locale.US;
            availability = fallbackTts.setLanguage(locale);
            if (availability == TextToSpeech.LANG_MISSING_DATA
                || availability == TextToSpeech.LANG_NOT_SUPPORTED) {
                call.reject("No usable Android TTS language installed");
                return;
            }
        }

        rejectPendingFallback("Interrupted by a newer speech request");
        fallbackTts.setSpeechRate(0.92f);
        fallbackTts.setPitch(1.0f);
        pendingFallbackCall = call;
        String utteranceId = "cx_tts_" + System.currentTimeMillis();
        int speakResult = fallbackTts.speak(
            text,
            TextToSpeech.QUEUE_FLUSH,
            new Bundle(),
            utteranceId
        );
        if (speakResult != TextToSpeech.SUCCESS) {
            rejectPendingFallback("Android TTS rejected the speech request");
        }
    }

    @Override
    protected void handleOnDestroy() {
        rejectPendingFallback("Speech stopped");
        if (fallbackTts != null) {
            try {
                fallbackTts.stop();
                fallbackTts.shutdown();
            } catch (Exception ignored) {
            }
            fallbackTts = null;
        }
        fallbackTtsReady = false;
        super.handleOnDestroy();
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        String lang = call.getString("language", "en-IN");
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(
            RecognizerIntent.EXTRA_LANGUAGE_MODEL,
            RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
        );
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak in Hindi, Hinglish, or English...");
        try {
            startActivityForResult(call, intent, "onSpeechResult");
        } catch (Exception ex) {
            call.reject("Speech recognition unavailable on this device: " + ex.getMessage());
        }
    }

    @ActivityCallback
    private void onSpeechResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> matches =
                result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            String text = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
            JSObject ret = new JSObject();
            ret.put("text", text);
            call.resolve(ret);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("text", "");
        ret.put("cancelled", true);
        call.resolve(ret);
    }

    /**
     * Synthesizes crisp neural MP3 audio via Microsoft Edge Read-Aloud WebSocket API
     * without WebView CORS restrictions.
     */
    @PluginMethod
    public void synthesizeEdgeTts(PluginCall call) {
        String rawText = call.getString("text", "");
        String voice = call.getString("voice", "hi-IN-SwaraNeural");
        String rate = call.getString("rate", "-8%");
        if (rawText == null || rawText.trim().isEmpty()) {
            call.reject("Empty speech text");
            return;
        }

        final String cleanText = rawText.trim();
        final String targetVoice = (voice == null || voice.trim().isEmpty())
            ? "hi-IN-SwaraNeural"
            : voice.trim();
        final String targetRate = (rate == null || rate.trim().isEmpty()) ? "-8%" : rate.trim();

        ttsExecutor.submit(() -> {
            try {
                byte[] mp3Bytes = requestEdgeNeuralMp3(cleanText, targetVoice, targetRate);
                if (mp3Bytes.length == 0) {
                    call.reject("Edge Neural TTS returned empty audio stream");
                    return;
                }
                JSObject ret = new JSObject();
                ret.put("audioBase64", Base64.encodeToString(mp3Bytes, Base64.NO_WRAP));
                ret.put("mimeType", "audio/mpeg");
                ret.put("engine", "edge-neural");
                call.resolve(ret);
            } catch (Exception ex) {
                call.reject(ex.getMessage() != null ? ex.getMessage() : "Edge Neural TTS error");
            }
        });
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        if (fallbackTts != null) {
            try {
                fallbackTts.stop();
            } catch (Exception ignored) {
            }
        }
        rejectPendingFallback("Speech stopped");
        JSObject ev = new JSObject();
        ev.put("stopped", true);
        notifyListeners("ttsDone", ev);
        call.resolve();
    }

    private static String computeSecMsGec() throws Exception {
        double ticks = Math.floor(System.currentTimeMillis() / 1000.0) + WIN_EPOCH_OFFSET_SEC;
        ticks -= (ticks % 300.0);
        long winTicks = (long) (ticks * 10_000_000.0);
        String payload = Long.toString(winTicks) + EDGE_TRUSTED_CLIENT_TOKEN;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(payload.getBytes(StandardCharsets.US_ASCII));
        StringBuilder hex = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            hex.append(String.format(Locale.US, "%02X", b & 0xff));
        }
        return hex.toString();
    }

    private static String escapeXml(String s) {
        return s
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&apos;");
    }

    private static byte[] requestEdgeNeuralMp3(String text, String voice, String rate) throws Exception {
        String connectionId = UUID.randomUUID().toString().replace("-", "");
        String secMsGec = computeSecMsGec();
        String path = "/consumer/speech/synthesize/readaloud/edge/v1"
            + "?TrustedClientToken=" + EDGE_TRUSTED_CLIENT_TOKEN
            + "&Sec-MS-GEC=" + secMsGec
            + "&Sec-MS-GEC-Version=" + EDGE_SEC_MS_GEC_VERSION
            + "&ConnectionId=" + connectionId;

        byte[] keyBytes = new byte[16];
        new SecureRandom().nextBytes(keyBytes);
        String wsKey = Base64.encodeToString(keyBytes, Base64.NO_WRAP);

        SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
        try (SSLSocket socket = (SSLSocket) factory.createSocket("speech.platform.bing.com", 443)) {
            socket.setSoTimeout(15000);
            socket.startHandshake();

            OutputStream out = socket.getOutputStream();
            InputStream in = new BufferedInputStream(socket.getInputStream());

            String handshake =
                "GET " + path + " HTTP/1.1\r\n"
                + "Host: speech.platform.bing.com\r\n"
                + "Upgrade: websocket\r\n"
                + "Connection: Upgrade\r\n"
                + "Sec-WebSocket-Key: " + wsKey + "\r\n"
                + "Sec-WebSocket-Version: 13\r\n"
                + "Pragma: no-cache\r\n"
                + "Cache-Control: no-cache\r\n"
                + "Origin: chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold\r\n"
                + "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0\r\n"
                + "\r\n";

            out.write(handshake.getBytes(StandardCharsets.UTF_8));
            out.flush();

            String responseHeader = readHttpHandshake(in);
            if (!responseHeader.startsWith("HTTP/1.1 101")) {
                throw new IOException("Edge TTS WebSocket upgrade rejected: " + responseHeader.split("\r\n")[0]);
            }

            String configMsg =
                "Content-Type:application/json; charset=utf-8\r\n"
                + "Path:speech.config\r\n\r\n"
                + "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}";
            sendWsTextFrame(out, configMsg);

            String requestId = UUID.randomUUID().toString().replace("-", "");
            String xmlLang = voice.length() >= 5 ? voice.substring(0, 5) : "hi-IN";
            String ssml =
                "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='" + xmlLang + "'>"
                + "<voice name='" + escapeXml(voice) + "'>"
                + "<prosody pitch='+0Hz' rate='" + escapeXml(rate) + "' volume='+0%'>"
                + escapeXml(text)
                + "</prosody></voice></speak>";

            String ssmlMsg =
                "X-RequestId:" + requestId + "\r\n"
                + "Content-Type:application/ssml+xml\r\n"
                + "Path:ssml\r\n\r\n"
                + ssml;
            sendWsTextFrame(out, ssmlMsg);

            ByteArrayOutputStream audioOut = new ByteArrayOutputStream();
            while (true) {
                WsFrame frame = readWsFrame(in);
                if (frame == null || frame.opcode == 0x8) {
                    break;
                }
                if (frame.opcode == 0x9) {
                    sendWsControlFrame(out, 0xA, frame.payload);
                    continue;
                }
                if (frame.opcode == 0x1) {
                    String msg = new String(frame.payload, StandardCharsets.UTF_8);
                    if (msg.contains("Path:turn.end")) {
                        break;
                    }
                } else if (frame.opcode == 0x2 && frame.payload.length >= 2) {
                    int headerLen = ((frame.payload[0] & 0xff) << 8) | (frame.payload[1] & 0xff);
                    int audioOffset = 2 + headerLen;
                    if (audioOffset < frame.payload.length) {
                        String frameHeader = new String(frame.payload, 2, headerLen, StandardCharsets.UTF_8);
                        if (frameHeader.contains("Path:audio")) {
                            audioOut.write(frame.payload, audioOffset, frame.payload.length - audioOffset);
                        }
                    }
                }
            }

            try {
                sendWsControlFrame(out, 0x8, new byte[0]);
            } catch (Exception ignored) {
            }
            return audioOut.toByteArray();
        }
    }

    private static String readHttpHandshake(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int prev1 = 0, prev2 = 0, prev3 = 0;
        while (true) {
            int b = in.read();
            if (b == -1) break;
            buf.write(b);
            if (prev3 == '\r' && prev2 == '\n' && prev1 == '\r' && b == '\n') {
                break;
            }
            prev3 = prev2;
            prev2 = prev1;
            prev1 = b;
            if (buf.size() > 8192) break;
        }
        return new String(buf.toByteArray(), StandardCharsets.US_ASCII);
    }

    private static void sendWsTextFrame(OutputStream out, String text) throws IOException {
        sendMaskedFrame(out, 0x1, text.getBytes(StandardCharsets.UTF_8));
    }

    private static void sendWsControlFrame(OutputStream out, int opcode, byte[] payload) throws IOException {
        sendMaskedFrame(out, opcode, payload);
    }

    private static void sendMaskedFrame(OutputStream out, int opcode, byte[] payload) throws IOException {
        byte[] mask = new byte[4];
        new SecureRandom().nextBytes(mask);
        ByteArrayOutputStream frame = new ByteArrayOutputStream(16 + payload.length);
        frame.write(0x80 | (opcode & 0x0f));
        int len = payload.length;
        if (len <= 125) {
            frame.write(0x80 | len);
        } else if (len <= 65535) {
            frame.write(0x80 | 126);
            frame.write((len >> 8) & 0xff);
            frame.write(len & 0xff);
        } else {
            frame.write(0x80 | 127);
            for (int shift = 56; shift >= 0; shift -= 8) {
                frame.write((int) (((long) len >> shift) & 0xff));
            }
        }
        frame.write(mask);
        for (int i = 0; i < payload.length; i++) {
            frame.write(payload[i] ^ mask[i % 4]);
        }
        out.write(frame.toByteArray());
        out.flush();
    }

    private static class WsFrame {
        final int opcode;
        final byte[] payload;

        WsFrame(int opcode, byte[] payload) {
            this.opcode = opcode;
            this.payload = payload;
        }
    }

    private static WsFrame readWsFrame(InputStream in) throws IOException {
        int b1 = in.read();
        if (b1 == -1) return null;
        int b2 = in.read();
        if (b2 == -1) return null;

        int opcode = b1 & 0x0f;
        boolean masked = (b2 & 0x80) != 0;
        long len = b2 & 0x7f;

        if (len == 126) {
            int hi = readByteOrThrow(in);
            int lo = readByteOrThrow(in);
            len = (hi << 8) | lo;
        } else if (len == 127) {
            len = 0;
            for (int i = 0; i < 8; i++) {
                len = (len << 8) | readByteOrThrow(in);
            }
        }

        byte[] mask = new byte[4];
        if (masked) {
            readFully(in, mask);
        }

        byte[] payload = new byte[(int) len];
        readFully(in, payload);
        if (masked) {
            for (int i = 0; i < payload.length; i++) {
                payload[i] = (byte) (payload[i] ^ mask[i % 4]);
            }
        }
        return new WsFrame(opcode, payload);
    }

    private static int readByteOrThrow(InputStream in) throws IOException {
        int b = in.read();
        if (b == -1) throw new EOFException("Unexpected end of WebSocket stream");
        return b;
    }

    private static void readFully(InputStream in, byte[] dst) throws IOException {
        int off = 0;
        while (off < dst.length) {
            int read = in.read(dst, off, dst.length - off);
            if (read == -1) throw new EOFException("Unexpected EOF inside WebSocket payload");
            off += read;
        }
    }
}
