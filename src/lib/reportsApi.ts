import {
  collection,
  DocumentData,
  getDocs,
  getDocsFromCache,
  limit,
  orderBy,
  Query,
  query,
  QuerySnapshot,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  getCairoDayRange,
  getCairoMonthRange,
  getCairoMonthShort,
  getCairoWeekdayShort,
  shiftCairoDayKey,
  shiftCairoMonthKey,
} from './dateCairo';
import { db, handleFirestoreError, OperationType } from './firebase';
import { aggregateReportMetrics } from './ledgerMath';
import { fromPiasters, toPiasters } from './money';
import { Branch, DailySummary, Expense, LedgerTransaction } from '../types';

export type ReportPeriod = 'daily' | 'monthly';

export interface TopProductStat {
  productId: string;
  name: string;
  qty: number;
  total: number;
}

export interface ChartBarStat {
  key: string;
  label: string;
  value: number;
  isPeak: boolean;
}

export interface BranchReportStat {
  branchId: string;
  branchName: string;
  sales: number;
  purchases: number;
  expenses: number;
  netProfit: number;
}

export interface AdvancedReportStats {
  cashSales: number;
  creditSales: number;
  cashPurchases: number;
  creditPurchases: number;
  saleCount: number;
  avgSaleValue: number;
  profitMarginPct: number;
  branchBreakdown: BranchReportStat[];
}

export interface ReportSummaryData {
  period: ReportPeriod;
  anchorKey: string;
  branchFilter: string;
  sales: number;
  purchases: number;
  expensesTotal: number;
  netProfit: number;
  cashCollected: number;
  newCreditGiven: number;
  paymentsReceived: number;
  expenses: Expense[];
  topProducts: TopProductStat[];
  chartBars: ChartBarStat[];
  advanced: AdvancedReportStats;
}

const reportCache = new Map<string, ReportSummaryData>();

function makeCacheKey(
  shopId: string,
  period: ReportPeriod,
  anchorKey: string,
  branchFilter: string,
  lang: 'ar' | 'en'
): string {
  return `${shopId}:${period}:${anchorKey}:${branchFilter}:${lang}`;
}

export function getCachedReport(
  shopId: string,
  period: ReportPeriod,
  anchorKey: string,
  branchFilter = 'all',
  lang: 'ar' | 'en' = 'ar'
): ReportSummaryData | null {
  return reportCache.get(makeCacheKey(shopId, period, anchorKey, branchFilter, lang)) ?? null;
}

export function invalidateReportsCache(shopId?: string): void {
  if (!shopId) {
    reportCache.clear();
    return;
  }
  const prefix = `${shopId}:`;
  for (const key of reportCache.keys()) {
    if (key.startsWith(prefix)) {
      reportCache.delete(key);
    }
  }
}

function isMissingIndexError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  const msg = (err as { message?: string })?.message ?? '';
  return code === 'failed-precondition' || msg.includes('index');
}

async function getDocsOfflineAware(q: Query<DocumentData>): Promise<QuerySnapshot<DocumentData>> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return getDocsFromCache(q);
  }
  try {
    return await getDocs(q);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const msg = (err as { message?: string })?.message ?? '';
    if (code === 'unavailable' || msg.toLowerCase().includes('offline')) {
      return getDocsFromCache(q);
    }
    throw err;
  }
}

async function fetchDailySummariesInRange(
  shopId: string,
  startDayKey: string,
  endDayKey: string
): Promise<DailySummary[]> {
  try {
    const q = query(
      collection(db, 'shops', shopId, 'dailySummaries'),
      where('dayKey', '>=', startDayKey),
      where('dayKey', '<=', endDayKey),
      orderBy('dayKey', 'asc'),
      limit(200)
    );
    const snap = await getDocsOfflineAware(q);
    return snap.docs.map((d) => ({
      dayKey: d.id,
      ...(d.data() as Omit<DailySummary, 'dayKey'>),
    }));
  } catch {
    return [];
  }
}

async function fetchSalesInRange(
  shopId: string,
  startTs: Timestamp,
  endTs: Timestamp
): Promise<LedgerTransaction[]> {
  const txCol = collection(db, 'shops', shopId, 'transactions');
  try {
    const qIndexed = query(
      txCol,
      where('type', '==', 'sale'),
      where('createdAt', '>=', startTs),
      where('createdAt', '<', endTs),
      orderBy('createdAt', 'desc'),
      limit(300)
    );
    const snap = await getDocsOfflineAware(qIndexed);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<LedgerTransaction, 'id'>),
    }));
  } catch (err) {
    if (isMissingIndexError(err)) {
      const qFallback = query(
        txCol,
        where('createdAt', '>=', startTs),
        where('createdAt', '<', endTs),
        orderBy('createdAt', 'desc'),
        limit(300)
      );
      const snap = await getDocsOfflineAware(qFallback);
      return snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerTransaction, 'id'>) }))
        .filter((tx) => tx.type === 'sale');
    }
    throw err;
  }
}

