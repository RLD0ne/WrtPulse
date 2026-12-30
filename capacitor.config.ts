import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.wrtpulse.app',
  appName: 'WrtPulse',
  webDir: 'dist',
  server: {
    // Allow direct HTTP requests to local OpenWrt routers (e.g. http://192.168.20.1/ubus)
    androidScheme: 'http',
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
  },
  plugins: {
    CapacitorHttp: {
      // Routes fetch() through native Android HttpURLConnection to bypass WebView CORS
      enabled: true,
    },
  },
};

export default config;
