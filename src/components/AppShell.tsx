import React, { useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { usePWA } from '../context/PWAContext';
import { useKeyboardOffset } from '../hooks/useKeyboardOffset';
import { useLowStockNotification } from '../hooks/useLowStockNotification';
import { useT } from '../i18n';
import { useShop } from '../context/ShopContext';
import { acceptStaffInvite } from '../lib/ledgerApi';
import { BoxIcon, ChartIcon, HomeIcon, SettingsIcon, WalletIcon } from './Icons';

interface AppShellProps {
  title: string;
  subtitle?: string;
  leadingAction?: React.ReactNode;
  hideBottomNav?: boolean;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  title,
  subtitle,
  leadingAction,
  hideBottomNav = false,
  children,
}) => {
  const { t, formatNum } = useT();
  const { user } = useAuth();
  const { needRefresh, applyUpdate } = usePWA();
  const {
    shop,
    products,
    branches,
    activeBranchId,
    setActiveBranchId,
    getBranchStock,
    pendingUserInvites,
    isOnline,
    pendingWritesCount,
  } = useShop();

  const [acceptingId, setAcceptingId] = useState('');
  useKeyboardOffset();

  const lowStockCount = useMemo(
    () => products.filter((p) => getBranchStock(p) <= p.lowStockThreshold).length,
    [products, getBranchStock]
  );

  useLowStockNotification({
    shopId: shop?.id,
    lowStockCount,
    title: t.lowStock.notifTitle,
    body: t.lowStock.notifBody
      .replace('{count}', formatNum(lowStockCount))
      .replace('{shopName}', shop?.name ?? t.appName),
  });

  const syncText = !isOnline
    ? t.syncOffline.replace('{count}', formatNum(pendingWritesCount))
    : pendingWritesCount > 0
    ? t.syncPending
    : t.syncOnline;

  const displaySubtitle = subtitle ?? shop?.name ?? '';

  const tabs = [
    { to: '/', label: t.nav.home, icon: HomeIcon },
    { to: '/products', label: t.nav.products, icon: BoxIcon },
    { to: '/debts', label: t.nav.debts, icon: WalletIcon },
    { to: '/reports', label: t.nav.reports, icon: ChartIcon },
    { to: '/settings', label: t.nav.settings, icon: SettingsIcon },
  ];

  const handleAcceptInvite = async (inviteId: string) => {
    const invite = pendingUserInvites.find((i) => i.id === inviteId);
    if (!invite || !user?.uid || !user.email) return;
    setAcceptingId(inviteId);
    try {
      await acceptStaffInvite({
        invite,
        uid: user.uid,
        userEmail: user.email,
      });
    } finally {
      setAcceptingId('');
    }
  };

  return (
    <div
      className={`min-h-screen bg-light-surface text-light-on-surface flex flex-col max-w-md md:max-w-2xl mx-auto md:border-x md:border-light-outline-variant relative ${
        hideBottomNav ? 'pb-40' : 'pb-20'
      }`}
    >
      {needRefresh && (
        <button
          type="button"
          onClick={() => void applyUpdate()}
          className="w-full bg-light-primary text-light-on-primary px-3 py-2 text-center font-label text-[13px] font-semibold border-b border-light-outline-variant no-print"
        >
          {t.updateAvailable}
        </button>
      )}

      <header className="sticky top-0 z-30 bg-light-surface border-b border-light-outline-variant px-3 py-2.5 flex flex-col gap-2 no-print">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {leadingAction}
            <h1 className="font-headline text-[16px] leading-[22px] font-bold text-light-on-surface truncate">
              {title}
            </h1>
            {displaySubtitle && (
              <span className="font-label text-[12px] leading-[16px] font-medium text-light-on-surface-variant truncate hidden sm:inline">
                • {displaySubtitle}
              </span>
            )}
          </div>

          <span className="font-label text-[11px] sm:text-[12px] leading-[16px] font-medium text-light-on-surface-variant whitespace-nowrap shrink-0 tabular-nums">
            {syncText}
          </span>
        </div>

        {/* Branch switcher in header only when shop has more than one branch */}
        {branches.length > 1 && (
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-light-outline-variant">
            <label
              htmlFor="header-branch-select"
              className="font-label text-[12px] font-medium text-light-on-surface-variant shrink-0"
            >
              {t.branches.switchLabel}
            </label>
            <select
              id="header-branch-select"
              value={activeBranchId}
              onChange={(e) => setActiveBranchId(e.target.value)}
              className="flex-1 min-w-0 min-h-[44px] px-2 rounded-md bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-label text-[13px] font-semibold focus:border-light-primary focus:outline-none"
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </header>

      <main className="flex-1 px-3 pt-3 flex flex-col gap-3 min-w-0">
        {!shop && pendingUserInvites.length > 0 && (
          <section
            aria-label={t.auth.pendingInviteTitle}
            className="border border-light-outline-variant rounded-md bg-light-surface-container-low p-3 flex flex-col gap-2 no-print"
          >
            <h2 className="font-title text-[14px] font-semibold text-light-on-surface">
              {t.auth.pendingInviteTitle}
            </h2>
            {pendingUserInvites.map((invite) => (
              <div
                key={invite.id}
                className="flex items-center justify-between gap-2 border-t border-light-outline-variant pt-2"
              >
                <span className="font-body text-[13px] text-light-on-surface min-w-0 break-words">
                  {t.auth.pendingInviteBody.replace('{shopName}', invite.shopName)}
                </span>
                <button
                  type="button"
                  disabled={acceptingId === invite.id}
                  onClick={() => void handleAcceptInvite(invite.id)}
                  className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[12px] font-semibold shrink-0 disabled:opacity-50"
                >
                  {acceptingId === invite.id
                    ? t.auth.acceptingInvite
                    : t.auth.acceptInviteBtn}
                </button>
              </div>
            ))}
          </section>
        )}

        {children}
      </main>

      {!hideBottomNav && (
        <nav
          aria-label={t.appName}
          className="fixed bottom-0 inset-x-0 z-30 max-w-md md:max-w-2xl mx-auto bg-light-surface border-t border-light-outline-variant grid grid-cols-5 items-center no-print"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.to === '/'}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 min-h-[56px] ${
                    isActive
                      ? 'text-light-primary border-t-2 border-light-primary'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`
                }
              >
                <Icon className="w-[20px] h-[20px] shrink-0" />
                <span className="font-label text-[11px] sm:text-[12px] leading-[14px] font-medium truncate max-w-full px-0.5">
                  {tab.label}
                </span>
              </NavLink>
            );
          })}
        </nav>
      )}
    </div>
  );
};