function buildChartBarsFromSummaries(
  period: ReportPeriod,
  anchorKey: string,
  lang: 'ar' | 'en',
  summaries: DailySummary[]
): ChartBarStat[] {
  const buckets: Array<{ key: string; label: string; piasters: number }> = [];
  const bucketIndex = new Map<string, number>();

  if (period === 'daily') {
    for (let offset = 6; offset >= 0; offset -= 1) {
      const key = shiftCairoDayKey(anchorKey, -offset);
      bucketIndex.set(key, buckets.length);
      buckets.push({
        key,
        label: getCairoWeekdayShort(key, lang),
        piasters: 0,
      });
    }
    for (const s of summaries) {
      const idx = bucketIndex.get(s.dayKey);
      if (idx !== undefined) {
        buckets[idx].piasters += toPiasters(Math.max(0, s.sales ?? 0));
      }
    }
  } else {
    for (let offset = 5; offset >= 0; offset -= 1) {
      const key = shiftCairoMonthKey(anchorKey, -offset);
      bucketIndex.set(key, buckets.length);
      buckets.push({
        key,
        label: getCairoMonthShort(key, lang),
        piasters: 0,
      });
    }
    for (const s of summaries) {
      const idx = bucketIndex.get(s.dayKey.slice(0, 7));
      if (idx !== undefined) {
        buckets[idx].piasters += toPiasters(Math.max(0, s.sales ?? 0));
      }
    }
  }

  const maxPiasters = Math.max(0, ...buckets.map((b) => b.piasters));
  return buckets.map((b) => ({
    key: b.key,
    label: b.label,
    value: fromPiasters(b.piasters),
    isPeak: maxPiasters > 0 && b.piasters === maxPiasters,
  }));
}

