import { useEffect } from 'react';
import { STORAGE_KEYS } from '../config/brand';

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function useLowStockNotification(params: {
  shopId?: string;
  lowStockCount: number;
  title: string;
  body: string;
}): void {
  const { shopId, lowStockCount, title, body } = params;

  useEffect(() => {
    if (!shopId || lowStockCount <= 0) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    const storageKey = `${STORAGE_KEYS.lowStockNotifiedPrefix}${shopId}`;
    const todayKey = getTodayKey();
    try {
      if (localStorage.getItem(storageKey) === todayKey) return;
      localStorage.setItem(storageKey, todayKey);
    } catch {
      return;
    }

    try {
      new Notification(title, { body, tag: 'low-stock-daily' });
    } catch {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then((reg) => reg.showNotification(title, { body, tag: 'low-stock-daily' }))
          .catch(() => {
            // Ignore notification errors in restricted webviews
          });
      }
    }
  }, [shopId, lowStockCount, title, body]);
}
