package com.clonex.pro;

import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "InstalledApps")
public class InstalledAppsPlugin extends Plugin {

    private final ExecutorService executor = Executors.newCachedThreadPool();

    @PluginMethod
    public void listInstalledApps(PluginCall call) {
        final boolean includeSystem = Boolean.TRUE.equals(call.getBoolean("includeSystem", false));
        final boolean includeIcons = Boolean.TRUE.equals(call.getBoolean("includeIcons", true));

        executor.execute(() -> {
            try {
                PackageManager pm = getContext().getPackageManager();
                List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
                List<JSObject> items = new ArrayList<>();

                for (ApplicationInfo app : apps) {
                    boolean isSystem = (app.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
                    boolean isUpdatedSystem = (app.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0;
                    if (!includeSystem && isSystem && !isUpdatedSystem) {
                        continue;
                    }
                    if (app.publicSourceDir == null || app.publicSourceDir.isEmpty()) {
                        continue;
                    }

                    CharSequence labelCs = pm.getApplicationLabel(app);
                    String appName = labelCs != null ? labelCs.toString() : app.packageName;

                    String versionName = "";
                    long versionCode = 0L;
                    try {
                        PackageInfo pkgInfo = pm.getPackageInfo(app.packageName, 0);
                        if (pkgInfo != null) {
                            versionName = pkgInfo.versionName != null ? pkgInfo.versionName : "";
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                                versionCode = pkgInfo.getLongVersionCode();
                            } else {
                                @SuppressWarnings("deprecation")
                                int legacyCode = pkgInfo.versionCode;
                                versionCode = legacyCode;
                            }
                        }
                    } catch (Exception ignored) {
                    }

                    long sizeBytes = 0L;
                    try {
                        File apkFile = new File(app.publicSourceDir);
                        if (apkFile.exists()) {
                            sizeBytes = apkFile.length();
                        }
                    } catch (Exception ignored) {
                    }

                    JSObject row = new JSObject();
                    row.put("appName", appName);
                    row.put("packageName", app.packageName);
                    row.put("versionName", versionName);
                    row.put("versionCode", versionCode);
                    row.put("sourceDir", app.publicSourceDir);
                    row.put("sizeBytes", sizeBytes);
                    row.put("isSystem", isSystem);

                    if (includeIcons) {
                        try {
                            Drawable icon = pm.getApplicationIcon(app);
                            String iconB64 = drawableToBase64(icon, 72);
                            if (iconB64 != null) {
                                row.put("iconBase64", iconB64);
                            }
                        } catch (Exception ignored) {
                        }
                    }
                    items.add(row);
                }

                Collections.sort(items, new Comparator<JSObject>() {
                    @Override
                    public int compare(JSObject a, JSObject b) {
                        String nameA = a.optString("appName", "");
                        String nameB = b.optString("appName", "");
                        return nameA.compareToIgnoreCase(nameB);
                    }
                });

                JSArray arr = new JSArray();
                for (JSObject item : items) {
                    arr.put(item);
                }
                JSObject result = new JSObject();
                result.put("apps", arr);
                result.put("count", items.size());
                call.resolve(result);
            } catch (Exception ex) {
                call.reject("Unable to enumerate installed apps: " + ex.getMessage(), ex);
            }
        });
    }

    @PluginMethod
    public void copyApkToCache(PluginCall call) {
        final String packageName = call.getString("packageName");
        final int maxBytes = call.getInt("maxBytes", 24 * 1024 * 1024);
        if (packageName == null || packageName.trim().isEmpty()) {
            call.reject("Missing packageName");
            return;
        }

        executor.execute(() -> {
            try {
                PackageManager pm = getContext().getPackageManager();
                ApplicationInfo appInfo = pm.getApplicationInfo(packageName.trim(), 0);
                if (appInfo == null || appInfo.publicSourceDir == null) {
                    call.reject("APK source path not available for " + packageName);
                    return;
                }

                File srcFile = new File(appInfo.publicSourceDir);
                if (!srcFile.exists() || !srcFile.canRead()) {
                    call.reject("Cannot read installed APK at " + appInfo.publicSourceDir);
                    return;
                }

                long totalLength = srcFile.length();
                if (totalLength > maxBytes) {
                    call.reject(
                        "APK is " + (totalLength / (1024 * 1024)) + "MB (exceeds safe in-memory buffer of " +
                        (maxBytes / (1024 * 1024)) + "MB). Split APKs can be uploaded directly via Upload APK."
                    );
                    return;
                }

                File cacheDir = new File(getContext().getCacheDir(), "clone_apks");
                if (!cacheDir.exists()) {
                    cacheDir.mkdirs();
                }
                String safePkg = packageName.replaceAll("[^a-zA-Z0-9._-]", "_");
                File cachedApk = new File(cacheDir, safePkg + ".apk");

                ByteArrayOutputStream memOut = new ByteArrayOutputStream((int) Math.max(4096, totalLength));
                byte[] buf = new byte[16384];
                try (InputStream in = new FileInputStream(srcFile);
                     OutputStream fileOut = new FileOutputStream(cachedApk)) {
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        fileOut.write(buf, 0, read);
                        memOut.write(buf, 0, read);
                    }
                    fileOut.flush();
                }

                String apkBase64 = Base64.encodeToString(memOut.toByteArray(), Base64.NO_WRAP);
                CharSequence labelCs = pm.getApplicationLabel(appInfo);
                String appName = labelCs != null ? labelCs.toString() : packageName;

                JSObject res = new JSObject();
                res.put("packageName", packageName);
                res.put("appName", appName);
                res.put("fileName", safePkg + ".apk");
                res.put("sourceDir", appInfo.publicSourceDir);
                res.put("cachePath", cachedApk.getAbsolutePath());
                res.put("sizeBytes", totalLength);
                res.put("base64", apkBase64);
                call.resolve(res);
            } catch (Exception ex) {
                call.reject("Failed to read APK for " + packageName + ": " + ex.getMessage(), ex);
            }
        });
    }

    private String drawableToBase64(Drawable drawable, int targetSize) {
        if (drawable == null) return null;
        Bitmap bitmap = Bitmap.createBitmap(targetSize, targetSize, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
        drawable.draw(canvas);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.PNG, 85, out);
        bitmap.recycle();
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
