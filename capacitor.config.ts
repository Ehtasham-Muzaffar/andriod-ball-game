import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.solarisdrift.game',
  appName: 'Solaris Drift 3D',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#090D16',
    allowMixedContent: false,
  },
};

export default config;
