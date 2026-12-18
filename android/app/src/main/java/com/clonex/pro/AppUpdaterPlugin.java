package com.clonex.pro;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean cancelled = false;
    private File lastDownloadedApk = null;

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String rawName = call.getString("fileName", "CloneXPro-update.apk");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing APK download URL");
            return;
        }
        String safeFileName = (rawName == null ? "CloneXPro-update.apk" : rawName)
            .replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!safeFileName.endsWith(".apk")) {
            safeFileName += ".apk";
        }
        final String targetName = safeFileName;
        cancelled = false;

        executor.submit(() -> {
            HttpURLConnection conn = null;
            try {
                File updatesDir = new File(getContext().getCacheDir(), "updates");
                if (!updatesDir.exists()) {
                    updatesDir.mkdirs();
                }
                File outFile = new File(updatesDir, targetName);

                URL currentUrl = new URL(rawUrl.trim());
                int redirects = 0;
                while (redirects < 6) {
                    conn = (HttpURLConnection) currentUrl.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(45000);
                    conn.setRequestProperty("User-Agent", "CloneXPro-OTA/6.7");
                    conn.setRequestProperty("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*");
                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (loc == null || loc.isEmpty()) {
                            throw new IllegalStateException("Redirect missing Location header");
                        }
                        currentUrl = new URL(currentUrl, loc);
                        redirects++;
                        continue;
                    }
                    break;
                }

                if (conn == null) {
                    throw new IllegalStateException("Unable to open download connection");
                }
                int status = conn.getResponseCode();
                if (status < 200 || status >= 400) {
                    throw new IllegalStateException("Download failed with HTTP " + status);
                }

                long totalBytes = conn.getContentLengthLong();
                long downloadedBytes = 0;
                int lastEmittedPercent = -1;
                long lastEmittedAt = 0;

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream fos = new FileOutputStream(outFile)) {
                    byte[] buffer = new byte[8192];
                    int len;
                    while ((len = in.read(buffer)) != -1) {
                        if (cancelled) {
                            throw new IllegalStateException("Download cancelled");
                        }
                        fos.write(buffer, 0, len);
                        downloadedBytes += len;

                        int percent = totalBytes > 0
                            ? (int) Math.min(100, (downloadedBytes * 100L) / totalBytes)
                            : 0;
                        long now = System.currentTimeMillis();
                        if (percent != lastEmittedPercent || now - lastEmittedAt > 180) {
                            lastEmittedPercent = percent;
                            lastEmittedAt = now;
                            emitProgress(percent, downloadedBytes, totalBytes, "downloading");
                        }
                    }
                    fos.flush();
                }

                emitProgress(100, downloadedBytes, totalBytes > 0 ? totalBytes : downloadedBytes, "verifying");
                lastDownloadedApk = outFile;

                launchPackageInstaller(outFile, call);
            } catch (Exception ex) {
                emitProgress(0, 0, 0, "error");
                call.reject(ex.getMessage() != null ? ex.getMessage() : "APK update download failed");
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelled = true;
        call.resolve();
    }

    @PluginMethod
    public void installCachedApk(PluginCall call) {
        if (lastDownloadedApk == null || !lastDownloadedApk.exists()) {
            call.reject("No downloaded APK ready to install yet.");
            return;
        }
        launchPackageInstaller(lastDownloadedApk, call);
    }

    private void launchPackageInstaller(File apkFile, PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && !getContext().getPackageManager().canRequestPackageInstalls()) {
            if (getActivity() != null) {
                getActivity().runOnUiThread(() -> {
                    Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(permIntent);
                });
            }
            JSObject ret = new JSObject();
            ret.put("status", "permission_required");
            ret.put("filePath", apkFile.getAbsolutePath());
            call.resolve(ret);
            return;
        }

        Uri apkUri = FileProvider.getUriForFile(
            getContext(),
            getContext().getPackageName() + ".fileprovider",
            apkFile
        );

        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                installIntent.putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true);
                getContext().startActivity(installIntent);
            });
        }

        JSObject ret = new JSObject();
        ret.put("status", "installer_launched");
        ret.put("filePath", apkFile.getAbsolutePath());
        call.resolve(ret);
    }

    private void emitProgress(int percent, long downloadedBytes, long totalBytes, String phase) {
        JSObject data = new JSObject();
        data.put("percent", percent);
        data.put("downloadedBytes", downloadedBytes);
        data.put("totalBytes", totalBytes);
        data.put("phase", phase);
        notifyListeners("apkDownloadProgress", data);
    }
}
