import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from '../components/AppShell';
import {
  ChevronNextIcon,
  ChevronPrevIcon,
  MessageIcon,
  PdfIcon,
  PlusIcon,
} from '../components/Icons';
import { UpgradeInlineBanner } from '../components/UpgradeInlineBanner';
import { useShop } from '../context/ShopContext';
import { useT } from '../i18n';
import {
  getCairoDayKey,
  getCairoMonthKey,
  shiftCairoDayKey,
  shiftCairoMonthKey,
} from '../lib/dateCairo';
import { addExpenseDoc, deleteExpenseDoc } from '../lib/ledgerApi';
import { parseMoneyInput, sanitizeNumericInput } from '../lib/numbers';
import {
  buildWhatsAppSummaryUrl,
  canNativeShare,
  printOrShareReport,
  shareTextSummary,
} from '../lib/printHelpers';
import {
  ChartBarStat,
  fetchReportData,
  getCachedReport,
  ReportPeriod,
  ReportSummaryData,
} from '../lib/reportsApi';

function getTodayKey(): string {
  return getCairoDayKey(new Date());
}

function getCurrentMonthKey(): string {
  return getCairoMonthKey(new Date());
}

function formatExpenseDate(ts?: { seconds: number } | null): string {
  if (!ts) return '';
  return getCairoDayKey(new Date(ts.seconds * 1000));
}

