package com.clonex.pro;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Locale;
import java.util.UUID;

@CapacitorPlugin(name = "NativeSpeech")
public class NativeSpeechPlugin extends Plugin implements TextToSpeech.OnInitListener {

    private TextToSpeech tts;
    private boolean ttsReady = false;
    private String pendingText = null;
    private String pendingLang = "en-IN";

    @Override
    public void load() {
        tts = new TextToSpeech(getContext().getApplicationContext(), this);
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
                JSObject ev = new JSObject();
                ev.put("utteranceId", utteranceId);
                notifyListeners("ttsStart", ev);
            }

            @Override
            public void onDone(String utteranceId) {
                JSObject ev = new JSObject();
                ev.put("utteranceId", utteranceId);
                notifyListeners("ttsDone", ev);
            }

            @Override
            public void onError(String utteranceId) {
                JSObject ev = new JSObject();
                ev.put("utteranceId", utteranceId);
                notifyListeners("ttsDone", ev);
            }
        });
    }

    @Override
    public void onInit(int status) {
        ttsReady = (status == TextToSpeech.SUCCESS);
        if (ttsReady && pendingText != null) {
            String text = pendingText;
            String lang = pendingLang;
            pendingText = null;
            speakInternal(text, lang);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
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
            String transcript = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
            JSObject ret = new JSObject();
            ret.put("text", transcript);
            call.resolve(ret);
        } else {
            JSObject ret = new JSObject();
            ret.put("text", "");
            ret.put("cancelled", true);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String lang = call.getString("language", "en-IN");
        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }
        if (!ttsReady || tts == null) {
            pendingText = text;
            pendingLang = lang;
            call.resolve();
            return;
        }
        speakInternal(text, lang);
        call.resolve();
    }

    private void speakInternal(String text, String lang) {
        if (tts == null) return;
        try {
            Locale locale = Locale.forLanguageTag(lang);
            tts.setLanguage(locale);
        } catch (Exception ignored) {
        }
        String utteranceId = UUID.randomUUID().toString();
        Bundle params = new Bundle();
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        pendingText = null;
        if (tts != null) {
            tts.stop();
        }
        JSObject ev = new JSObject();
        notifyListeners("ttsDone", ev);
        call.resolve();
    }
}
