import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { BackIcon } from '../components/Icons';
import { useShop } from '../context/ShopContext';
import { useT } from '../i18n';

const LowStockPage: React.FC = () => {
  const { t, formatNum } = useT();
  const { isOwner, products, getBranchStock } = useShop();

  const [permState, setPermState] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  const lowStockItems = useMemo(
    () =>
      products
        .filter((p) => getBranchStock(p) <= p.lowStockThreshold)
        .sort((a, b) => getBranchStock(a) - getBranchStock(b) || a.name.localeCompare(b.name)),
    [products, getBranchStock]
  );

  const handleRequestNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setPermState(result);
    } catch {
      // Ignore browser errors
    }
  };

  const backButton = (
    <Link
      to="/"
      aria-label={t.sell.back}
      className="inline-flex items-center justify-center w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface shrink-0"
    >
      <BackIcon className="w-[20px] h-[20px]" />
    </Link>
  );

  return (
    <AppShell
      title={t.lowStock.title}
      subtitle={`${formatNum(lowStockItems.length)} ${t.home.itemsUnit}`}
      leadingAction={backButton}
    >
      {/* Notification Permission Bar */}
      {permState !== 'unsupported' && (
        <div className="border border-light-outline-variant rounded-md bg-light-surface-container-low px-3 py-2 flex items-center justify-between gap-2">
          <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {permState === 'granted'
              ? t.lowStock.notificationsEnabled
              : permState === 'denied'
              ? t.lowStock.notificationsDenied
              : t.lowStock.enableNotifications}
          </span>
          {permState === 'default' && (
            <button
              type="button"
              onClick={() => void handleRequestNotifications()}
              className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[12px] font-semibold shrink-0"
            >
              {t.settings.active}
            </button>
          )}
        </div>
      )}

      {/* Low-stock list with 1-tap Purchase link */}
      <section aria-label={t.lowStock.title}>
        <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
          {lowStockItems.length === 0 ? (
            <p className="px-3 py-6 text-center font-body text-[14px] text-light-on-surface-variant">
              {t.lowStock.empty}
            </p>
          ) : (
            lowStockItems.map((product) => (
              <div
                key={product.id}
                className="px-3 py-2.5 flex items-center justify-between gap-2 min-h-[58px]"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-title text-[15px] font-semibold text-light-on-surface break-words">
                    {product.name}
                  </span>
                  <div className="flex items-center gap-2 font-label text-[12px] font-medium tabular-nums">
                    <span className="text-danger">
                      {t.lowStock.stockVsThreshold
                        .replace('{stock}', formatNum(getBranchStock(product)))
                        .replace('{threshold}', formatNum(product.lowStockThreshold))}
                    </span>
                    {isOwner && (
                      <>
                        <span aria-hidden="true" className="text-light-on-surface-variant">
                          ·
                        </span>
                        <span className="text-light-on-surface-variant">
                          {t.lowStock.costLabel} {formatNum(product.cost)} {t.currency}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <Link
                  to={`/purchase?productId=${encodeURIComponent(product.id)}`}
                  className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[13px] font-semibold inline-flex items-center justify-center shrink-0"
                >
                  {t.lowStock.buyAction}
                </Link>
              </div>
            ))
          )}
        </div>
      </section>
    </AppShell>
  );
};

export default LowStockPage;