export async function fetchReportData(params: {
  shopId: string;
  period: ReportPeriod;
  anchorKey: string;
  lang: 'ar' | 'en';
  branchFilter?: string;
  branches?: Branch[];
  defaultBranchId?: string;
  forceRefresh?: boolean;
}): Promise<ReportSummaryData> {
  const {
    shopId,
    period,
    anchorKey,
    lang,
    branchFilter = 'all',
    branches = [],
    defaultBranchId = 'main',
    forceRefresh = false,
  } = params;
  const cacheKey = makeCacheKey(shopId, period, anchorKey, branchFilter, lang);
  if (!forceRefresh) {
    const cached = reportCache.get(cacheKey);
    if (cached) return cached;
  }

  let periodStartMs: number;
  let periodEndMs: number;
  let chartStartMs: number;
  let chartStartDayKey: string;
  let periodEndDayKey: string;
  let periodStartDayKey: string;

  if (period === 'daily') {
    const range = getCairoDayRange(anchorKey);
    periodStartMs = range.startMs;
    periodEndMs = range.endMs;
    periodStartDayKey = anchorKey;
    periodEndDayKey = anchorKey;
    chartStartDayKey = shiftCairoDayKey(anchorKey, -6);
    chartStartMs = getCairoDayRange(chartStartDayKey).startMs;
  } else {
    const range = getCairoMonthRange(anchorKey);
    periodStartMs = range.startMs;
    periodEndMs = range.endMs;
    periodStartDayKey = `${anchorKey}-01`;
    periodEndDayKey = `${anchorKey}-31`;
    const startMonthKey = shiftCairoMonthKey(anchorKey, -5);
    chartStartDayKey = `${startMonthKey}-01`;
    chartStartMs = getCairoMonthRange(startMonthKey).startMs;
  }

  const periodStartTs = Timestamp.fromMillis(periodStartMs);
  const periodEndTs = Timestamp.fromMillis(periodEndMs);
  const chartStartTs = Timestamp.fromMillis(chartStartMs);

  const txPath = `shops/${shopId}/transactions`;
  const expPath = `shops/${shopId}/expenses`;

  let allPeriodTransactions: LedgerTransaction[] = [];
  let allPeriodExpenses: Expense[] = [];
  let allChartSales: LedgerTransaction[] = [];
  let chartSummaries: DailySummary[] = [];

  try {
    const [txSnap, expSnap, summaries] = await Promise.all([
      getDocsOfflineAware(
        query(
          collection(db, 'shops', shopId, 'transactions'),
          where('createdAt', '>=', periodStartTs),
          where('createdAt', '<', periodEndTs),
          orderBy('createdAt', 'desc'),
          limit(500)
        )
      ),
      getDocsOfflineAware(
        query(
          collection(db, 'shops', shopId, 'expenses'),
          where('date', '>=', periodStartTs),
          where('date', '<', periodEndTs),
          orderBy('date', 'desc'),
          limit(200)
        )
      ),
      // Use pre-aggregated dailySummaries for chart bars instead of scanning 1,500+ raw sales
      branchFilter === 'all'
        ? fetchDailySummariesInRange(shopId, chartStartDayKey, periodEndDayKey)
        : Promise.resolve([]),
    ]);

    allPeriodTransactions = txSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<LedgerTransaction, 'id'>),
    }));
    allPeriodExpenses = expSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<Expense, 'id'>),
    }));
    chartSummaries = summaries;

    // Fallback to bounded sales query only when filtering by branch or before dailySummaries exist
    if (branchFilter !== 'all' || chartSummaries.length === 0) {
      allChartSales = await fetchSalesInRange(shopId, chartStartTs, periodEndTs);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${txPath} | ${expPath}`);
  }

  const matchesBranch = (branchId?: string): boolean => {
    if (branchFilter === 'all') return true;
    return (branchId || defaultBranchId) === branchFilter;
  };

  const periodExpenses = allPeriodExpenses.filter((exp) => matchesBranch(exp.branchId));

  const aggregated = aggregateReportMetrics({
    period,
    anchorKey,
    lang,
    branchFilter,
    branches,
    defaultBranchId,
    allPeriodTransactions,
    allPeriodExpenses,
    allChartSales,
  });

  const useSummaryChart = branchFilter === 'all' && chartSummaries.length > 0;
  const periodSummaries = chartSummaries.filter(
    (s) => s.dayKey >= periodStartDayKey && s.dayKey <= periodEndDayKey
  );

  // If the bounded 500-tx page was saturated on a busy month and summaries exist, prefer summary totals
  const preferSummaryTotals =
    branchFilter === 'all' && allPeriodTransactions.length >= 500 && periodSummaries.length > 0;

  const summaryTotals = preferSummaryTotals
    ? periodSummaries.reduce(
        (acc, s) => ({
          salesP: acc.salesP + toPiasters(Math.max(0, s.sales ?? 0)),
          purchasesP: acc.purchasesP + toPiasters(Math.max(0, s.purchases ?? 0)),
          expensesP: acc.expensesP + toPiasters(Math.max(0, s.expenses ?? 0)),
          profitGrossP: acc.profitGrossP + toPiasters(s.profitGross ?? 0),
          cashCollectedP: acc.cashCollectedP + toPiasters(Math.max(0, s.cashCollected ?? 0)),
          newCreditGivenP: acc.newCreditGivenP + toPiasters(Math.max(0, s.newCreditGiven ?? 0)),
          cashPurchasesP: acc.cashPurchasesP + toPiasters(Math.max(0, s.cashPurchases ?? 0)),
          creditPurchasesP: acc.creditPurchasesP + toPiasters(Math.max(0, s.creditPurchases ?? 0)),
          paymentsReceivedP: acc.paymentsReceivedP + toPiasters(Math.max(0, s.paymentsReceived ?? 0)),
          saleCount: acc.saleCount + Math.max(0, Math.round(s.saleCount ?? 0)),
        }),
        {
          salesP: 0,
          purchasesP: 0,
          expensesP: 0,
          profitGrossP: 0,
          cashCollectedP: 0,
          newCreditGivenP: 0,
          cashPurchasesP: 0,
          creditPurchasesP: 0,
          paymentsReceivedP: 0,
          saleCount: 0,
        }
      )
    : null;

  const report: ReportSummaryData = summaryTotals
    ? {
        period,
        anchorKey,
        branchFilter,
        sales: fromPiasters(summaryTotals.salesP),
        purchases: fromPiasters(summaryTotals.purchasesP),
        expensesTotal: fromPiasters(summaryTotals.expensesP),
        netProfit: fromPiasters(summaryTotals.profitGrossP - summaryTotals.expensesP),
        cashCollected: fromPiasters(summaryTotals.cashCollectedP),
        newCreditGiven: fromPiasters(summaryTotals.newCreditGivenP),
        paymentsReceived: fromPiasters(summaryTotals.paymentsReceivedP),
        expenses: periodExpenses,
        topProducts: aggregated.topProducts,
        chartBars: buildChartBarsFromSummaries(period, anchorKey, lang, chartSummaries),
        advanced: {
          ...aggregated.advanced,
          cashSales: fromPiasters(summaryTotals.cashCollectedP),
          creditSales: fromPiasters(summaryTotals.newCreditGivenP),
          cashPurchases: fromPiasters(summaryTotals.cashPurchasesP),
          creditPurchases: fromPiasters(summaryTotals.creditPurchasesP),
          saleCount: summaryTotals.saleCount,
          avgSaleValue:
            summaryTotals.saleCount > 0
              ? fromPiasters(Math.round(summaryTotals.salesP / summaryTotals.saleCount))
              : 0,
          profitMarginPct:
            summaryTotals.salesP > 0
              ? Math.round(
                  ((summaryTotals.profitGrossP - summaryTotals.expensesP) /
                    summaryTotals.salesP) *
                    1000
                ) / 10
              : 0,
        },
      }
    : {
        period,
        anchorKey,
        branchFilter,
        ...aggregated,
        chartBars: useSummaryChart
          ? buildChartBarsFromSummaries(period, anchorKey, lang, chartSummaries)
          : aggregated.chartBars,
        expenses: periodExpenses,
      };

  reportCache.set(cacheKey, report);
  return report;
}
