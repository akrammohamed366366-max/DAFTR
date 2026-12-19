import { PLAN_LIMITS, PlanId } from '../config/plans';
import {
  getCairoDayKey,
  getCairoMonthKey,
  getCairoMonthShort,
  getCairoWeekdayShort,
  shiftCairoDayKey,
  shiftCairoMonthKey,
} from './dateCairo';
import { fromPiasters, toPiasters } from './money';
import type {
  Branch,
  Expense,
  LedgerTransaction,
  Party,
  Product,
  StockRecord,
  TransactionItem,
  TransactionType,
} from '../types';

export interface NormalizedTradeLine extends TransactionItem {
  productId: string;
  name: string;
  qty: number;
  price: number;
  cost: number;
}

/**
 * Normalize trade line items: integer qty >= 1, integer-piaster rounded non-negative price/cost,
 * and merge duplicate productId lines cleanly.
 */
export function normalizeTradeItems(items: TransactionItem[]): NormalizedTradeLine[] {
  const byProduct = new Map<string, NormalizedTradeLine>();
  for (const raw of items) {
    const qty = Math.round(Number(raw.qty) || 0);
    if (!raw.productId || qty <= 0) continue;
    const price = Math.max(0, fromPiasters(toPiasters(Number(raw.price) || 0)));
    const cost = Math.max(0, fromPiasters(toPiasters(Number(raw.cost) || 0)));
    const existing = byProduct.get(raw.productId);
    if (existing) {
      existing.qty += qty;
      existing.price = price;
      existing.cost = cost;
    } else {
      byProduct.set(raw.productId, {
        productId: raw.productId,
        name: raw.name.slice(0, 120),
        qty,
        price,
        cost,
      });
    }
  }
  return Array.from(byProduct.values()).slice(0, 100);
}

export function computeLineTotalPiasters(unitAmount: number, qty: number): number {
  const safeQty = Math.round(Number(qty) || 0);
  if (safeQty <= 0) return 0;
  return toPiasters(unitAmount) * safeQty;
}

export function computeTradeTotalPiasters(
  type: Extract<TransactionType, 'sale' | 'purchase'>,
  items: TransactionItem[]
): number {
  let total = 0;
  for (const item of items) {
    const qty = Math.round(Number(item.qty) || 0);
    if (qty <= 0) continue;
    const unit = type === 'sale' ? item.price : item.cost;
    total += toPiasters(unit) * qty;
  }
  return Math.max(0, total);
}

export function computeSaleProfitPiasters(items: TransactionItem[]): number {
  let profit = 0;
  for (const item of items) {
    const qty = Math.round(Number(item.qty) || 0);
    if (qty <= 0) continue;
    profit += (toPiasters(item.price) - toPiasters(item.cost)) * qty;
  }
  return profit;
}

/**
 * Signed delta (in piasters) that a transaction applies to its party's balance.
 * Positive = increases debt owed; Negative = decreases debt owed.
 */
export function getTxBalanceDeltaPiasters(
  tx: Pick<LedgerTransaction, 'type' | 'paymentMethod' | 'total' | 'cancelled'>,
  partyKind: 'customer' | 'supplier'
): number {
  if (tx.cancelled) return 0;
  const totalP = toPiasters(tx.total);
  if (partyKind === 'customer') {
    if (tx.type === 'sale' && tx.paymentMethod === 'credit') return totalP;
    if (tx.type === 'payment_in') return -totalP;
    return 0;
  }
  // supplier
  if (tx.type === 'purchase' && tx.paymentMethod === 'credit') return totalP;
  if (tx.type === 'payment_out') return -totalP;
  return 0;
}

/**
 * Signed reversal delta (in piasters) when cancelling a transaction.
 */
export function getCancelBalanceDeltaPiasters(
  tx: Pick<LedgerTransaction, 'type' | 'paymentMethod' | 'total' | 'cancelled'>
): number {
  if (tx.cancelled) return 0;
  const totalP = toPiasters(tx.total);
  if (tx.type === 'sale' && tx.paymentMethod === 'credit') return -totalP;
  if (tx.type === 'purchase' && tx.paymentMethod === 'credit') return -totalP;
  if (tx.type === 'payment_in') return totalP;
  if (tx.type === 'payment_out') return totalP;
  return 0;
}

/**
 * Signed delta to product quantity for a transaction item.
 */
export function getTxStockDelta(
  type: TransactionType,
  qty: number,
  options: { reverse?: boolean } = {}
): number {
  const safeQty = Math.round(Number(qty) || 0);
  if (safeQty <= 0) return 0;
  let delta = 0;
  if (type === 'sale') delta = -safeQty;
  else if (type === 'purchase') delta = safeQty;
  return options.reverse ? -delta : delta;
}

