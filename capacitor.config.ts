import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.clonex.pro',
  appName: 'Clone X Pro',
  webDir: 'dist',
  backgroundColor: '#14141C',
  android: {
    backgroundColor: '#14141C',
    allowMixedContent: true,
    captureInput: true,
    webContentsDebuggingEnabled: false
  },
  plugins: {
    CapacitorHttp: {
      enabled: false
    }
  }
};

export default config;
