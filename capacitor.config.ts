import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'mz.co.vodamega.manager',
  appName: 'VodaMega Manager',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
}

export default config
