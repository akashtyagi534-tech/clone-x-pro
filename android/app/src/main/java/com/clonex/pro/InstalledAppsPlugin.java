package com.clonex.pro;

import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.util.Base64;
import android.util.Base64OutputStream;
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

    /**
     * Metadata-only APK inspection: reads manifest info, permissions, activities, icon and
     * split APK sizes through PackageManager without ever loading the APK bytes into memory.
     */
    @PluginMethod
    public void inspectApkMetadata(PluginCall call) {
        final String packageName = call.getString("packageName");
        if (packageName == null || packageName.trim().isEmpty()) {
            call.reject("Missing packageName");
            return;
        }
        executor.execute(() -> {
            try {
                JSObject meta = buildApkMetadata(packageName.trim());
                call.resolve(meta);
            } catch (Exception ex) {
                call.reject("APK metadata inspection failed: " + ex.getMessage(), ex);
            }
        });
    }

    private JSObject buildApkMetadata(String packageName) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        ApplicationInfo appInfo = pm.getApplicationInfo(packageName, 0);
        PackageInfo pkgInfo = pm.getPackageInfo(packageName, PackageManager.GET_PERMISSIONS | PackageManager.GET_ACTIVITIES);

        CharSequence labelCs = pm.getApplicationLabel(appInfo);
        String appName = labelCs != null ? labelCs.toString() : packageName;

        String versionName = pkgInfo.versionName != null ? pkgInfo.versionName : "";
        long versionCode = 0L;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            versionCode = pkgInfo.getLongVersionCode();
        } else {
            @SuppressWarnings("deprecation")
            int legacyCode = pkgInfo.versionCode;
            versionCode = legacyCode;
        }

        long sizeBytes = 0L;
        try {
            File baseApk = new File(appInfo.publicSourceDir);
            if (baseApk.exists()) sizeBytes = baseApk.length();
        } catch (Exception ignored) {
        }

        JSObject res = new JSObject();
        res.put("packageName", packageName);
        res.put("appName", appName);
        res.put("versionName", versionName);
        res.put("versionCode", versionCode);
        res.put("sizeBytes", sizeBytes);
        res.put("sourceDir", appInfo.publicSourceDir);
        res.put("isSystem", (appInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0);

        JSArray perms = new JSArray();
        String[] requested = pkgInfo.requestedPermissions;
        if (requested != null) {
            for (String p : requested) {
                if (p != null) perms.put(p);
            }
        }
        res.put("permissions", perms);

        JSArray activities = new JSArray();
        ActivityInfo[] acts = pkgInfo.activities;
        if (acts != null) {
            for (ActivityInfo a : acts) {
                if (a != null && a.name != null) activities.put(a.name);
            }
        }
        res.put("activities", activities);

        JSArray splits = new JSArray();
        long totalSize = sizeBytes;
        if (appInfo.splitSourceDirs != null) {
            for (String splitPath : appInfo.splitSourceDirs) {
                File splitFile = new File(splitPath);
                long splitSize = splitFile.exists() ? splitFile.length() : 0L;
                totalSize += splitSize;
                JSObject row = new JSObject();
                row.put("name", splitFile.getName());
                row.put("path", splitPath);
                row.put("sizeBytes", splitSize);
                splits.put(row);
            }
        }
        res.put("splits", splits);
        res.put("totalSizeBytes", totalSize);

        try {
            Drawable icon = pm.getApplicationIcon(appInfo);
            String iconB64 = drawableToBase64(icon, 72);
            if (iconB64 != null) res.put("iconBase64", iconB64);
        } catch (Exception ignored) {
        }
        return res;
    }

    @PluginMethod
    public void copyApkToCache(PluginCall call) {
        final String packageName = call.getString("packageName");
        final int maxBytes = call.getInt("maxBytes", 24 * 1024 * 1024);
        final String splitPath = call.getString("splitPath");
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

                File srcFile = splitPath != null && !splitPath.trim().isEmpty()
                    ? new File(splitPath.trim())
                    : new File(appInfo.publicSourceDir);
                if (!srcFile.exists() || !srcFile.canRead()) {
                    call.reject("Cannot read APK at " + srcFile.getAbsolutePath());
                    return;
                }

                long totalLength = srcFile.length();
                CharSequence labelCs = pm.getApplicationLabel(appInfo);
                String appName = labelCs != null ? labelCs.toString() : packageName;

                if (totalLength > maxBytes) {
                    // No error: return metadata + split list so the UI can offer a
                    // lightweight blueprint or a smaller split APK instead.
                    JSObject meta = buildApkMetadata(packageName.trim());
                    meta.put("tooLarge", true);
                    meta.put("limitBytes", maxBytes);
                    meta.put("base64", "");
                    meta.put("cachePath", "");
                    meta.put("fileName", srcFile.getName());
                    meta.put("appName", appName);
                    meta.put("sizeBytes", totalLength);
                    call.resolve(meta);
                    return;
                }

                File cacheDir = new File(getContext().getCacheDir(), "clone_apks");
                if (!cacheDir.exists()) {
                    cacheDir.mkdirs();
                }
                String safePkg = packageName.replaceAll("[^a-zA-Z0-9._-]", "_");
                File cachedApk = new File(cacheDir, safePkg + ".apk");

                // Stream once to disk (no duplicate in-memory byte buffer).
                byte[] buf = new byte[16384];
                try (InputStream in = new FileInputStream(srcFile);
                     OutputStream fileOut = new FileOutputStream(cachedApk)) {
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        fileOut.write(buf, 0, read);
                    }
                    fileOut.flush();
                }

                // Encode base64 in a streaming pass so we never hold raw + base64 together.
                ByteArrayOutputStream b64Out = new ByteArrayOutputStream(
                    (int) Math.max(4096, totalLength * 4 / 3 + 16)
                );
                try (InputStream in = new FileInputStream(cachedApk);
                     OutputStream b64 = new Base64OutputStream(b64Out, Base64.NO_WRAP)) {
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        b64.write(buf, 0, read);
                    }
                }

                JSObject res = new JSObject();
                res.put("packageName", packageName);
                res.put("appName", appName);
                res.put("fileName", safePkg + ".apk");
                res.put("sourceDir", appInfo.publicSourceDir);
                res.put("cachePath", cachedApk.getAbsolutePath());
                res.put("sizeBytes", totalLength);
                res.put("splitPath", srcFile.getAbsolutePath());
                res.put("tooLarge", false);
                res.put("base64", b64Out.toString("US-ASCII"));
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
