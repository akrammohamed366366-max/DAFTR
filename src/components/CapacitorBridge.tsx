import React, { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { useLocation, useNavigate } from 'react-router-dom';

const STATUS_BAR_COLOR = '#14532D';

export const CapacitorBridge: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const pathnameRef = useRef(location.pathname);

  useEffect(() => {
    pathnameRef.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let active = true;
    let removeListener: (() => Promise<void>) | undefined;

    void (async () => {
      try {
        const [{ StatusBar, Style }, { SplashScreen }] = await Promise.all([
          import('@capacitor/status-bar'),
          import('@capacitor/splash-screen'),
        ]);
        try {
          await StatusBar.setOverlaysWebView({ overlay: false });
          await StatusBar.setBackgroundColor({ color: STATUS_BAR_COLOR });
          await StatusBar.setStyle({ style: Style.Dark });
        } catch {
          // Ignore on unsupported devices
        }
        try {
          await SplashScreen.hide({ fadeOutDuration: 0 });
        } catch {
          // Ignore if already hidden
        }
      } catch {
        // Ignore dynamic import failures
      }

      if (!active) return;

      try {
        const { App: CapApp } = await import('@capacitor/app');
        const handle = await CapApp.addListener('backButton', ({ canGoBack }) => {
          const current = pathnameRef.current;
          if (current === '/' || current === '/login') {
            void CapApp.exitApp();
          } else if (canGoBack) {
            navigate(-1);
          } else {
            navigate('/', { replace: true });
          }
        });
        if (!active) {
          void handle.remove();
        } else {
          removeListener = () => handle.remove();
        }
      } catch {
        // Ignore on unsupported devices
      }
    })();

    return () => {
      active = false;
      if (removeListener) {
        void removeListener();
      }
    };
  }, [navigate]);

  return null;
};
