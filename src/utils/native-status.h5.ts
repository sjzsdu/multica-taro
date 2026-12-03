import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'

/**
 * The APK runs in an Android WebView whose window background is white. Without
 * this, the system paints white clock/battery icons on that white background,
 * so the status bar is unreadable. Force dark icons and keep the WebView below
 * the bar; in a normal browser this is a no-op.
 */
export function initNativeStatusBar(): void {
  if (!Capacitor.isNativePlatform()) return
  void StatusBar.setOverlaysWebView({ overlay: false })
  void StatusBar.setStyle({ style: Style.Dark })
  void StatusBar.setBackgroundColor({ color: '#f4f6fa' })
}
