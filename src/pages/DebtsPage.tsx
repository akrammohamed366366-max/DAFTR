import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { BackIcon, MessageIcon, PdfIcon, PlusIcon } from '../components/Icons';
import { UpgradeInlineBanner } from '../components/UpgradeInlineBanner';
import { VirtualList } from '../components/VirtualList';
import { useShop } from '../context/ShopContext';
import { useT } from '../i18n';
import { getCairoDayKey } from '../lib/dateCairo';
import {
  addPartyDoc,
  commitPaymentTransaction,
  fetchPartyLedger,
} from '../lib/ledgerApi';
import { fromPiasters, toPiasters } from '../lib/money';
import {
  generateIdempotentId,
  normalizePhoneInput,
  parseMoneyInput,
  sanitizeNumericInput,
} from '../lib/numbers';
import {
  buildWhatsAppSummaryUrl,
  canNativeShare,
  printOrShareLedger,
  shareTextSummary,
} from '../lib/printHelpers';
import { LedgerTransaction, Party } from '../types';

function formatShortDate(ts?: { seconds: number } | null): string {
  if (!ts) return '';
  return getCairoDayKey(ts);
}

function sanitizeMessagePart(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim()
    .slice(0, 120);
}

function buildWhatsAppUrl(params: {
  phone?: string;
  customerName: string;
  shopName: string;
  amountText: string;
  template: string;
}): string {
  const message = params.template
    .replace('{name}', sanitizeMessagePart(params.customerName))
    .replace('{shopName}', sanitizeMessagePart(params.shopName))
    .replace('{amount}', sanitizeMessagePart(params.amountText))
    .slice(0, 1000);
  const encoded = encodeURIComponent(message);

  const digits = (params.phone ?? '').replace(/\D/g, '');
  if (!digits) {
    return `https://wa.me/?text=${encoded}`;
  }
  let intlDigits = digits;
  if (intlDigits.startsWith('00')) {
    intlDigits = intlDigits.slice(2);
  } else if (intlDigits.startsWith('01') && intlDigits.length === 11) {
    intlDigits = `2${intlDigits}`;
  }
  if (!/^[1-9]\d{6,14}$/.test(intlDigits)) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${intlDigits}?text=${encoded}`;
}

const PartyRow = memo<{
  party: Party;
  lastDateLabel: string;
  currency: string;
  onSelect: (id: string) => void;
  formatNum: (n: number) => string;
}>(({ party, lastDateLabel, currency, onSelect, formatNum }) => (
  <button
    type="button"
    onClick={() => onSelect(party.id)}
    className="w-full text-start px-3 py-2.5 flex items-center justify-between gap-2 min-h-[56px] hover:bg-light-surface-container-low"
  >
    <div className="flex flex-col min-w-0">
      <span className="font-title text-[15px] font-semibold text-light-on-surface truncate">
        {party.name}
      </span>
      <span className="font-label text-[12px] font-medium text-light-on-surface-variant tabular-nums">
        {lastDateLabel}
      </span>
    </div>
    <span
      className={`font-headline text-[15px] font-semibold tabular-nums shrink-0 ${
        party.balance > 0 ? 'text-danger' : 'text-light-primary'
      }`}
    >
      {formatNum(party.balance)} {currency}
    </span>
  </button>
));

const DebtsPage: React.FC = () => {
  const { t, lang, formatNum } = useT();
  const {
    shop,
    planLimits,
    monthlyTxCount,
    activeBranchId,
    customers,
    suppliers,
    transactions,
  } = useShop();

  const [tab, setTab] = useState<'customer' | 'supplier'>('customer');
  const [selectedId, setSelectedId] = useState<string>('');

  // Add customer / supplier inline form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [addingParty, setAddingParty] = useState(false);

  // Person ledger state
  const [ledgerTxs, setLedgerTxs] = useState<LedgerTransaction[]>([]);
  const [loadingLedger, setLoadingLedger] = useState(false);

  // Payment form state
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [confirmExceed, setConfirmExceed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const savingRef = useRef(false);
  const addingPartyRef = useRef(false);
  const ledgerReqIdRef = useRef(0);
  const paymentTxIdRef = useRef<string>(generateIdempotentId());

  const txLimitReached =
    planLimits.maxMonthlyTransactions !== null &&
    monthlyTxCount >= planLimits.maxMonthlyTransactions;

  const customersTotal = useMemo(() => {
    const piasters = customers.reduce((sum, c) => sum + toPiasters(c.balance), 0);
    return fromPiasters(piasters);
  }, [customers]);

  const suppliersTotal = useMemo(() => {
    const piasters = suppliers.reduce((sum, s) => sum + toPiasters(s.balance), 0);
    return fromPiasters(piasters);
  }, [suppliers]);

  const recentTxDateByParty = useMemo(() => {
    const map: Record<string, { seconds: number }> = {};
    for (const tx of transactions) {
      if (tx.cancelled || !tx.partyId || !tx.createdAt) continue;
      const existing = map[tx.partyId];
      if (!existing || tx.createdAt.seconds > existing.seconds) {
        map[tx.partyId] = tx.createdAt;
      }
    }
    return map;
  }, [transactions]);

  const sortedList = useMemo(() => {
    const raw = tab === 'customer' ? customers : suppliers;
    return [...raw].sort(
      (a, b) =>
        toPiasters(b.balance) - toPiasters(a.balance) ||
        a.name.localeCompare(b.name)
    );
  }, [tab, customers, suppliers]);

  const activeParty = useMemo(
    () => (selectedId ? sortedList.find((p) => p.id === selectedId) ?? null : null),
    [sortedList, selectedId]
  );

  const loadLedger = useCallback(async () => {
    if (!shop || !selectedId) return;
    const reqId = ++ledgerReqIdRef.current;
    setLoadingLedger(true);
    try {
      const rows = await fetchPartyLedger(shop.id, selectedId);
      if (reqId === ledgerReqIdRef.current) {
        setLedgerTxs(rows);
      }
    } catch {
      if (reqId === ledgerReqIdRef.current) {
        setErrorMsg(t.error.errorSaveFailed);
      }
    } finally {
      if (reqId === ledgerReqIdRef.current) {
        setLoadingLedger(false);
      }
    }
  }, [shop, selectedId, t.error.errorSaveFailed]);

  const latestTxId = transactions[0]?.id ?? '';

  useEffect(() => {
    if (!selectedId) {
      ledgerReqIdRef.current += 1;
      setLedgerTxs([]);
      return;
    }
    void loadLedger();
  }, [selectedId, loadLedger, latestTxId]);

  const ledgerWithRunningBalance = useMemo(() => {
    if (!activeParty) return [];
    const byId = new Map<string, LedgerTransaction>();
    for (const tx of ledgerTxs) {
      byId.set(tx.id, tx);
    }
    for (const tx of transactions) {
      if (tx.partyId === activeParty.id && !byId.has(tx.id)) {
        byId.set(tx.id, tx);
      }
    }

    const sortedDesc = Array.from(byId.values())
      .filter((tx) => !tx.cancelled)
      .sort((a, b) => {
        const secA = a.createdAt?.seconds ?? Number.MAX_SAFE_INTEGER;
        const secB = b.createdAt?.seconds ?? Number.MAX_SAFE_INTEGER;
        if (secB !== secA) return secB - secA;
        const nsA = (a.createdAt as { nanoseconds?: number } | null | undefined)?.nanoseconds ?? 0;
        const nsB = (b.createdAt as { nanoseconds?: number } | null | undefined)?.nanoseconds ?? 0;
        return nsB - nsA;
      });

    let runningPiasters = toPiasters(activeParty.balance);
    return sortedDesc.map((tx) => {
      const afterPiasters = runningPiasters;
      const totalPiasters = toPiasters(tx.total);
      let deltaPiasters = 0;
      if (tx.type === 'sale' && tx.paymentMethod === 'credit') {
        deltaPiasters = totalPiasters;
      } else if (tx.type === 'purchase' && tx.paymentMethod === 'credit') {
        deltaPiasters = totalPiasters;
      } else if (tx.type === 'payment_in' || tx.type === 'payment_out') {
        deltaPiasters = -totalPiasters;
      }
      runningPiasters -= deltaPiasters;
      return {
        tx,
        runningBalance: fromPiasters(afterPiasters),
        deltaPiasters,
      };
    });
  }, [activeParty, ledgerTxs, transactions]);

  const handleAddParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !newName.trim() || addingPartyRef.current) return;
    addingPartyRef.current = true;
    setAddingParty(true);
    setErrorMsg('');
    try {
      await addPartyDoc(shop.id, tab, {
        name: newName,
        phone: normalizePhoneInput(newPhone),
      });
      setNewName('');
      setNewPhone('');
      setShowAddForm(false);
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      addingPartyRef.current = false;
      setAddingParty(false);
    }
  };

  const executePayment = async (amt: number) => {
    if (!shop || !activeParty || amt <= 0 || txLimitReached || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setErrorMsg('');
    const txId = paymentTxIdRef.current;
    try {
      await commitPaymentTransaction({
        shopId: shop.id,
        partyKind: tab,
        partyId: activeParty.id,
        amount: amt,
        note: paymentNote,
        branchId: activeBranchId,
        txId,
      });
      paymentTxIdRef.current = generateIdempotentId();
      setPaymentAmount('');
      setPaymentNote('');
      setConfirmExceed(false);
      await loadLedger();
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeParty || txLimitReached) return;
    const amt = parseMoneyInput(paymentAmount);
    if (amt <= 0) {
      setErrorMsg(t.error.errorInvalidAmount);
      return;
    }
    setErrorMsg('');

    if (toPiasters(amt) > toPiasters(activeParty.balance) && !confirmExceed) {
      setConfirmExceed(true);
      return;
    }
    await executePayment(amt);
  };

  const handleBackToList = () => {
    setSelectedId('');
    setPaymentAmount('');
    setPaymentNote('');
    setConfirmExceed(false);
    setErrorMsg('');
    paymentTxIdRef.current = generateIdempotentId();
  };

  const whatsappUrl =
    activeParty && tab === 'customer'
      ? buildWhatsAppUrl({
          phone: activeParty.phone,
          customerName: activeParty.name,
          shopName: shop?.name ?? t.appName,
          amountText: formatNum(activeParty.balance),
          template: t.debts.reminderTemplate,
        })
      : '';

  const shopDisplayName = shop?.name || t.appName;
  const ledgerTitle =
    tab === 'customer' ? t.debts.customerLedgerTitle : t.debts.supplierLedgerTitle;
  const ledgerSummaryText = activeParty
    ? [
        `${shopDisplayName} — ${ledgerTitle}`,
        `${activeParty.name}${activeParty.phone ? ` (${activeParty.phone})` : ''}`,
        `${t.debts.currentBalance} ${formatNum(activeParty.balance)} ${t.currency}`,
      ].join('\n')
    : '';

  return (
    <AppShell title={t.debts.title}>
      {errorMsg && (
        <p
          role="alert"
          className="border border-light-outline-variant rounded-md bg-danger-container px-3 py-2 font-label text-[12px] font-semibold text-danger no-print"
        >
          {errorMsg}
        </p>
      )}
      {!activeParty ? (
        <>
          {/* Two Tabs: Customers / Suppliers with totals */}
          <div
            role="tablist"
            aria-label={t.debts.title}
            className="grid grid-cols-2 border border-light-outline-variant rounded-md overflow-hidden bg-light-surface"
          >
            <button
              role="tab"
              aria-selected={tab === 'customer'}
              type="button"
              onClick={() => {
                setTab('customer');
                setSelectedId('');
                setShowAddForm(false);
              }}
              className={`min-h-[44px] px-2 py-1 font-label text-[12px] sm:text-[13px] leading-tight font-semibold tabular-nums break-words ${
                tab === 'customer'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              {t.debts.customers} ({formatNum(customersTotal)} {t.currency})
            </button>
            <button
              role="tab"
              aria-selected={tab === 'supplier'}
              type="button"
              onClick={() => {
                setTab('supplier');
                setSelectedId('');
                setShowAddForm(false);
              }}
              className={`min-h-[44px] px-2 py-1 border-s border-light-outline-variant font-label text-[12px] sm:text-[13px] leading-tight font-semibold tabular-nums break-words ${
                tab === 'supplier'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              {t.debts.suppliers} ({formatNum(suppliersTotal)} {t.currency})
            </button>
          </div>

          {/* Add Customer / Supplier Toggle + Inline Form */}
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
              {formatNum(sortedList.length)}{' '}
              {tab === 'customer' ? t.debts.customers : t.debts.suppliers}
            </span>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-primary font-label text-[13px] font-semibold"
            >
              <PlusIcon className="w-4 h-4" />
              <span>{tab === 'customer' ? t.debts.addCustomer : t.debts.addSupplier}</span>
            </button>
          </div>

          {showAddForm && (
            <form
              onSubmit={(e) => void handleAddParty(e)}
              className="border border-light-outline-variant rounded-md bg-light-surface-container-low p-3 flex flex-col gap-2"
            >
              <input
                type="text"
                required
                maxLength={100}
                aria-label={t.debts.namePlaceholder}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t.debts.namePlaceholder}
                className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px]"
              />
              <input
                type="tel"
                maxLength={32}
                aria-label={t.debts.phonePlaceholder}
                value={newPhone}
                onChange={(e) => setNewPhone(normalizePhoneInput(e.target.value))}
                placeholder={t.debts.phonePlaceholder}
                className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px] tabular-nums"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={addingParty}
                  className="flex-1 min-h-[44px] rounded-md bg-light-primary text-light-on-primary text-[14px] font-semibold disabled:opacity-50"
                >
                  {t.debts.addBtn}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-[14px]"
                >
                  {t.debts.cancelBtn}
                </button>
              </div>
            </form>
          )}

          {/* Sorted Party List (highest balance first) */}
          <div className="border border-light-outline-variant rounded-md overflow-hidden bg-light-surface">
            {sortedList.length === 0 ? (
              <p className="px-3 py-6 text-center text-[14px] text-light-on-surface-variant">
                {tab === 'customer' ? t.debts.emptyCustomers : t.debts.emptySuppliers}
              </p>
            ) : (
              <VirtualList
                items={sortedList}
                rowHeight={56}
                maxHeight={520}
                threshold={200}
                className="divide-y divide-light-outline-variant"
                getKey={(party) => party.id}
                renderItem={(party) => {
                  const ts = party.lastTransactionAt ?? recentTxDateByParty[party.id];
                  const dateStr = formatShortDate(ts);
                  const lastDateLabel = dateStr
                    ? `${t.debts.lastTxLabel} ${dateStr}`
                    : t.debts.noTxYet;
                  return (
                    <PartyRow
                      party={party}
                      lastDateLabel={lastDateLabel}
                      currency={t.currency}
                      onSelect={setSelectedId}
                      formatNum={formatNum}
                    />
                  );
                }}
              />
            )}
          </div>
        </>
      ) : (
        /* Selected Person Ledger View */
        <section aria-label={t.debts.ledgerTitle} className="flex flex-col gap-3">
          {/* Print-Only A4 Ledger Header */}
          <div className="print-only border-b border-black pb-2 mb-1">
            <div className="text-[18px] font-bold">{shopDisplayName}</div>
            <div className="text-[14px] font-semibold mt-0.5">
              {ledgerTitle}: {activeParty.name}
              {activeParty.phone ? ` • ${activeParty.phone}` : ''}
            </div>
            <div className="text-[13px] font-bold tabular-nums mt-0.5">
              {t.debts.currentBalance} {formatNum(activeParty.balance)} {t.currency}
            </div>
            <div className="text-[11px] tabular-nums mt-0.5">
              {t.debts.printDate}{' '}
              {formatShortDate({ seconds: Math.floor(Date.now() / 1000) })}
            </div>
          </div>

          {/* Top Bar: Back + Name + Balance */}
          <div className="border border-light-outline-variant rounded-md bg-light-surface-container-low p-3 flex flex-col gap-2 no-print">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={handleBackToList}
                  aria-label={t.debts.backToList}
                  className="w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface text-light-on-surface flex items-center justify-center shrink-0"
                >
                  <BackIcon className="w-[18px] h-[18px]" />
                </button>
                <div className="flex flex-col min-w-0">
                  <h2 className="font-headline text-[16px] font-bold text-light-on-surface truncate">
                    {activeParty.name}
                  </h2>
                  {activeParty.phone && (
                    <span className="font-label text-[12px] text-light-on-surface-variant tabular-nums">
                      {activeParty.phone}
                    </span>
                  )}
                </div>
              </div>

              <span
                className={`font-headline text-[18px] font-bold tabular-nums shrink-0 ${
                  activeParty.balance > 0 ? 'text-danger' : 'text-light-primary'
                }`}
              >
                {formatNum(activeParty.balance)} {t.currency}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  void printOrShareLedger({
                    lang,
                    shopName: shopDisplayName,
                    ledgerTitle,
                    partyName: activeParty.name,
                    partyPhone: activeParty.phone,
                    balanceLabel: t.debts.currentBalance,
                    balanceText: `${formatNum(activeParty.balance)} ${t.currency}`,
                    printDateLabel: t.debts.printDate,
                    printDate: formatShortDate({ seconds: Math.floor(Date.now() / 1000) }),
                    textSummary: ledgerSummaryText,
                    entries: ledgerWithRunningBalance.map(({ tx, runningBalance }) => {
                      const isPayment =
                        tx.type === 'payment_in' || tx.type === 'payment_out';
                      const typeLabel =
                        tx.type === 'sale'
                          ? t.home.saleCredit
                          : tx.type === 'purchase'
                          ? t.home.purchaseLabel
                          : tx.type === 'payment_in'
                          ? t.home.paymentIn
                          : t.home.paymentOut;
                      return {
                        typeLabel: tx.note ? `${typeLabel} • ${tx.note}` : typeLabel,
                        dateStr: formatShortDate(tx.createdAt) || '—',
                        amountText: `${isPayment ? '-' : '+'}${formatNum(tx.total)} ${
                          t.currency
                        }`,
                        runningBalanceText: `${t.debts.runningBalance} ${formatNum(
                          runningBalance
                        )} ${t.currency}`,
                      };
                    }),
                  })
                }
                className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <PdfIcon className="w-4 h-4" />
                <span>{t.debts.sharePdf}</span>
              </button>

              {tab === 'customer' ? (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-light-primary font-label text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <MessageIcon className="w-4 h-4" />
                  <span>{t.debts.sendReminder}</span>
                </a>
              ) : (
                <a
                  href={buildWhatsAppSummaryUrl(ledgerSummaryText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-light-primary font-label text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <MessageIcon className="w-4 h-4" />
                  <span>{t.debts.shareWhatsApp}</span>
                </a>
              )}
            </div>

            {canNativeShare() && (
              <button
                type="button"
                onClick={() => void shareTextSummary(ledgerTitle, ledgerSummaryText)}
                className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-light-on-surface font-label text-[12px] font-semibold"
              >
                {t.debts.shareSummary}
              </button>
            )}
          </div>

          {/* Monthly Transaction Limit Warning */}
          {txLimitReached && (
            <UpgradeInlineBanner message={t.plans.txLimitReached} targetPlan="pro" />
          )}

          {/* Plain Record Payment Form */}
          <form
            onSubmit={(e) => void handlePaymentSubmit(e)}
            className="border border-light-outline-variant rounded-md bg-light-surface p-3 flex flex-col gap-2 no-print"
          >
            <span className="font-label text-[12px] font-semibold text-light-on-surface">
              {t.debts.recordPayment}
            </span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="decimal"
                required
                disabled={txLimitReached}
                aria-label={t.debts.amountPlaceholder}
                value={paymentAmount}
                onChange={(e) => {
                  setPaymentAmount(sanitizeNumericInput(e.target.value, true));
                  setConfirmExceed(false);
                }}
                placeholder={t.debts.amountPlaceholder}
                className="flex-1 min-w-0 min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface font-body text-[14px] tabular-nums disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={
                  saving || txLimitReached || !paymentAmount || parseMoneyInput(paymentAmount) <= 0
                }
                className="min-h-[44px] px-4 rounded-md bg-light-primary text-light-on-primary font-label text-[14px] font-semibold shrink-0 disabled:opacity-50"
              >
                {t.debts.recordPayment}
              </button>
            </div>

            <input
              type="text"
              maxLength={200}
              disabled={txLimitReached}
              aria-label={t.debts.notePlaceholder}
              value={paymentNote}
              onChange={(e) => setPaymentNote(e.target.value)}
              placeholder={t.debts.notePlaceholder}
              className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface font-body text-[13px] disabled:opacity-50"
            />

            {confirmExceed && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-danger-container border border-light-outline-variant rounded-md px-3 py-2">
                <span className="font-label text-[12px] font-medium text-danger tabular-nums">
                  {t.debts.exceedsBalanceConfirm.replace(
                    '{balance}',
                    `${formatNum(activeParty.balance)} ${t.currency}`
                  )}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void executePayment(parseMoneyInput(paymentAmount))}
                    className="min-h-[44px] px-3 rounded-md bg-danger text-on-danger text-[12px] font-semibold disabled:opacity-50"
                  >
                    {t.debts.confirmExceedBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmExceed(false)}
                    className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-[12px]"
                  >
                    {t.debts.cancelBtn}
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Ledger Entries Table with Running Balance */}
          <div className="flex flex-col gap-1">
            <h3 className="font-label text-[12px] font-medium text-light-on-surface-variant no-print">
              {t.debts.ledgerTitle}
            </h3>

            <div className="border border-light-outline-variant rounded-md overflow-hidden bg-light-surface">
              {loadingLedger && ledgerWithRunningBalance.length === 0 ? (
                <p className="px-3 py-5 text-center text-[13px] text-light-on-surface-variant">
                  {t.debts.loadingLedger}
                </p>
              ) : ledgerWithRunningBalance.length === 0 ? (
                <p className="px-3 py-5 text-center text-[13px] text-light-on-surface-variant">
                  {t.debts.emptyHistory}
                </p>
              ) : (
                <table className="w-full text-start border-collapse">
                  <tbody className="divide-y divide-light-outline-variant">
                    {ledgerWithRunningBalance.map(({ tx, runningBalance }) => {
                      const isPayment = tx.type === 'payment_in' || tx.type === 'payment_out';
                      const typeLabel =
                        tx.type === 'sale'
                          ? t.home.saleCredit
                          : tx.type === 'purchase'
                          ? t.home.purchaseLabel
                          : tx.type === 'payment_in'
                          ? t.home.paymentIn
                          : t.home.paymentOut;

                      return (
                        <tr key={tx.id}>
                          <td className="px-3 py-2 align-top">
                            <div className="font-body text-[14px] text-light-on-surface">
                              {typeLabel}
                              {tx.note ? ` • ${tx.note}` : ''}
                            </div>
                            <div className="font-label text-[12px] font-medium text-light-on-surface-variant tabular-nums">
                              {formatShortDate(tx.createdAt) || '—'}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-end align-top whitespace-nowrap">
                            <div
                              className={`font-label text-[14px] font-semibold tabular-nums ${
                                isPayment ? 'text-light-primary' : 'text-danger'
                              }`}
                            >
                              {isPayment ? '-' : '+'}
                              {formatNum(tx.total)} {t.currency}
                            </div>
                            <div className="font-label text-[12px] font-medium text-light-on-surface-variant tabular-nums">
                              {t.debts.runningBalance} {formatNum(runningBalance)} {t.currency}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </section>
      )}
    </AppShell>
  );
};

export default DebtsPage;
