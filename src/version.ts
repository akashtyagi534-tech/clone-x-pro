declare const __APP_VERSION__: string;
declare const __APP_BUILD__: string;

/**
 * Single source of truth for the app version, injected at build time from package.json
 * by vite.config.ts. Used by the OTA updater, the header, and the release pipeline.
 */
export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

export const APP_VERSION_LABEL = `v${APP_VERSION}`;

/**
 * Android versionCode of this build (CI run number), injected at build time so the UI can
 * show exactly which build is installed next to the version.
 */
export const APP_BUILD_NUMBER: string =
  typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : '0';

export const APP_FULL_VERSION_LABEL =
  APP_BUILD_NUMBER && APP_BUILD_NUMBER !== '0'
    ? `v${APP_VERSION} (Build #${APP_BUILD_NUMBER})`
    : `v${APP_VERSION}`;
