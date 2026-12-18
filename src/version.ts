declare const __APP_VERSION__: string;

/**
 * Single source of truth for the app version, injected at build time from package.json
 * by vite.config.ts. Used by the OTA updater, the header, and the release pipeline.
 */
export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

export const APP_VERSION_LABEL = `v${APP_VERSION}`;
