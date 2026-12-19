import React, { memo, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { CartIcon, CloseIcon, PdfIcon, SellIcon } from '../components/Icons';
import { PrintReceipt, ReceiptData } from '../components/PrintReceipt';
import { usePWA } from '../context/PWAContext';
import { useShop } from '../context/ShopContext';
import { useT } from '../i18n';
import { formatCairoTime, isSameCairoDay } from '../lib/dateCairo';
import { fromPiasters, toPiasters } from '../lib/money';
import { printOrShareReceipt } from '../lib/printHelpers';
import { LedgerTransaction } from '../types';

const TransactionRow = memo<{
  tx: LedgerTransaction;
  partyName?: string;
  currency: string;
  lang: 'ar' | 'en';
  canViewCost: boolean;
  labels: {
    saleCash: string;
    saleCredit: string;
    purchaseLabel: string;
    paymentIn: string;
    paymentOut: string;
    itemsUnit: string;
    cancelledLabel: string;
  };
  formatNum: (n: number) => string;
}>(({ tx, partyName, currency, lang, canViewCost, labels, formatNum }) => {
  let title = '';
  let amountPrefix = '';
  let amountColor = 'text-light-on-surface';

  if (tx.type === 'sale') {
    if (tx.paymentMethod === 'cash') {
      title = `${labels.saleCash} • ${formatNum(tx.items.length)} ${labels.itemsUnit}`;
      amountPrefix = '+';
      amountColor = 'text-light-primary';
    } else {
      title = partyName ? `${labels.saleCredit} • ${partyName}` : labels.saleCredit;
      amountColor = 'text-danger';
    }
  } else if (tx.type === 'purchase') {
    title = partyName ? `${labels.purchaseLabel} • ${partyName}` : labels.purchaseLabel;
    amountPrefix = '-';
  } else if (tx.type === 'payment_in') {
    title = partyName ? `${labels.paymentIn} • ${partyName}` : labels.paymentIn;
    amountPrefix = '+';
    amountColor = 'text-light-primary';
  } else {
    title = partyName ? `${labels.paymentOut} • ${partyName}` : labels.paymentOut;
    amountPrefix = '-';
  }

  const hideAmount = tx.type === 'purchase' && !canViewCost;

  return (
    <div className="px-3 py-2 flex items-center justify-between gap-2 min-h-[52px]">
      <div className="flex flex-col min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`font-body text-[14px] truncate ${
              tx.cancelled
                ? 'line-through text-light-on-surface-variant'
                : 'text-light-on-surface'
            }`}
          >
            {title}
          </span>
          {tx.cancelled && (
            <span className="font-label text-[11px] font-semibold text-danger shrink-0">
              ({labels.cancelledLabel})
            </span>
          )}
        </div>
        <span className="font-label text-[12px] font-medium text-light-on-surface-variant tabular-nums">
          {formatCairoTime(tx.createdAt, lang)}
        </span>
      </div>
      {!hideAmount ? (
        <span
          className={`font-label text-[14px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${
            tx.cancelled ? 'text-light-on-surface-variant line-through' : amountColor
          }`}
        >
          {amountPrefix}
          {formatNum(tx.total)} {currency}
        </span>
      ) : (
        <span className="font-label text-[12px] text-light-on-surface-variant shrink-0">—</span>
      )}
    </div>
  );
});

const HomePage: React.FC = () => {
  const { t, lang, formatNum } = useT();
  const { receiptPrintEnabled } = usePWA();
  const {
    shop,
    isOwner,
    products,
    customers,
    suppliers,
    transactions,
    branches,
    activeBranchId,
    getBranchStock,
  } = useShop();
  const location = useLocation();
  const navigate = useNavigate();

  const routeState = location.state as {
    confirmation?: string;
    receiptSale?: ReceiptData;
  } | null;
  const routeNotice = routeState?.confirmation ?? '';
  const routeReceipt = routeState?.receiptSale ?? null;

  const [confirmation, setConfirmation] = useState(routeNotice);
  const [pendingReceipt, setPendingReceipt] = useState<ReceiptData | null>(() =>
    receiptPrintEnabled && routeReceipt ? routeReceipt : null
  );

  useEffect(() => {
    if (!routeNotice && !routeReceipt) return;
    if (routeNotice) setConfirmation(routeNotice);
    if (receiptPrintEnabled && routeReceipt) setPendingReceipt(routeReceipt);
    navigate(location.pathname, { replace: true, state: null });
  }, [routeNotice, routeReceipt, receiptPrintEnabled, location.pathname, navigate]);

  useEffect(() => {
    if (!confirmation) return;
    const timer = setTimeout(() => setConfirmation(''), 2000);
    return () => clearTimeout(timer);
  }, [confirmation]);

  const defaultBranchId = shop?.defaultBranchId || branches[0]?.id || 'main';
  const branchTransactions = useMemo(() => {
    if (branches.length <= 1) return transactions;
    return transactions.filter(
      (tx) => (tx.branchId || defaultBranchId) === activeBranchId
    );
  }, [transactions, branches.length, defaultBranchId, activeBranchId]);

  const todayStats = useMemo(() => {
    let salesPiasters = 0;
    let profitPiasters = 0;
    for (const tx of branchTransactions) {
      if (tx.cancelled) continue;
      if (tx.type === 'sale' && isSameCairoDay(tx.createdAt)) {
        salesPiasters += toPiasters(tx.total);
        for (const item of tx.items) {
          profitPiasters += (toPiasters(item.price) - toPiasters(item.cost)) * item.qty;
        }
      }
    }
    return {
      sales: fromPiasters(salesPiasters),
      profit: fromPiasters(profitPiasters),
    };
  }, [branchTransactions]);

  const customerDebts = useMemo(() => {
    const piasters = customers.reduce((sum, c) => sum + toPiasters(c.balance), 0);
    return fromPiasters(piasters);
  }, [customers]);

  const lowStockCount = useMemo(
    () => products.filter((p) => getBranchStock(p) <= p.lowStockThreshold).length,
    [products, getBranchStock]
  );

  const partyLookup = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of customers) map[c.id] = c.name;
    for (const s of suppliers) map[s.id] = s.name;
    return map;
  }, [customers, suppliers]);

  const recentTransactions = useMemo(
    () => branchTransactions.slice(0, 6),
    [branchTransactions]
  );

  return (
    <AppShell title={t.appName}>
      <div className="flex flex-col gap-3 hide-on-receipt-print">
        {confirmation && (
          <p
            role="status"
            className="border border-light-outline-variant rounded-md bg-light-surface-container-low px-3 py-2 font-label text-[13px] font-semibold text-light-primary"
          >
            {confirmation}
          </p>
        )}

        {pendingReceipt && (
          <div className="border border-light-outline-variant rounded-md bg-light-surface-container-low px-3 py-2 flex items-center justify-between gap-2 no-print">
            <button
              type="button"
              onClick={() =>
                void printOrShareReceipt({
                  lang,
                  shopName: pendingReceipt.shopName,
                  receiptTitle: t.receipt.title,
                  paymentLabel:
                    pendingReceipt.paymentMethod === 'cash'
                      ? t.receipt.cash
                      : t.receipt.credit,
                  customerLabel: t.receipt.customer,
                  partyName: pendingReceipt.partyName,
                  colItem: t.receipt.item,
                  colQty: t.receipt.qty,
                  colTotal: t.receipt.total,
                  grandTotalLabel: t.receipt.grandTotal,
                  currency: t.currency,
                  items: pendingReceipt.items,
                  total: pendingReceipt.total,
                  paymentMethod: pendingReceipt.paymentMethod,
                  timestampMs: pendingReceipt.timestampMs,
                  formatNum,
                })
              }
              className="flex-1 min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <PdfIcon className="w-4 h-4" />
              <span>{t.home.printReceipt}</span>
            </button>
            <button
              type="button"
              onClick={() => setPendingReceipt(null)}
              aria-label={t.products.close}
              className="w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface text-light-on-surface-variant flex items-center justify-center shrink-0"
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Top Summary Figures (Profit hidden for staff) */}
        <section
          aria-label={t.home.todaySales}
          className={`grid ${
            isOwner ? 'grid-cols-3' : 'grid-cols-2'
          } border border-light-outline-variant rounded-md bg-light-surface`}
        >
          <div className="p-2.5 sm:p-3 flex flex-col gap-0.5 min-w-0">
            <span className="font-label text-[11px] sm:text-[12px] font-medium text-light-on-surface-variant truncate">
              {t.home.todaySales}
            </span>
            <span className="font-headline text-[16px] sm:text-[18px] leading-[22px] sm:leading-[24px] font-bold text-light-on-surface tabular-nums break-all">
              {formatNum(todayStats.sales)}
            </span>
            <span className="font-label text-[11px] sm:text-[12px] font-medium text-light-on-surface-variant">
              {t.currency}
            </span>
          </div>

          {isOwner && (
            <div className="p-2.5 sm:p-3 flex flex-col gap-0.5 border-s border-light-outline-variant min-w-0">
              <span className="font-label text-[11px] sm:text-[12px] font-medium text-light-on-surface-variant truncate">
                {t.home.todayProfit}
              </span>
              <span className="font-headline text-[16px] sm:text-[18px] leading-[22px] sm:leading-[24px] font-bold text-light-primary tabular-nums break-all">
                {formatNum(todayStats.profit)}
              </span>
              <span className="font-label text-[11px] sm:text-[12px] font-medium text-light-on-surface-variant">
                {t.currency}
              </span>
            </div>
          )}

          <Link
            to="/debts"
            className="p-2.5 sm:p-3 flex flex-col gap-0.5 border-s border-light-outline-variant hover:bg-light-surface-container-low min-w-0"
          >
            <span className="font-label text-[11px] sm:text-[12px] font-medium text-light-on-surface-variant truncate">
              {t.home.customerDebts}
            </span>
            <span className="font-headline text-[16px] sm:text-[18px] leading-[22px] sm:leading-[24px] font-bold text-danger tabular-nums break-all">
              {formatNum(customerDebts)}
            </span>
            <span className="font-label text-[11px] sm:text-[12px] font-medium text-light-on-surface-variant">
              {t.currency}
            </span>
          </Link>
        </section>

        {/* Low-Stock Count Line */}
        <Link
          to="/low-stock"
          className="border border-light-outline-variant rounded-md bg-light-surface-container-low px-3 py-2 flex items-center justify-between hover:bg-light-surface-container-high min-h-[44px]"
        >
          <span className="font-body text-[14px] text-light-on-surface">
            {t.home.lowStock}
          </span>
          <span className="font-label text-[14px] font-semibold text-danger tabular-nums">
            {formatNum(lowStockCount)} {t.home.itemsUnit}
          </span>
        </Link>

        {/* Two Large Buttons: Sell & Purchase */}
        <section aria-label={t.home.sell} className="grid grid-cols-2 gap-2">
          <Link
            to="/sell"
            className="min-h-[64px] rounded-md bg-light-primary text-light-on-primary flex items-center justify-center gap-2 font-headline"
          >
            <SellIcon className="w-[22px] h-[22px]" />
            <span className="text-[18px] font-bold">{t.home.sell}</span>
          </Link>

          <Link
            to="/purchase"
            className="min-h-[64px] rounded-md bg-light-surface-container-low border border-light-outline-variant text-light-on-surface flex items-center justify-center gap-2 font-headline hover:bg-light-surface-container-high"
          >
            <CartIcon className="w-[22px] h-[22px]" />
            <span className="text-[18px] font-bold">{t.home.purchase}</span>
          </Link>
        </section>

        {/* Today's Last Transactions List */}
        <section aria-label={t.home.lastTransactions} className="flex flex-col gap-1">
          <div className="flex items-center justify-between py-1">
            <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
              {t.home.lastTransactions}
            </h2>
            <Link
              to="/transactions"
              className="font-label text-[12px] font-medium text-light-primary hover:underline min-h-[44px] inline-flex items-center px-1"
            >
              {t.home.viewAll}
            </Link>
          </div>

          <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
            {recentTransactions.length === 0 ? (
              <p className="px-3 py-6 text-center text-[14px] text-light-on-surface-variant">
                {t.home.emptyTransactions}
              </p>
            ) : (
              recentTransactions.map((tx) => (
                <TransactionRow
                  key={tx.id}
                  tx={tx}
                  partyName={tx.partyId ? partyLookup[tx.partyId] : undefined}
                  currency={t.currency}
                  lang={lang}
                  canViewCost={isOwner}
                  formatNum={formatNum}
                  labels={{
                    saleCash: t.home.saleCash,
                    saleCredit: t.home.saleCredit,
                    purchaseLabel: t.home.purchaseLabel,
                    paymentIn: t.home.paymentIn,
                    paymentOut: t.home.paymentOut,
                    itemsUnit: t.home.itemsUnit,
                    cancelledLabel: t.transactions.cancelledLabel,
                  }}
                />
              ))
            )}
          </div>
        </section>
      </div>

      <PrintReceipt data={pendingReceipt} />
    </AppShell>
  );
};

export default HomePage;
