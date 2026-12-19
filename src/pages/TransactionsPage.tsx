import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { BackIcon, PdfIcon } from '../components/Icons';
import { PrintReceipt, ReceiptData } from '../components/PrintReceipt';
import { VirtualList } from '../components/VirtualList';
import { useShop } from '../context/ShopContext';
import { useT } from '../i18n';
import { formatCairoTime, getCairoDayKey, shiftCairoDayKey } from '../lib/dateCairo';
import { commitCancelTransaction } from '../lib/ledgerApi';
import { multiplyMoney } from '../lib/money';
import { printOrShareReceipt } from '../lib/printHelpers';
import { LedgerTransaction } from '../types';

type FilterType = 'all' | 'sale' | 'purchase' | 'payments';

function formatDayLabel(
  dayKey: string,
  todayLabel: string,
  yesterdayLabel: string
): string {
  const todayKey = getCairoDayKey(new Date());
  const yestKey = shiftCairoDayKey(todayKey, -1);
  if (dayKey === todayKey) return todayLabel;
  if (dayKey === yestKey) return yesterdayLabel;
  return dayKey;
}

const TransactionRowCard = memo<{
  tx: LedgerTransaction;
  partyName?: string;
  expanded: boolean;
  confirmingCancel: boolean;
  cancelling: boolean;
  canCancel: boolean;
  canViewCost: boolean;
  currency: string;
  lang: 'ar' | 'en';
  labels: {
    saleCash: string;
    saleCredit: string;
    purchaseLabel: string;
    paymentIn: string;
    paymentOut: string;
    itemsUnit: string;
    cancelledLabel: string;
    cancelTransaction: string;
    confirmCancelText: string;
    confirmCancelBtn: string;
    keepBtn: string;
    noItems: string;
    printReceipt: string;
  };
  onToggleExpand: (id: string) => void;
  onRequestCancel: (id: string) => void;
  onAbortCancel: () => void;
  onConfirmCancel: (tx: LedgerTransaction) => void;
  onPrintReceipt: (tx: LedgerTransaction) => void;
  formatNum: (n: number) => string;
}>(({
  tx,
  partyName,
  expanded,
  confirmingCancel,
  cancelling,
  canCancel,
  canViewCost,
  currency,
  lang,
  labels,
  onToggleExpand,
  onRequestCancel,
  onAbortCancel,
  onConfirmCancel,
  onPrintReceipt,
  formatNum,
}) => {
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

  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => onToggleExpand(tx.id)}
        className="w-full px-3 py-2.5 text-start flex items-center justify-between gap-2 min-h-[54px] hover:bg-light-surface-container-low"
      >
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

        {(tx.type !== 'purchase' || canViewCost) && (
          <span
            className={`font-label text-[14px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${
              tx.cancelled ? 'text-light-on-surface-variant line-through' : amountColor
            }`}
          >
            {amountPrefix}
            {formatNum(tx.total)} {currency}
          </span>
        )}
      </button>

      {expanded && (
        <div className="px-3 pb-3 pt-2 border-t border-light-outline-variant bg-light-surface-container-low flex flex-col gap-2">
          {tx.items.length === 0 ? (
            <p className="text-[13px] text-light-on-surface-variant">{labels.noItems}</p>
          ) : (
            <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
              {tx.items.map((item, idx) => {
                const unit = tx.type === 'sale' ? item.price : item.cost;
                const lineTotal = multiplyMoney(unit, item.qty);
                const showAmount = tx.type === 'sale' || canViewCost;
                return (
                  <div
                    key={`${item.productId}-${idx}`}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[13px]"
                  >
                    <span className="text-light-on-surface truncate">
                      {item.name} × {formatNum(item.qty)}
                    </span>
                    {showAmount && (
                      <span className="font-semibold text-light-on-surface tabular-nums shrink-0">
                        {formatNum(lineTotal)} {currency}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {!tx.cancelled && (
            !confirmingCancel ? (
              <div className="flex items-center gap-2">
                {tx.type === 'sale' && (
                  <button
                    type="button"
                    onClick={() => onPrintReceipt(tx)}
                    className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-light-primary text-[13px] font-semibold inline-flex items-center gap-1"
                  >
                    <PdfIcon className="w-4 h-4" />
                    <span>{labels.printReceipt}</span>
                  </button>
                )}
                {canCancel && (
                  <button
                    type="button"
                    onClick={() => onRequestCancel(tx.id)}
                    className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-danger text-[13px] font-semibold"
                  >
                    {labels.cancelTransaction}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-danger-container border border-light-outline-variant rounded-md px-3 py-2">
                <span className="text-[12px] font-medium text-danger">
                  {labels.confirmCancelText}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={() => onConfirmCancel(tx)}
                    className="min-h-[44px] px-3 rounded-md bg-danger text-on-danger text-[12px] font-semibold disabled:opacity-50"
                  >
                    {labels.confirmCancelBtn}
                  </button>
                  <button
                    type="button"
                    onClick={onAbortCancel}
                    className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-[12px]"
                  >
                    {labels.keepBtn}
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
});

const TransactionsPage: React.FC = () => {
  const { t, lang, formatNum } = useT();
  const {
    shop,
    isOwner,
    products,
    customers,
    suppliers,
    transactions,
    branches,
    activeBranchId,
    existingStockIds,
  } = useShop();

  const [filter, setFilter] = useState<FilterType>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const cancellingRef = useRef(false);
  const [receiptData, setReceiptData] = useState<ReceiptData | null>(null);

  const partyLookup = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of customers) map[c.id] = c.name;
    for (const s of suppliers) map[s.id] = s.name;
    return map;
  }, [customers, suppliers]);

  const productIdSet = useMemo(() => new Set(products.map((p) => p.id)), [products]);
  const customerIdSet = useMemo(() => new Set(customers.map((c) => c.id)), [customers]);
  const supplierIdSet = useMemo(() => new Set(suppliers.map((s) => s.id)), [suppliers]);
  const defaultBranchId = shop?.defaultBranchId || branches[0]?.id || 'main';

  const branchTransactions = useMemo(() => {
    if (branches.length <= 1) return transactions;
    return transactions.filter(
      (tx) => (tx.branchId || defaultBranchId) === activeBranchId
    );
  }, [transactions, branches.length, defaultBranchId, activeBranchId]);

  const filtered = useMemo(() => {
    if (filter === 'all') return branchTransactions;
    if (filter === 'sale') return branchTransactions.filter((tx) => tx.type === 'sale');
    if (filter === 'purchase')
      return branchTransactions.filter((tx) => tx.type === 'purchase');
    return branchTransactions.filter(
      (tx) => tx.type === 'payment_in' || tx.type === 'payment_out'
    );
  }, [branchTransactions, filter]);

  const groupedByDay = useMemo(() => {
    const groups: Array<{ dayKey: string; items: LedgerTransaction[] }> = [];
    const indexByDay: Record<string, number> = {};
    for (const tx of filtered) {
      const key = getCairoDayKey(tx.createdAt);
      if (indexByDay[key] === undefined) {
        indexByDay[key] = groups.length;
        groups.push({ dayKey: key, items: [] });
      }
      groups[indexByDay[key]].items.push(tx);
    }
    return groups;
  }, [filtered]);

  const handleToggleExpand = useCallback((id: string) => {
    setExpandedId((curr) => (curr === id ? null : id));
    setConfirmCancelId(null);
  }, []);

  const handleAbortCancel = useCallback(() => {
    setConfirmCancelId(null);
  }, []);

  const rowLabels = useMemo(
    () => ({
      saleCash: t.home.saleCash,
      saleCredit: t.home.saleCredit,
      purchaseLabel: t.home.purchaseLabel,
      paymentIn: t.home.paymentIn,
      paymentOut: t.home.paymentOut,
      itemsUnit: t.home.itemsUnit,
      cancelledLabel: t.transactions.cancelledLabel,
      cancelTransaction: t.transactions.cancelTransaction,
      confirmCancelText: t.transactions.confirmCancelText,
      confirmCancelBtn: t.transactions.confirmCancelBtn,
      keepBtn: t.transactions.keepBtn,
      noItems: t.transactions.noItems,
      printReceipt: t.home.printReceipt,
    }),
    [t.home, t.transactions]
  );

  const handleConfirmCancel = useCallback(
    async (tx: LedgerTransaction) => {
      if (!shop || !isOwner || cancellingRef.current) return;
      cancellingRef.current = true;
      setCancelling(true);
      setErrorMsg('');
      try {
        await commitCancelTransaction({
          shopId: shop.id,
          tx,
          existingProductIds: productIdSet,
          existingCustomerIds: customerIdSet,
          existingSupplierIds: supplierIdSet,
          hasBranches: branches.length > 0,
          existingStockIds,
          defaultBranchId,
        });
        setConfirmCancelId(null);
      } catch {
        setErrorMsg(t.error.errorSaveFailed);
      } finally {
        cancellingRef.current = false;
        setCancelling(false);
      }
    },
    [
      shop,
      isOwner,
      productIdSet,
      customerIdSet,
      supplierIdSet,
      branches.length,
      existingStockIds,
      defaultBranchId,
      t.error.errorSaveFailed,
    ]
  );

  const handlePrintReceipt = useCallback(
    (tx: LedgerTransaction) => {
      const data: ReceiptData = {
        shopName: shop?.name ?? t.appName,
        items: tx.items,
        total: tx.total,
        paymentMethod: tx.paymentMethod,
        partyName: tx.partyId ? partyLookup[tx.partyId] : undefined,
        timestampMs: tx.createdAt ? tx.createdAt.seconds * 1000 : Date.now(),
      };
      setReceiptData(data);
      setTimeout(() => {
        void printOrShareReceipt({
          lang,
          shopName: data.shopName,
          receiptTitle: t.receipt.title,
          paymentLabel: data.paymentMethod === 'cash' ? t.receipt.cash : t.receipt.credit,
          customerLabel: t.receipt.customer,
          partyName: data.partyName,
          colItem: t.receipt.item,
          colQty: t.receipt.qty,
          colTotal: t.receipt.total,
          grandTotalLabel: t.receipt.grandTotal,
          currency: t.currency,
          items: data.items,
          total: data.total,
          paymentMethod: data.paymentMethod,
          timestampMs: data.timestampMs,
          formatNum,
        });
      }, 30);
    },
    [
      shop?.name,
      t.appName,
      t.receipt,
      t.currency,
      lang,
      formatNum,
      partyLookup,
    ]
  );

  const backButton = (
    <Link
      to="/"
      aria-label={t.sell.back}
      className="inline-flex items-center justify-center w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface shrink-0"
    >
      <BackIcon className="w-[20px] h-[20px]" />
    </Link>
  );

  const filters: Array<{ id: FilterType; label: string }> = [
    { id: 'all', label: t.transactions.filterAll },
    { id: 'sale', label: t.transactions.filterSales },
    { id: 'purchase', label: t.transactions.filterPurchases },
    { id: 'payments', label: t.transactions.filterPayments },
  ];

  return (
    <AppShell
      title={t.transactions.title}
      leadingAction={backButton}
      hideBottomNav
    >
      <div className="flex flex-col gap-3 hide-on-receipt-print">
        {errorMsg && (
          <p
            role="alert"
            className="border border-light-outline-variant rounded-md bg-danger-container px-3 py-2 font-label text-[12px] font-semibold text-danger"
          >
            {errorMsg}
          </p>
        )}

        {/* Type Filter Tabs */}
        <div
          role="tablist"
          aria-label={t.transactions.title}
          className="grid grid-cols-4 border border-light-outline-variant rounded-md overflow-hidden bg-light-surface"
        >
          {filters.map((f, idx) => (
            <button
              key={f.id}
              role="tab"
              aria-selected={filter === f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`min-h-[44px] px-1 font-label text-[12px] sm:text-[13px] font-semibold truncate ${
                idx > 0 ? 'border-s border-light-outline-variant' : ''
              } ${
                filter === f.id
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Grouped Daily List (virtualized automatically when >200 rows) */}
        {groupedByDay.length === 0 ? (
          <div className="border border-light-outline-variant rounded-md bg-light-surface px-3 py-6 text-center text-[14px] text-light-on-surface-variant">
            {t.transactions.empty}
          </div>
        ) : filtered.length <= 200 ? (
          <div className="flex flex-col gap-3">
            {groupedByDay.map((group) => (
              <section key={group.dayKey} className="flex flex-col gap-1">
                <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant tabular-nums">
                  {formatDayLabel(
                    group.dayKey,
                    t.transactions.today,
                    t.transactions.yesterday
                  )}
                </h2>
                <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
                  {group.items.map((tx) => (
                    <TransactionRowCard
                      key={tx.id}
                      tx={tx}
                      partyName={tx.partyId ? partyLookup[tx.partyId] : undefined}
                      expanded={expandedId === tx.id}
                      confirmingCancel={confirmCancelId === tx.id}
                      cancelling={cancelling}
                      canCancel={isOwner}
                      canViewCost={isOwner}
                      currency={t.currency}
                      lang={lang}
                      labels={rowLabels}
                      onToggleExpand={handleToggleExpand}
                      onRequestCancel={setConfirmCancelId}
                      onAbortCancel={handleAbortCancel}
                      onConfirmCancel={handleConfirmCancel}
                      onPrintReceipt={handlePrintReceipt}
                      formatNum={formatNum}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="border border-light-outline-variant rounded-md overflow-hidden bg-light-surface">
            <VirtualList
              items={filtered}
              rowHeight={56}
              maxHeight={560}
              threshold={200}
              className="divide-y divide-light-outline-variant"
              getKey={(tx) => tx.id}
              renderItem={(tx) => (
                <TransactionRowCard
                  tx={tx}
                  partyName={tx.partyId ? partyLookup[tx.partyId] : undefined}
                  expanded={expandedId === tx.id}
                  confirmingCancel={confirmCancelId === tx.id}
                  cancelling={cancelling}
                  canCancel={isOwner}
                  canViewCost={isOwner}
                  currency={t.currency}
                  lang={lang}
                  labels={rowLabels}
                  onToggleExpand={handleToggleExpand}
                  onRequestCancel={setConfirmCancelId}
                  onAbortCancel={handleAbortCancel}
                  onConfirmCancel={handleConfirmCancel}
                  onPrintReceipt={handlePrintReceipt}
                  formatNum={formatNum}
                />
              )}
            />
          </div>
        )}
      </div>

      <PrintReceipt data={receiptData} />
    </AppShell>
  );
};

export default TransactionsPage;
