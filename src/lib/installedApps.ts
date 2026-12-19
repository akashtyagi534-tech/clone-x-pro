import { Capacitor, registerPlugin } from '@capacitor/core';
import type { InstalledAppInfo } from '../types/ai';

export const MAX_IN_MEMORY_APK_BYTES = 24 * 1024 * 1024;

export interface InstalledApkSplit {
  name: string;
  path: string;
  sizeBytes: number;
}

export interface InstalledApkMetadata {
  packageName: string;
  appName: string;
  versionName?: string;
  versionCode?: number;
  sizeBytes: number;
  totalSizeBytes?: number;
  sourceDir?: string;
  isSystem?: boolean;
  permissions: string[];
  activities: string[];
  splits: InstalledApkSplit[];
  iconBase64?: string;
}

export type InstalledApkLoadResult =
  | {
      tooLarge: false;
      bytes: Uint8Array;
      fileName: string;
      appName: string;
      sizeBytes: number;
      metadata: InstalledApkMetadata;
    }
  | {
      tooLarge: true;
      fileName: string;
      appName: string;
      sizeBytes: number;
      limitBytes: number;
      metadata: InstalledApkMetadata;
    };

interface RawApkCopyResult {
  packageName?: string;
  appName?: string;
  fileName?: string;
  sourceDir?: string;
  splitPath?: string;
  cachePath?: string;
  sizeBytes?: number;
  totalSizeBytes?: number;
  base64?: string;
  tooLarge?: boolean;
  limitBytes?: number;
  versionName?: string;
  versionCode?: number;
  isSystem?: boolean;
  permissions?: string[];
  activities?: string[];
  splits?: InstalledApkSplit[];
  iconBase64?: string;
}

interface InstalledAppsPluginInterface {
  listInstalledApps(options?: {
    includeSystem?: boolean;
    includeIcons?: boolean;
  }): Promise<{ apps: InstalledAppInfo[]; count: number }>;
  inspectApkMetadata(options: { packageName: string }): Promise<RawApkCopyResult>;
  copyApkToCache(options: {
    packageName: string;
    maxBytes?: number;
    splitPath?: string;
  }): Promise<RawApkCopyResult>;
}

const InstalledApps = registerPlugin<InstalledAppsPluginInterface>('InstalledApps');

export function isNativeInstalledAppsAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('InstalledApps');
}

export async function listDeviceInstalledApps(
  includeSystem = false
): Promise<{ apps: InstalledAppInfo[]; native: boolean }> {
  if (!isNativeInstalledAppsAvailable()) {
    return { apps: [], native: false };
  }
  const res = await InstalledApps.listInstalledApps({
    includeSystem,
    includeIcons: true,
  });
  return { apps: res.apps || [], native: true };
}

function normalizeMetadata(raw: RawApkCopyResult, fallbackPkg: string): InstalledApkMetadata {
  return {
    packageName: raw.packageName || fallbackPkg,
    appName: raw.appName || fallbackPkg,
    versionName: raw.versionName,
    versionCode: raw.versionCode,
    sizeBytes: raw.sizeBytes || 0,
    totalSizeBytes: raw.totalSizeBytes,
    sourceDir: raw.sourceDir,
    isSystem: raw.isSystem,
    permissions: Array.isArray(raw.permissions) ? raw.permissions : [],
    activities: Array.isArray(raw.activities) ? raw.activities : [],
    splits: Array.isArray(raw.splits) ? raw.splits : [],
    iconBase64: raw.iconBase64,
  };
}

/** Reads manifest/icon/permissions/split sizes through PackageManager (no APK bytes). */
export async function inspectInstalledAppMetadata(
  packageName: string
): Promise<InstalledApkMetadata> {
  if (!isNativeInstalledAppsAvailable()) {
    throw new Error(
      'Installed app inspection requires the Android APK build. Use Upload APK / ZIP in browser.'
    );
  }
  const raw = await InstalledApps.inspectApkMetadata({ packageName });
  return normalizeMetadata(raw, packageName);
}

/**
 * Copies one installed APK (base or a selected split) to cache and returns its bytes.
 * Never throws for large apps: returns `{ tooLarge: true, metadata }` so the UI can offer
 * a lightweight blueprint or a smaller split instead of crashing on a 24MB+ buffer.
 */
export async function loadInstalledAppApk(
  packageName: string,
  options?: { maxBytes?: number; splitPath?: string }
): Promise<InstalledApkLoadResult> {
  if (!isNativeInstalledAppsAvailable()) {
    throw new Error(
      'Installed app picker requires the Android APK build. Use Upload APK / ZIP in browser.'
    );
  }
  const res = await InstalledApps.copyApkToCache({
    packageName,
    maxBytes: options?.maxBytes ?? MAX_IN_MEMORY_APK_BYTES,
    ...(options?.splitPath ? { splitPath: options.splitPath } : {}),
  });
  const metadata = normalizeMetadata(res, packageName);
  const fileName = res.fileName || `${packageName}.apk`;

  if (res.tooLarge || !res.base64) {
    return {
      tooLarge: true,
      fileName,
      appName: metadata.appName,
      sizeBytes: res.sizeBytes || metadata.sizeBytes,
      limitBytes: res.limitBytes || options?.maxBytes || MAX_IN_MEMORY_APK_BYTES,
      metadata,
    };
  }

  const binary = atob(res.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return {
    tooLarge: false,
    bytes,
    fileName,
    appName: metadata.appName,
    sizeBytes: res.sizeBytes || bytes.length,
    metadata,
  };
}

/** Backward-compatible helper: throws when the APK is too large for an in-memory buffer. */
export async function loadInstalledAppApkBytes(packageName: string): Promise<{
  bytes: Uint8Array;
  fileName: string;
  appName: string;
  sizeBytes: number;
}> {
  const res = await loadInstalledAppApk(packageName);
  if (res.tooLarge) {
    throw new Error(
      `APK is ${(res.sizeBytes / (1024 * 1024)).toFixed(1)}MB (safe in-memory limit ${(
        res.limitBytes /
        (1024 * 1024)
      ).toFixed(0)}MB). Use the lightweight blueprint or pick a smaller split APK.`
    );
  }
  return {
    bytes: res.bytes,
    fileName: res.fileName,
    appName: res.appName,
    sizeBytes: res.sizeBytes,
  };
}
