import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.clonex.pro',
  appName: 'Clone X Pro',
  webDir: 'dist',
  backgroundColor: '#0D0D12',
  android: {
    backgroundColor: '#0D0D12',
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
