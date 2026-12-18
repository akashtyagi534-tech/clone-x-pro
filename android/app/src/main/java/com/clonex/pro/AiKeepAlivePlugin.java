package com.clonex.pro;

import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AiKeepAlive")
public class AiKeepAlivePlugin extends Plugin {
    private PowerManager.WakeLock fallbackWakeLock;

    @PluginMethod
    public void startKeepAlive(PluginCall call) {
        String label = call.getString("label", "AI code generation running…");
        Context ctx = getContext();
        boolean startedForeground = false;

        try {
            Intent intent = new Intent(ctx, AiKeepAliveService.class);
            intent.setAction(AiKeepAliveService.ACTION_START);
            intent.putExtra(AiKeepAliveService.EXTRA_LABEL, label);
            ContextCompat.startForegroundService(ctx, intent);
            startedForeground = true;
        } catch (Exception ignored) {
            // Fallback directly to partial wake lock if OS temporarily blocks foreground launch
        }

        if (!startedForeground) {
            acquireFallbackWakeLock();
        }

        JSObject res = new JSObject();
        res.put("active", true);
        res.put("foregroundService", startedForeground);
        call.resolve(res);
    }

    @PluginMethod
    public void stopKeepAlive(PluginCall call) {
        stopInternal();
        JSObject res = new JSObject();
        res.put("active", false);
        call.resolve(res);
    }

    private synchronized void acquireFallbackWakeLock() {
        try {
            if (fallbackWakeLock == null) {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    fallbackWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CloneXPro::FallbackWakeLock");
                    fallbackWakeLock.setReferenceCounted(false);
                }
            }
            if (fallbackWakeLock != null && !fallbackWakeLock.isHeld()) {
                fallbackWakeLock.acquire(10 * 60 * 1000L);
            }
        } catch (Exception ignored) {
        }
    }

    private synchronized void stopInternal() {
        try {
            Intent stopIntent = new Intent(getContext(), AiKeepAliveService.class);
            stopIntent.setAction(AiKeepAliveService.ACTION_STOP);
            getContext().startService(stopIntent);
        } catch (Exception ignored) {
            try {
                getContext().stopService(new Intent(getContext(), AiKeepAliveService.class));
            } catch (Exception ignoredInner) {
            }
        }
        try {
            if (fallbackWakeLock != null && fallbackWakeLock.isHeld()) {
                fallbackWakeLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        JSObject ev = new JSObject();
        ev.put("timestamp", System.currentTimeMillis());
        notifyListeners("appResumed", ev);
    }

    @Override
    protected void handleOnDestroy() {
        stopInternal();
        super.handleOnDestroy();
    }
}
