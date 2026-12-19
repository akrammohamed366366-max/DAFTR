import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';

export function useBarcodeScanner() {
  const [supported, setSupported] = useState(false);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      setSupported(false);
      return;
    }

    let active = true;
    void (async () => {
      try {
        const res = await BarcodeScanner.isSupported();
        if (active) {
          setSupported(Boolean(res?.supported));
        }
      } catch {
        if (active) setSupported(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const scan = useCallback(async (): Promise<string | null> => {
    if (!supported || scanning) return null;
    setScanning(true);
    try {
      if (Capacitor.getPlatform() === 'android') {
        try {
          const mod = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
          if (!mod.available) {
            await BarcodeScanner.installGoogleBarcodeScannerModule();
          }
        } catch {
          // Proceed to scan; Google Play Services may handle prompt directly
        }
      }

      const result = await BarcodeScanner.scan();
      const first = result.barcodes?.[0];
      const code = (first?.rawValue ?? first?.displayValue ?? '').trim();
      return code || null;
    } catch {
      return null;
    } finally {
      setScanning(false);
    }
  }, [supported, scanning]);

  return { supported, scanning, scan };
}
