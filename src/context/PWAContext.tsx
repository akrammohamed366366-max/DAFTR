import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { STORAGE_KEYS } from '../config/brand';

const RECEIPT_PREF_KEY = STORAGE_KEYS.receiptEnabled;

interface PWAContextValue {
  offlineReady: boolean;
  needRefresh: boolean;
  applyUpdate: () => Promise<void>;
  receiptPrintEnabled: boolean;
  setReceiptPrintEnabled: (enabled: boolean) => void;
}

const PWAContext = createContext<PWAContextValue | null>(null);

export const PWAProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isNative = Capacitor.isNativePlatform();
  const [offlineReady, setOfflineReady] = useState(isNative);
  const [needRefresh, setNeedRefresh] = useState(false);
  const [receiptPrintEnabled, setReceiptPrintEnabledState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(RECEIPT_PREF_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    if (isNative) {
      setOfflineReady(true);
      return;
    }
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    if (!import.meta.env.PROD) {
      // Remove any stale dev service worker registered before devOptions was disabled
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {
          // Ignore in restricted environments
        });
      return;
    }

    if (navigator.serviceWorker.controller) {
      setOfflineReady(true);
    }

    navigator.serviceWorker.ready
      .then((reg) => {
        if (reg.active) {
          setOfflineReady(true);
        }
      })
      .catch(() => {
        // Ignore in restricted environments
      });

    let active = true;
    void import('virtual:pwa-register')
      .then(({ registerSW }) => {
        if (!active) return;
        updateSwRef.current = registerSW({
          immediate: true,
          onOfflineReady() {
            setOfflineReady(true);
          },
          onNeedRefresh() {
            setNeedRefresh(true);
          },
        });
      })
      .catch(() => {
        // Ignore in restricted environments
      });

    return () => {
      active = false;
    };
  }, [isNative]);

  const applyUpdate = useCallback(async () => {
    if (updateSwRef.current) {
      await updateSwRef.current(true);
    } else {
      window.location.reload();
    }
  }, []);

  const setReceiptPrintEnabled = useCallback((enabled: boolean) => {
    setReceiptPrintEnabledState(enabled);
    try {
      localStorage.setItem(RECEIPT_PREF_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage error
    }
  }, []);

  const value = useMemo<PWAContextValue>(
    () => ({
      offlineReady,
      needRefresh,
      applyUpdate,
      receiptPrintEnabled,
      setReceiptPrintEnabled,
    }),
    [offlineReady, needRefresh, applyUpdate, receiptPrintEnabled, setReceiptPrintEnabled]
  );

  return <PWAContext.Provider value={value}>{children}</PWAContext.Provider>;
};

export function usePWA(): PWAContextValue {
  const ctx = useContext(PWAContext);
  if (!ctx) throw new Error('usePWA must be used inside PWAProvider');
  return ctx;
}