export interface AggregatedReportMetrics {
  sales: number;
  purchases: number;
  expensesTotal: number;
  netProfit: number;
  cashCollected: number;
  newCreditGiven: number;
  paymentsReceived: number;
  topProducts: Array<{ productId: string; name: string; qty: number; total: number }>;
  chartBars: Array<{ key: string; label: string; value: number; isPeak: boolean }>;
  advanced: {
    cashSales: number;
    creditSales: number;
    cashPurchases: number;
    creditPurchases: number;
    saleCount: number;
    avgSaleValue: number;
    profitMarginPct: number;
    branchBreakdown: Array<{
      branchId: string;
      branchName: string;
      sales: number;
      purchases: number;
      expenses: number;
      netProfit: number;
    }>;
  };
}

export function aggregateReportMetrics(params: {
  period: 'daily' | 'monthly';
  anchorKey: string;
  lang: 'ar' | 'en';
  branchFilter: string;
  branches: Branch[];
  defaultBranchId: string;
  allPeriodTransactions: LedgerTransaction[];
  allPeriodExpenses: Expense[];
  allChartSales: LedgerTransaction[];
}): AggregatedReportMetrics {
  const {
    period,
    anchorKey,
    lang,
    branchFilter,
    branches,
    defaultBranchId,
    allPeriodTransactions,
    allPeriodExpenses,
    allChartSales,
  } = params;

  const matchesBranch = (branchId?: string): boolean => {
    if (branchFilter === 'all') return true;
    return (branchId || defaultBranchId) === branchFilter;
  };

  const periodTransactions = allPeriodTransactions.filter((tx) => matchesBranch(tx.branchId));
  const periodExpenses = allPeriodExpenses.filter((exp) => matchesBranch(exp.branchId));
  const chartSales = allChartSales.filter((tx) => matchesBranch(tx.branchId));

  let salesPiasters = 0;
  let purchasesPiasters = 0;
  let grossProfitPiasters = 0;
  let cashCollectedPiasters = 0;
  let newCreditGivenPiasters = 0;
  let paymentsReceivedPiasters = 0;
  let cashPurchasesPiasters = 0;
  let creditPurchasesPiasters = 0;
  let saleCount = 0;

  const productAgg = new Map<
    string,
    { productId: string; name: string; qty: number; totalPiasters: number }
  >();

  for (const tx of periodTransactions) {
    if (tx.cancelled) continue;
    const totalPiasters = toPiasters(tx.total);

    if (tx.type === 'sale') {
      saleCount += 1;
      salesPiasters += totalPiasters;
      if (tx.paymentMethod === 'cash') {
        cashCollectedPiasters += totalPiasters;
      } else {
        newCreditGivenPiasters += totalPiasters;
      }

      for (const item of tx.items) {
        const qty = Math.round(Number(item.qty) || 0);
        if (qty <= 0) continue;
        grossProfitPiasters += (toPiasters(item.price) - toPiasters(item.cost)) * qty;

        const existing = productAgg.get(item.productId);
        const itemRevPiasters = toPiasters(item.price) * qty;
        if (existing) {
          existing.qty += qty;
          existing.totalPiasters += itemRevPiasters;
        } else {
          productAgg.set(item.productId, {
            productId: item.productId,
            name: item.name,
            qty,
            totalPiasters: itemRevPiasters,
          });
        }
      }
    } else if (tx.type === 'purchase') {
      purchasesPiasters += totalPiasters;
      if (tx.paymentMethod === 'cash') {
        cashPurchasesPiasters += totalPiasters;
      } else {
        creditPurchasesPiasters += totalPiasters;
      }
    } else if (tx.type === 'payment_in') {
      paymentsReceivedPiasters += totalPiasters;
    }
  }

  const expensesTotalPiasters = periodExpenses.reduce(
    (sum, exp) => sum + toPiasters(exp.amount),
    0
  );
  const netProfitPiasters = grossProfitPiasters - expensesTotalPiasters;

  const branchBreakdown: AggregatedReportMetrics['advanced']['branchBreakdown'] = [];
  if (branches.length > 1) {
    const byBranch = new Map<
      string,
      {
        salesPiasters: number;
        purchasesPiasters: number;
        grossProfitPiasters: number;
        expensesPiasters: number;
      }
    >();
    for (const b of branches) {
      byBranch.set(b.id, {
        salesPiasters: 0,
        purchasesPiasters: 0,
        grossProfitPiasters: 0,
        expensesPiasters: 0,
      });
    }

    for (const tx of allPeriodTransactions) {
      if (tx.cancelled) continue;
      const bId = tx.branchId || defaultBranchId;
      const entry = byBranch.get(bId);
      if (!entry) continue;
      const totalP = toPiasters(tx.total);
      if (tx.type === 'sale') {
        entry.salesPiasters += totalP;
        entry.grossProfitPiasters += computeSaleProfitPiasters(tx.items);
      } else if (tx.type === 'purchase') {
        entry.purchasesPiasters += totalP;
      }
    }

    for (const exp of allPeriodExpenses) {
      const bId = exp.branchId || defaultBranchId;
      const entry = byBranch.get(bId);
      if (entry) {
        entry.expensesPiasters += toPiasters(exp.amount);
      }
    }

    for (const b of branches) {
      const stats = byBranch.get(b.id)!;
      branchBreakdown.push({
        branchId: b.id,
        branchName: b.name,
        sales: fromPiasters(stats.salesPiasters),
        purchases: fromPiasters(stats.purchasesPiasters),
        expenses: fromPiasters(stats.expensesPiasters),
        netProfit: fromPiasters(stats.grossProfitPiasters - stats.expensesPiasters),
      });
    }
  }

  const topProducts = Array.from(productAgg.values())
    .sort((a, b) => b.qty - a.qty || b.totalPiasters - a.totalPiasters)
    .slice(0, 5)
    .map((p) => ({
      productId: p.productId,
      name: p.name,
      qty: p.qty,
      total: fromPiasters(p.totalPiasters),
    }));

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
    for (const tx of chartSales) {
      if (tx.cancelled || tx.type !== 'sale' || !tx.createdAt) continue;
      const idx = bucketIndex.get(getCairoDayKey(tx.createdAt));
      if (idx !== undefined) {
        buckets[idx].piasters += toPiasters(tx.total);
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
    for (const tx of chartSales) {
      if (tx.cancelled || tx.type !== 'sale' || !tx.createdAt) continue;
      const idx = bucketIndex.get(getCairoMonthKey(tx.createdAt));
      if (idx !== undefined) {
        buckets[idx].piasters += toPiasters(tx.total);
      }
    }
  }

  const maxPiasters = Math.max(0, ...buckets.map((b) => b.piasters));
  const chartBars = buckets.map((b) => ({
    key: b.key,
    label: b.label,
    value: fromPiasters(b.piasters),
    isPeak: maxPiasters > 0 && b.piasters === maxPiasters,
  }));

  const sales = fromPiasters(salesPiasters);
  const avgSaleValue = saleCount > 0 ? fromPiasters(Math.round(salesPiasters / saleCount)) : 0;
  const profitMarginPct =
    salesPiasters > 0 ? Math.round((netProfitPiasters / salesPiasters) * 1000) / 10 : 0;

  return {
    sales,
    purchases: fromPiasters(purchasesPiasters),
    expensesTotal: fromPiasters(expensesTotalPiasters),
    netProfit: fromPiasters(netProfitPiasters),
    cashCollected: fromPiasters(cashCollectedPiasters),
    newCreditGiven: fromPiasters(newCreditGivenPiasters),
    paymentsReceived: fromPiasters(paymentsReceivedPiasters),
    topProducts,
    chartBars,
    advanced: {
      cashSales: fromPiasters(cashCollectedPiasters),
      creditSales: fromPiasters(newCreditGivenPiasters),
      cashPurchases: fromPiasters(cashPurchasesPiasters),
      creditPurchases: fromPiasters(creditPurchasesPiasters),
      saleCount,
      avgSaleValue,
      profitMarginPct,
      branchBreakdown,
    },
  };
}

export interface PartyReconcileDiff {
  id: string;
  kind: 'customer' | 'supplier';
  name: string;
  currentBalance: number;
  computedBalance: number;
  diff: number;
}

export interface ProductReconcileDiff {
  id: string;
  name: string;
  currentQty: number;
  /** Net change from non-cancelled purchase/sale history alone (excludes opening stock). */
  txNetDelta: number;
  /** Sum of branch stock records if multi-branch shop, else null. */
  branchStockSum: number | null;
  /** Safe target value applied when fixing negative stock or branch-sum drift. */
  suggestedQty: number;
  reason: 'negative' | 'branch-mismatch';
}

export interface ReconciliationReport {
  scannedTransactions: number;
  customerDiffs: PartyReconcileDiff[];
  supplierDiffs: PartyReconcileDiff[];
  productDiffs: ProductReconcileDiff[];
  totalIssues: number;
}

/**
 * Recompute customer/supplier balances exactly from non-cancelled transaction history
 * (in integer piasters) and inspect products for negative stock or multi-branch stock drift.
 * Also reports txNetDelta for each flagged product so opening stock is never silently wiped.
 */
export function computeReconciliationReport(params: {
  transactions: LedgerTransaction[];
  customers: Party[];
  suppliers: Party[];
  products: Product[];
  stockRecords: StockRecord[];
  hasMultiBranch: boolean;
}): ReconciliationReport {
  const { transactions, customers, suppliers, products, stockRecords, hasMultiBranch } = params;

  const customerComputedP = new Map<string, number>();
  const supplierComputedP = new Map<string, number>();
  const productTxDelta = new Map<string, number>();

  for (const c of customers) customerComputedP.set(c.id, 0);
  for (const s of suppliers) supplierComputedP.set(s.id, 0);

  let scanned = 0;
  for (const tx of transactions) {
    if (tx.cancelled) continue;
    scanned += 1;

    if (tx.partyId) {
      if (customerComputedP.has(tx.partyId)) {
        const delta = getTxBalanceDeltaPiasters(tx, 'customer');
        customerComputedP.set(tx.partyId, (customerComputedP.get(tx.partyId) ?? 0) + delta);
      } else if (supplierComputedP.has(tx.partyId)) {
        const delta = getTxBalanceDeltaPiasters(tx, 'supplier');
        supplierComputedP.set(tx.partyId, (supplierComputedP.get(tx.partyId) ?? 0) + delta);
      }
    }

    if (tx.type === 'sale' || tx.type === 'purchase') {
      for (const item of tx.items) {
        const delta = getTxStockDelta(tx.type, item.qty);
        productTxDelta.set(item.productId, (productTxDelta.get(item.productId) ?? 0) + delta);
      }
    }
  }

  const customerDiffs: PartyReconcileDiff[] = [];
  for (const c of customers) {
    const currentP = toPiasters(c.balance);
    const computedP = customerComputedP.get(c.id) ?? 0;
    if (currentP !== computedP) {
      customerDiffs.push({
        id: c.id,
        kind: 'customer',
        name: c.name,
        currentBalance: fromPiasters(currentP),
        computedBalance: fromPiasters(computedP),
        diff: fromPiasters(computedP - currentP),
      });
    }
  }

  const supplierDiffs: PartyReconcileDiff[] = [];
  for (const s of suppliers) {
    const currentP = toPiasters(s.balance);
    const computedP = supplierComputedP.get(s.id) ?? 0;
    if (currentP !== computedP) {
      supplierDiffs.push({
        id: s.id,
        kind: 'supplier',
        name: s.name,
        currentBalance: fromPiasters(currentP),
        computedBalance: fromPiasters(computedP),
        diff: fromPiasters(computedP - currentP),
      });
    }
  }

  const branchSumByProduct = new Map<string, number>();
  if (hasMultiBranch) {
    for (const rec of stockRecords) {
      branchSumByProduct.set(
        rec.productId,
        (branchSumByProduct.get(rec.productId) ?? 0) + Math.round(rec.quantity)
      );
    }
  }

  const productDiffs: ProductReconcileDiff[] = [];
  for (const p of products) {
    const currentQty = Math.round(p.quantity);
    const txNetDelta = productTxDelta.get(p.id) ?? 0;
    const branchSum =
      hasMultiBranch && branchSumByProduct.has(p.id)
        ? branchSumByProduct.get(p.id)!
        : null;

    if (branchSum !== null && branchSum !== currentQty) {
      productDiffs.push({
        id: p.id,
        name: p.name,
        currentQty,
        txNetDelta,
        branchStockSum: branchSum,
        suggestedQty: Math.max(0, branchSum),
        reason: 'branch-mismatch',
      });
    } else if (currentQty < 0) {
      productDiffs.push({
        id: p.id,
        name: p.name,
        currentQty,
        txNetDelta,
        branchStockSum: branchSum,
        suggestedQty: 0,
        reason: 'negative',
      });
    }
  }

  return {
    scannedTransactions: scanned,
    customerDiffs,
    supplierDiffs,
    productDiffs,
    totalIssues: customerDiffs.length + supplierDiffs.length + productDiffs.length,
  };
}

export function canAddProduct(plan: PlanId, currentCount: number): boolean {
  const max = PLAN_LIMITS[plan].maxProducts;
  return max === null || currentCount < max;
}

export function canAddTransaction(plan: PlanId, currentMonthlyCount: number): boolean {
  const max = PLAN_LIMITS[plan].maxMonthlyTransactions;
  return max === null || currentMonthlyCount < max;
}

export function canInviteStaff(
  plan: PlanId,
  activeStaffCount: number,
  pendingInvitesCount: number
): boolean {
  const max = PLAN_LIMITS[plan].maxStaff;
  if (max === 0) return false;
  return max === null || activeStaffCount + pendingInvitesCount < max;
}

export function canAddBranch(plan: PlanId, currentBranchCount: number): boolean {
  if (!PLAN_LIMITS[plan].branchesEnabled) return false;
  const max = PLAN_LIMITS[plan].maxBranches;
  return max === null || currentBranchCount < max;
}
