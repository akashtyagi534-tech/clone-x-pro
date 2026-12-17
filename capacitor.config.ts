import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.clonex.pro',
  appName: 'Clone X Pro',
  webDir: 'dist',
  backgroundColor: '#05080D',
  android: {
    backgroundColor: '#05080D',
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
