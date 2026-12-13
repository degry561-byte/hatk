import { useEffect } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { ThemeMode } from '../types/hat';

/**
 * Integrates theme-color meta tag, native Capacitor StatusBar styling,
 * and Android hardware back navigation across Capacitor Android and mobile browsers.
 */
export function useAndroidSystem(
  theme: ThemeMode,
  onHardwareBack: () => boolean
) {
  useEffect(() => {
    const color = theme === 'dark' ? '#050507' : '#F6F7FA';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', color);
    }

    if (!Capacitor.isNativePlatform()) {
      return;
    }

    StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
    StatusBar.setBackgroundColor({ color }).catch(() => {});
    StatusBar.setStyle({
      style: theme === 'dark' ? Style.Dark : Style.Light,
    }).catch(() => {});
  }, [theme]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      return;
    }

    const listenerPromise = CapApp.addListener('backButton', ({ canGoBack }) => {
      const handled = onHardwareBack();
      if (handled) {
        return;
      }
      if (canGoBack && window.history.length > 1) {
        window.history.back();
        return;
      }
      CapApp.exitApp().catch(() => {});
    });

    return () => {
      listenerPromise.then((handle) => handle.remove()).catch(() => {});
    };
  }, [onHardwareBack]);
}
