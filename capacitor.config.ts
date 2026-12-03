import type { CapacitorConfig } from '@capacitor/cli'

// Android 包只做 WebView 容器：加载 build:h5 产出的 dist/。
// WebView 内的页面 Origin 是 https://localhost，没有 nginx 同源反代，
// 因此构建 APK 时必须用 TARO_APP_API_BASE 指定后端绝对地址。
const config: CapacitorConfig = {
  appId: 'com.multica.mobile',
  appName: 'Multica',
  webDir: 'dist',
  plugins: {
    // The page background is light, so the system bar needs dark icons.
    // `initNativeStatusBar()` re-applies this at runtime.
    StatusBar: {
      style: 'DARK',
      overlaysWebView: false,
      backgroundColor: '#f4f6fa',
    },
  },
}

export default config
