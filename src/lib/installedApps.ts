import { Capacitor, registerPlugin } from '@capacitor/core';
import type { InstalledAppInfo } from '../types/ai';

interface InstalledAppsPluginInterface {
  listInstalledApps(options?: {
    includeSystem?: boolean;
    includeIcons?: boolean;
  }): Promise<{ apps: InstalledAppInfo[]; count: number }>;
  copyApkToCache(options: {
    packageName: string;
    maxBytes?: number;
  }): Promise<{
    packageName: string;
    appName: string;
    fileName: string;
    sourceDir: string;
    cachePath: string;
    sizeBytes: number;
    base64: string;
  }>;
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

export async function loadInstalledAppApkBytes(packageName: string): Promise<{
  bytes: Uint8Array;
  fileName: string;
  appName: string;
  sizeBytes: number;
}> {
  if (!isNativeInstalledAppsAvailable()) {
    throw new Error('Installed app picker requires the Android APK build. Use Upload APK / ZIP in browser.');
  }
  const res = await InstalledApps.copyApkToCache({
    packageName,
    maxBytes: 24 * 1024 * 1024,
  });
  const binary = atob(res.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return {
    bytes,
    fileName: res.fileName || `${packageName}.apk`,
    appName: res.appName || packageName,
    sizeBytes: res.sizeBytes || bytes.length,
  };
}