const InlineSvgBarChart: React.FC<{
  bars: ChartBarStat[];
  formatNum: (n: number) => string;
}> = ({ bars, formatNum }) => {
  const count = Math.max(1, bars.length);
  const svgW = 320;
  const svgH = 132;
  const padX = 8;
  const topPad = 18;
  const baselineY = 106;
  const maxBarH = baselineY - topPad;
  const slotW = (svgW - padX * 2) / count;
  const barW = Math.min(28, Math.max(14, slotW * 0.56));
  const maxVal = Math.max(1, ...bars.map((b) => b.value));

  return (
    <svg
      viewBox={`0 0 ${svgW} ${svgH}`}
      className="w-full h-36 select-none"
      role="img"
      aria-label="Sales chart"
    >
      <line
        x1={padX}
        y1={baselineY}
        x2={svgW - padX}
        y2={baselineY}
        stroke="var(--surface-outline-variant)"
        strokeWidth="1"
      />
      {bars.map((bar, idx) => {
        const cx = padX + slotW * idx + slotW / 2;
        const barH = bar.value > 0 ? Math.max(4, Math.round((bar.value / maxVal) * maxBarH)) : 2;
        const y = baselineY - barH;
        const fill =
          bar.value <= 0
            ? 'var(--surface-container-high)'
            : bar.isPeak
            ? 'var(--surface-primary)'
            : 'var(--surface-on-variant)';

        return (
          <g key={bar.key}>
            {bar.value > 0 && (
              <text
                x={cx}
                y={Math.max(11, y - 4)}
                textAnchor="middle"
                fill={bar.isPeak ? 'var(--surface-primary)' : 'var(--surface-on-variant)'}
                fontSize="9"
                fontWeight={bar.isPeak ? '700' : '500'}
                className="tabular-nums"
              >
                {formatNum(bar.value)}
              </text>
            )}
            <rect
              x={cx - barW / 2}
              y={y}
              width={barW}
              height={barH}
              rx="2"
              fill={fill}
              opacity={bar.value > 0 && !bar.isPeak ? 0.55 : 1}
            />
            <text
              x={cx}
              y={svgH - 8}
              textAnchor="middle"
              fill={bar.isPeak ? 'var(--surface-primary)' : 'var(--surface-on-variant)'}
              fontSize="10"
              fontWeight={bar.isPeak ? '700' : '500'}
            >
              {bar.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

const ReportsPage: React.FC = () => {
  const { t, lang, formatNum } = useT();
  const {
    shop,
    isOwner,
    planLimits,
    branches,
    activeBranchId,
  } = useShop();

  const [period, setPeriod] = useState<ReportPeriod>('daily');
  const [monthlyAttempted, setMonthlyAttempted] = useState(false);
  const [branchScope, setBranchScope] = useState<'current' | 'combined'>('combined');
  const [dayKey, setDayKey] = useState<string>(getTodayKey);
  const [monthKey, setMonthKey] = useState<string>(getCurrentMonthKey);

  const effectivePeriod: ReportPeriod =
    period === 'monthly' && !planLimits.monthlyReports ? 'daily' : period;
  const anchorKey = effectivePeriod === 'daily' ? dayKey : monthKey;

  const hasMultiBranch = branches.length > 1;
  const branchFilter =
    hasMultiBranch && branchScope === 'current' ? activeBranchId : 'all';
  const defaultBranchId = shop?.defaultBranchId || branches[0]?.id || 'main';

  const [report, setReport] = useState<ReportSummaryData | null>(() =>
    shop ? getCachedReport(shop.id, 'daily', dayKey, branchFilter, lang) : null
  );
  const [loading, setLoading] = useState(false);
  const [reportError, setReportError] = useState('');
  const reportReqIdRef = useRef(0);
  const savingExpenseRef = useRef(false);
  const deletingExpenseRef = useRef(false);

  // Add expense form
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [expName, setExpName] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(getTodayKey);
  const [savingExpense, setSavingExpense] = useState(false);
  const [expError, setExpError] = useState('');

  useEffect(() => {
    if (effectivePeriod === 'daily') {
      setExpDate(dayKey);
    } else {
      const today = getTodayKey();
      setExpDate(today.startsWith(monthKey) ? today : `${monthKey}-01`);
    }
  }, [effectivePeriod, dayKey, monthKey]);

  const loadReport = useCallback(
    async (forceRefresh = false) => {
      if (!shop) return;
      const reqId = ++reportReqIdRef.current;
      setReportError('');
      if (!forceRefresh) {
        const cached = getCachedReport(shop.id, effectivePeriod, anchorKey, branchFilter, lang);
        if (cached) {
          setReport(cached);
          setLoading(false);
          return;
        }
      }
      setLoading(true);
      try {
        const data = await fetchReportData({
          shopId: shop.id,
          period: effectivePeriod,
          anchorKey,
          lang,
          branchFilter,
          branches,
          defaultBranchId,
          forceRefresh,
        });
        if (reportReqIdRef.current !== reqId) return;
        setReport(data);
      } catch {
        if (reportReqIdRef.current !== reqId) return;
        setReportError(t.error.errorSaveFailed);
      } finally {
        if (reportReqIdRef.current === reqId) {
          setLoading(false);
        }
      }
    },
    [
      shop,
      effectivePeriod,
      anchorKey,
      lang,
      branchFilter,
      branches,
      defaultBranchId,
      t.error.errorSaveFailed,
    ]
  );

  useEffect(() => {
    void loadReport(false);
  }, [loadReport]);

  const handleSelectPeriod = (next: ReportPeriod) => {
    if (next === 'monthly' && !planLimits.monthlyReports) {
      setMonthlyAttempted(true);
      return;
    }
    setMonthlyAttempted(false);
    setPeriod(next);
  };

  const handlePrev = () => {
    if (effectivePeriod === 'daily') {
      setDayKey((d) => shiftCairoDayKey(d, -1));
    } else {
      setMonthKey((m) => shiftCairoMonthKey(m, -1));
    }
  };

  const handleNext = () => {
    if (effectivePeriod === 'daily') {
      setDayKey((d) => shiftCairoDayKey(d, 1));
    } else {
      setMonthKey((m) => shiftCairoMonthKey(m, 1));
    }
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !planLimits.expensesEnabled || !expName.trim() || savingExpenseRef.current) return;
    const amt = parseMoneyInput(expAmount);
    if (amt <= 0) {
      setExpError(t.error.errorInvalidAmount);
      return;
    }

    setExpError('');
    savingExpenseRef.current = true;
    setSavingExpense(true);
    try {
      await addExpenseDoc(shop.id, {
        name: expName,
        amount: amt,
        dateStr: expDate,
        branchId: activeBranchId,
      });
      setExpName('');
      setExpAmount('');
      setShowAddExpense(false);
      await loadReport(true);
    } catch {
      setExpError(t.error.errorSaveFailed);
    } finally {
      savingExpenseRef.current = false;
      setSavingExpense(false);
    }
  };

  const handleDeleteExpense = async (expenseId: string) => {
    if (!shop || !isOwner || deletingExpenseRef.current) return;
    deletingExpenseRef.current = true;
    setExpError('');
    try {
      const target = report?.expenses.find((exp) => exp.id === expenseId);
      await deleteExpenseDoc(
        shop.id,
        expenseId,
        target ? { amount: target.amount, date: target.date } : undefined
      );
      await loadReport(true);
    } catch {
      setExpError(t.error.errorSaveFailed);
    } finally {
      deletingExpenseRef.current = false;
    }
  };

  const syncCached = shop
    ? getCachedReport(shop.id, effectivePeriod, anchorKey, branchFilter, lang)
    : null;
  const activeReport =
    syncCached ??
    (report &&
    report.period === effectivePeriod &&
    report.anchorKey === anchorKey &&
    report.branchFilter === branchFilter
      ? report
      : null);

  const summary: ReportSummaryData = activeReport ?? {
    period: effectivePeriod,
    anchorKey,
    branchFilter,
    sales: 0,
    purchases: 0,
    expensesTotal: 0,
    netProfit: 0,
    cashCollected: 0,
    newCreditGiven: 0,
    paymentsReceived: 0,
    expenses: [],
    topProducts: [],
    chartBars: [],
    advanced: {
      cashSales: 0,
      creditSales: 0,
      cashPurchases: 0,
      creditPurchases: 0,
      saleCount: 0,
      avgSaleValue: 0,
      profitMarginPct: 0,
      branchBreakdown: [],
    },
  };

  const shopDisplayName = shop?.name || t.appName;
  const activeBranchName =
    hasMultiBranch && branchScope === 'current'
      ? branches.find((b) => b.id === activeBranchId)?.name ?? ''
      : hasMultiBranch
      ? t.reports.combinedReport
      : '';
  const periodTitle = `${t.reports.title} (${
    effectivePeriod === 'daily' ? t.reports.daily : t.reports.monthly
  } • ${anchorKey}${activeBranchName ? ` • ${activeBranchName}` : ''})`;

  const reportShareLines = [
    `${shopDisplayName} — ${periodTitle}`,
    `${t.reports.sales}: ${formatNum(summary.sales)} ${t.currency}`,
    `${t.reports.purchases}: ${formatNum(summary.purchases)} ${t.currency}`,
    `${t.reports.expenses}: ${formatNum(summary.expensesTotal)} ${t.currency}`,
  ];
  if (isOwner) {
    reportShareLines.push(
      `${t.reports.netProfit}: ${formatNum(summary.netProfit)} ${t.currency}`
    );
  }
  reportShareLines.push(
    `${t.reports.cashCollected}: ${formatNum(summary.cashCollected)} ${t.currency}`,
    `${t.reports.newCreditGiven}: ${formatNum(summary.newCreditGiven)} ${t.currency}`,
    `${t.reports.paymentsReceived}: ${formatNum(summary.paymentsReceived)} ${t.currency}`
  );
  const reportShareText = reportShareLines.join('\n');

  return (
    <AppShell title={t.reports.title}>
      {/* Print-Only A4 Header */}
      <div className="print-only border-b border-black pb-2 mb-2">
        <div className="text-[18px] font-bold">{shopDisplayName}</div>
        <div className="text-[14px] font-semibold mt-0.5">{periodTitle}</div>
        <div className="text-[11px] tabular-nums mt-0.5">
          {t.reports.printDate} {getTodayKey()}
        </div>
      </div>

      {/* Multi-Branch Scope Toggle (Combined Report vs Current Branch) */}
      {hasMultiBranch && (
        <div
          role="tablist"
          aria-label={t.branches.sectionTitle}
          className="grid grid-cols-2 border border-light-outline-variant rounded-md overflow-hidden bg-light-surface no-print"
        >
          <button
            role="tab"
            aria-selected={branchScope === 'combined'}
            type="button"
            onClick={() => setBranchScope('combined')}
            className={`min-h-[44px] font-label text-[13px] font-semibold ${
              branchScope === 'combined'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            {t.reports.combinedReport}
          </button>
          <button
            role="tab"
            aria-selected={branchScope === 'current'}
            type="button"
            onClick={() => setBranchScope('current')}
            className={`min-h-[44px] border-s border-light-outline-variant font-label text-[13px] font-semibold ${
              branchScope === 'current'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            {t.reports.currentBranch}
          </button>
        </div>
      )}

      {/* Daily / Monthly Toggle */}
      <div
        role="tablist"
        aria-label={t.reports.title}
        className="grid grid-cols-2 border border-light-outline-variant rounded-md overflow-hidden bg-light-surface no-print"
      >
        <button
          role="tab"
          aria-selected={effectivePeriod === 'daily'}
          type="button"
          onClick={() => handleSelectPeriod('daily')}
          className={`min-h-[44px] font-label text-[14px] font-semibold ${
            effectivePeriod === 'daily'
              ? 'bg-light-primary text-light-on-primary'
              : 'bg-light-surface text-light-on-surface-variant hover:text-light-on-surface'
          }`}
        >
          {t.reports.daily}
        </button>
        <button
          role="tab"
          aria-selected={effectivePeriod === 'monthly'}
          type="button"
          onClick={() => handleSelectPeriod('monthly')}
          className={`min-h-[44px] border-s border-light-outline-variant font-label text-[14px] font-semibold ${
            effectivePeriod === 'monthly'
              ? 'bg-light-primary text-light-on-primary'
              : 'bg-light-surface text-light-on-surface-variant hover:text-light-on-surface'
          }`}
        >
          {t.reports.monthly}
        </button>
      </div>

      {monthlyAttempted && !planLimits.monthlyReports && (
        <UpgradeInlineBanner message={t.plans.monthlyReportsLocked} targetPlan="pro" />
      )}

      {/* Date / Month Selector with Previous & Next Arrows */}
      <div className="flex items-center gap-2 no-print">
        <button
          type="button"
          onClick={handlePrev}
          aria-label={t.reports.prevPeriod}
          className="w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface flex items-center justify-center shrink-0"
        >
          <ChevronPrevIcon className="w-[18px] h-[18px]" />
        </button>

        {effectivePeriod === 'daily' ? (
          <input
            type="date"
            aria-label={t.reports.daily}
            value={dayKey}
            onChange={(e) => e.target.value && setDayKey(e.target.value)}
            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-[14px] font-semibold text-center tabular-nums"
          />
        ) : (
          <input
            type="month"
            aria-label={t.reports.monthly}
            value={monthKey}
            onChange={(e) => e.target.value && setMonthKey(e.target.value)}
            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-[14px] font-semibold text-center tabular-nums"
          />
        )}

        <button
          type="button"
          onClick={handleNext}
          aria-label={t.reports.nextPeriod}
          className="w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface flex items-center justify-center shrink-0"
        >
          <ChevronNextIcon className="w-[18px] h-[18px]" />
        </button>
      </div>

      {reportError && (
        <p
          role="alert"
          className="border border-light-outline-variant rounded-md bg-danger-container px-3 py-2 font-label text-[13px] font-semibold text-danger no-print"
        >
          {reportError}
        </p>
      )}

      {loading && !activeReport && (
        <p className="font-label text-[13px] text-light-on-surface-variant text-center py-2">
          {t.reports.loading}
        </p>
      )}

      {/* Summary Table: Sales, Purchases, Expenses, Net Profit (Profit hidden for staff) */}
      <section
        aria-label={t.reports.title}
        className="border border-light-outline-variant rounded-md overflow-hidden bg-light-surface"
      >
        <table className="w-full text-start border-collapse">
          <thead>
            <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
              <th className="px-3 py-2 text-start font-label text-[12px] font-medium text-light-on-surface-variant">
                {t.reports.colItem}
              </th>
              <th className="px-3 py-2 text-end font-label text-[12px] font-medium text-light-on-surface-variant">
                {t.reports.colTotal}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant">
            <tr>
              <td className="px-3 py-2 font-body text-[14px] text-light-on-surface">
                {t.reports.sales}
              </td>
              <td className="px-3 py-2 text-end font-headline text-[15px] font-semibold text-light-on-surface tabular-nums">
                {formatNum(summary.sales)} {t.currency}
              </td>
            </tr>
            <tr>
              <td className="px-3 py-2 font-body text-[14px] text-light-on-surface">
                {t.reports.purchases}
              </td>
              <td className="px-3 py-2 text-end font-headline text-[15px] font-semibold text-light-on-surface tabular-nums">
                {formatNum(summary.purchases)} {t.currency}
              </td>
            </tr>
            <tr>
              <td className="px-3 py-2 font-body text-[14px] text-light-on-surface">
                {t.reports.expenses}
              </td>
              <td className="px-3 py-2 text-end font-headline text-[15px] font-semibold text-danger tabular-nums">
                {formatNum(summary.expensesTotal)} {t.currency}
              </td>
            </tr>
            {isOwner && (
              <tr className="bg-light-surface-container-low">
                <td className="px-3 py-2 font-title text-[15px] font-semibold text-light-on-surface">
                  {t.reports.netProfit}
                </td>
                <td
                  className={`px-3 py-2 text-end font-headline text-[18px] font-bold tabular-nums ${
                    summary.netProfit >= 0 ? 'text-light-primary' : 'text-danger'
                  }`}
                >
                  {formatNum(summary.netProfit)} {t.currency}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {/* Cash Collected / New Credit Given / Payments Received */}
      <section
        aria-label={t.reports.cashCollected}
        className="grid grid-cols-3 border border-light-outline-variant rounded-md bg-light-surface"
      >
        <div className="p-2.5 flex flex-col gap-0.5 min-w-0">
          <span className="font-label text-[11px] font-medium text-light-on-surface-variant break-words">
            {t.reports.cashCollected}
          </span>
          <span className="font-headline text-[15px] font-bold text-light-primary tabular-nums break-words">
            {formatNum(summary.cashCollected)}
          </span>
          <span className="font-label text-[11px] text-light-on-surface-variant">
            {t.currency}
          </span>
        </div>

        <div className="p-2.5 flex flex-col gap-0.5 border-s border-light-outline-variant min-w-0">
          <span className="font-label text-[11px] font-medium text-light-on-surface-variant break-words">
            {t.reports.newCreditGiven}
          </span>
          <span className="font-headline text-[15px] font-bold text-danger tabular-nums break-words">
            {formatNum(summary.newCreditGiven)}
          </span>
          <span className="font-label text-[11px] text-light-on-surface-variant">
            {t.currency}
          </span>
        </div>

        <div className="p-2.5 flex flex-col gap-0.5 border-s border-light-outline-variant min-w-0">
          <span className="font-label text-[11px] font-medium text-light-on-surface-variant break-words">
            {t.reports.paymentsReceived}
          </span>
          <span className="font-headline text-[15px] font-bold text-light-on-surface tabular-nums break-words">
            {formatNum(summary.paymentsReceived)}
          </span>
          <span className="font-label text-[11px] text-light-on-surface-variant">
            {t.currency}
          </span>
        </div>
      </section>

      {/* Inline Add Expense (Pro/Business only) + Existing Expenses List */}
      <section aria-label={t.reports.expenses} className="flex flex-col gap-2 no-print">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.reports.expensesListTitle}
          </h2>
          {planLimits.expensesEnabled && (
            <button
              type="button"
              onClick={() => {
                setExpError('');
                setShowAddExpense((v) => !v);
              }}
              className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-primary font-label text-[12px] font-semibold shrink-0"
            >
              <PlusIcon className="w-4 h-4" />
              <span>{t.reports.addExpense}</span>
            </button>
          )}
        </div>

        {!planLimits.expensesEnabled && (
          <UpgradeInlineBanner message={t.plans.expensesLocked} targetPlan="pro" />
        )}

        {expError && (
          <p
            role="alert"
            className="border border-light-outline-variant rounded-md bg-danger-container px-3 py-2 font-label text-[12px] font-semibold text-danger"
          >
            {expError}
          </p>
        )}

        {planLimits.expensesEnabled && showAddExpense && (
          <form
            onSubmit={(e) => void handleSaveExpense(e)}
            className="border border-light-outline-variant rounded-md bg-light-surface-container-low p-3 flex flex-col gap-2"
          >
            <input
              type="text"
              required
              maxLength={120}
              aria-label={t.reports.expenseNamePlaceholder}
              value={expName}
              onChange={(e) => setExpName(e.target.value)}
              placeholder={t.reports.expenseNamePlaceholder}
              className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                inputMode="decimal"
                required
                dir="ltr"
                aria-label={t.reports.expenseAmountPlaceholder}
                value={expAmount}
                onChange={(e) =>
                  setExpAmount(sanitizeNumericInput(e.target.value, true))
                }
                placeholder={t.reports.expenseAmountPlaceholder}
                className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px] tabular-nums"
              />
              <input
                type="date"
                required
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                aria-label={t.reports.expenseDateLabel}
                className="w-full min-h-[44px] px-2 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[13px] tabular-nums"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingExpense}
                className="flex-1 min-h-[44px] rounded-md bg-light-primary text-light-on-primary text-[14px] font-semibold disabled:opacity-60"
              >
                {t.reports.saveExpense}
              </button>
              <button
                type="button"
                onClick={() => {
                  setExpError('');
                  setShowAddExpense(false);
                }}
                className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-[14px]"
              >
                {t.reports.cancelBtn}
              </button>
            </div>
          </form>
        )}

        {summary.expenses.length > 0 && (
          <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
            {summary.expenses.map((exp) => (
              <div
                key={exp.id}
                className="px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-body text-[14px] text-light-on-surface break-words">
                    {exp.name}
                  </span>
                  <span className="font-label text-[11px] text-light-on-surface-variant tabular-nums">
                    {formatExpenseDate(exp.date)}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-label text-[14px] font-semibold text-danger tabular-nums">
                    {formatNum(exp.amount)} {t.currency}
                  </span>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteExpense(exp.id)}
                      className="min-h-[44px] px-2 font-label text-[12px] text-light-on-surface-variant hover:text-danger inline-flex items-center justify-center"
                    >
                      {t.reports.deleteExpense}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Inline SVG Bar Chart (7 Days / 6 Months) */}
      <section
        aria-label={
          effectivePeriod === 'daily' ? t.reports.weeklySales : t.reports.monthlySales
        }
        className="border border-light-outline-variant rounded-md bg-light-surface p-3 flex flex-col gap-2"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-title text-[15px] font-semibold text-light-on-surface">
            {effectivePeriod === 'daily' ? t.reports.weeklySales : t.reports.monthlySales}
          </h2>
          <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.currency}
          </span>
        </div>

        <InlineSvgBarChart bars={summary.chartBars} formatNum={formatNum} />
      </section>

      {/* Top 5 Selling Products */}
      <section aria-label={t.reports.topProducts} className="flex flex-col gap-1">
        <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
          {t.reports.topProducts}
        </h2>
        <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
          {summary.topProducts.length === 0 ? (
            <p className="px-3 py-4 text-center text-[13px] text-light-on-surface-variant">
              {t.reports.noTopProducts}
            </p>
          ) : (
            summary.topProducts.map((prod, idx) => (
              <div
                key={prod.productId}
                className="px-3 py-2 flex items-center justify-between gap-2 min-h-[46px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-label text-[12px] font-semibold text-light-on-surface-variant tabular-nums w-4 shrink-0">
                    {formatNum(idx + 1)}
                  </span>
                  <span className="font-body text-[14px] text-light-on-surface truncate">
                    {prod.name}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0 tabular-nums">
                  <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
                    {formatNum(prod.qty)} {t.reports.qtySoldUnit}
                  </span>
                  <span className="font-label text-[14px] font-semibold text-light-on-surface">
                    {formatNum(prod.total)} {t.currency}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Advanced Reports (Business plan only) */}
      {planLimits.advancedReports ? (
        <section aria-label={t.reports.advancedTitle} className="flex flex-col gap-2">
          <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.reports.advancedTitle}
          </h2>
          <div className="border border-light-outline-variant rounded-md overflow-hidden bg-light-surface">
            <table className="w-full text-start border-collapse">
              <tbody className="divide-y divide-light-outline-variant">
                <tr>
                  <td className="px-3 py-2 font-body text-[13px] text-light-on-surface">
                    {t.reports.cashSales}
                  </td>
                  <td className="px-3 py-2 text-end font-label text-[13px] font-semibold tabular-nums">
                    {formatNum(summary.advanced.cashSales)} {t.currency}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-body text-[13px] text-light-on-surface">
                    {t.reports.creditSales}
                  </td>
                  <td className="px-3 py-2 text-end font-label text-[13px] font-semibold tabular-nums">
                    {formatNum(summary.advanced.creditSales)} {t.currency}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-body text-[13px] text-light-on-surface">
                    {t.reports.cashPurchases}
                  </td>
                  <td className="px-3 py-2 text-end font-label text-[13px] font-semibold tabular-nums">
                    {formatNum(summary.advanced.cashPurchases)} {t.currency}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-body text-[13px] text-light-on-surface">
                    {t.reports.creditPurchases}
                  </td>
                  <td className="px-3 py-2 text-end font-label text-[13px] font-semibold tabular-nums">
                    {formatNum(summary.advanced.creditPurchases)} {t.currency}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-body text-[13px] text-light-on-surface">
                    {t.reports.saleInvoices}
                  </td>
                  <td className="px-3 py-2 text-end font-label text-[13px] font-semibold tabular-nums">
                    {formatNum(summary.advanced.saleCount)}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-body text-[13px] text-light-on-surface">
                    {t.reports.avgSale}
                  </td>
                  <td className="px-3 py-2 text-end font-label text-[13px] font-semibold tabular-nums">
                    {formatNum(summary.advanced.avgSaleValue)} {t.currency}
                  </td>
                </tr>
                {isOwner && (
                  <tr>
                    <td className="px-3 py-2 font-body text-[13px] text-light-on-surface">
                      {t.reports.profitMargin}
                    </td>
                    <td className="px-3 py-2 text-end font-label text-[13px] font-semibold text-light-primary tabular-nums">
                      {formatNum(summary.advanced.profitMarginPct)}%
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {hasMultiBranch &&
            branchScope === 'combined' &&
            summary.advanced.branchBreakdown.length > 0 && (
              <div className="border border-light-outline-variant rounded-md overflow-hidden bg-light-surface">
                <div className="px-3 py-2 bg-light-surface-container-low border-b border-light-outline-variant font-label text-[12px] font-semibold text-light-on-surface">
                  {t.reports.branchBreakdownTitle}
                </div>
                <table className="w-full text-start border-collapse">
                  <thead>
                    <tr className="border-b border-light-outline-variant bg-light-surface-container-low">
                      <th className="px-3 py-1.5 text-start font-label text-[11px] font-medium text-light-on-surface-variant">
                        {t.reports.colBranch}
                      </th>
                      <th className="px-2 py-1.5 text-end font-label text-[11px] font-medium text-light-on-surface-variant">
                        {t.reports.sales}
                      </th>
                      <th className="px-2 py-1.5 text-end font-label text-[11px] font-medium text-light-on-surface-variant">
                        {t.reports.purchases}
                      </th>
                      {isOwner && (
                        <th className="px-3 py-1.5 text-end font-label text-[11px] font-medium text-light-on-surface-variant">
                          {t.reports.netProfit}
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant">
                    {summary.advanced.branchBreakdown.map((b) => (
                      <tr key={b.branchId}>
                        <td className="px-3 py-2 font-body text-[13px] text-light-on-surface">
                          {b.branchName}
                        </td>
                        <td className="px-2 py-2 text-end font-label text-[13px] tabular-nums">
                          {formatNum(b.sales)}
                        </td>
                        <td className="px-2 py-2 text-end font-label text-[13px] tabular-nums">
                          {formatNum(b.purchases)}
                        </td>
                        {isOwner && (
                          <td
                            className={`px-3 py-2 text-end font-label text-[13px] font-semibold tabular-nums ${
                              b.netProfit >= 0 ? 'text-light-primary' : 'text-danger'
                            }`}
                          >
                            {formatNum(b.netProfit)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </section>
      ) : (
        isOwner && (
          <UpgradeInlineBanner
            message={t.plans.advancedReportsLocked}
            targetPlan="business"
          />
        )
      )}

      {/* Share PDF / Native Share / WhatsApp Actions */}
      <div className="flex flex-col gap-2 no-print">
        <button
          type="button"
          onClick={() =>
            void printOrShareReport({
              lang,
              shopName: shopDisplayName,
              periodTitle,
              printDateLabel: t.reports.printDate,
              printDate: getTodayKey(),
              textSummary: reportShareText,
              rows: [
                { label: t.reports.sales, value: `${formatNum(summary.sales)} ${t.currency}` },
                {
                  label: t.reports.purchases,
                  value: `${formatNum(summary.purchases)} ${t.currency}`,
                },
                {
                  label: t.reports.expenses,
                  value: `${formatNum(summary.expensesTotal)} ${t.currency}`,
                },
                ...(isOwner
                  ? [
                      {
                        label: t.reports.netProfit,
                        value: `${formatNum(summary.netProfit)} ${t.currency}`,
                      },
                    ]
                  : []),
              ],
              extraLines: [
                {
                  label: t.reports.cashCollected,
                  value: `${formatNum(summary.cashCollected)} ${t.currency}`,
                },
                {
                  label: t.reports.newCreditGiven,
                  value: `${formatNum(summary.newCreditGiven)} ${t.currency}`,
                },
                {
                  label: t.reports.paymentsReceived,
                  value: `${formatNum(summary.paymentsReceived)} ${t.currency}`,
                },
              ],
              topProductsTitle: t.reports.topProducts,
              topProducts: summary.topProducts.map((p) => ({
                name: p.name,
                qtyText: `${formatNum(p.qty)} ${t.reports.qtySoldUnit}`,
                totalText: `${formatNum(p.total)} ${t.currency}`,
              })),
            })
          }
          className="w-full min-h-[48px] px-4 rounded-md bg-light-primary text-light-on-primary font-label inline-flex items-center justify-center gap-2"
        >
          <PdfIcon className="w-[20px] h-[20px]" />
          <span className="font-title text-[15px] font-semibold">
            {t.reports.sharePdf}
          </span>
        </button>

        <div className="flex items-center gap-2">
          {canNativeShare() && (
            <button
              type="button"
              onClick={() => void shareTextSummary(periodTitle, reportShareText)}
              className="flex-1 min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-light-on-surface font-label text-[13px] font-semibold"
            >
              {t.reports.shareSummary}
            </button>
          )}
          <a
            href={buildWhatsAppSummaryUrl(reportShareText)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-light-primary font-label text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <MessageIcon className="w-4 h-4" />
            <span>{t.reports.shareWhatsApp}</span>
          </a>
        </div>
      </div>
    </AppShell>
  );
};

export default ReportsPage;
