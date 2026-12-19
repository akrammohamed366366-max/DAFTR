import { describe, expect, it } from 'vitest';
import {
  cairoWallTimeToUtcMs,
  getCairoDayKey,
  getCairoDayRange,
  getCairoMonthKey,
  getCairoMonthRange,
  isSameCairoDay,
  isSameCairoMonth,
  shiftCairoDayKey,
  shiftCairoMonthKey,
} from '../dateCairo';
import {
  aggregateReportMetrics,
  canAddBranch,
  canAddProduct,
  canAddTransaction,
  canInviteStaff,
  computeLineTotalPiasters,
  computeReconciliationReport,
  computeSaleProfitPiasters,
  computeTradeTotalPiasters,
  getCancelBalanceDeltaPiasters,
  getTxBalanceDeltaPiasters,
  getTxStockDelta,
  normalizeTradeItems,
} from '../ledgerMath';
import {
  addMoney,
  fromPiasters,
  multiplyMoney,
  roundMoney,
  subMoney,
  toPiasters,
} from '../money';
import {
  generateIdempotentId,
  MAX_MONEY_AMOUNT,
  MAX_QUANTITY,
  normalizeDigits,
  normalizePhoneInput,
  parseLocalizedNumber,
  parseMoneyInput,
  parseQuantityInput,
  sanitizeNumericInput,
} from '../numbers';
import type { Branch, Expense, LedgerTransaction, Party, Product, StockRecord } from '../../types';

const makeTs = (iso: string) => ({
  seconds: Math.floor(Date.parse(iso) / 1000),
  nanoseconds: 0,
  toMillis: () => Date.parse(iso),
  toDate: () => new Date(iso),
  isEqual: () => false,
}) as unknown as LedgerTransaction['createdAt'];

const makeTx = (overrides: Partial<LedgerTransaction>): LedgerTransaction => ({
  id: overrides.id ?? 'tx-1',
  type: overrides.type ?? 'sale',
  paymentMethod: overrides.paymentMethod ?? 'cash',
  partyId: overrides.partyId,
  items: overrides.items ?? [],
  total: overrides.total ?? 0,
  note: overrides.note ?? '',
  cancelled: overrides.cancelled ?? false,
  branchId: overrides.branchId ?? 'main',
  createdAt: overrides.createdAt ?? makeTs('2025-05-10T10:00:00Z'),
});

describe('money helpers (integer piasters)', () => {
  it('eliminates IEEE-754 floating-point drift on 0.1 + 0.2', () => {
    expect(addMoney(0.1, 0.2)).toBe(0.3);
    expect(subMoney(1.0, 0.9)).toBe(0.1);
    expect(multiplyMoney(19.99, 3)).toBe(59.97);
    expect(roundMoney(10.005)).toBe(10.01);
  });

  it('handles NaN, Infinity, negatives, and huge numbers safely', () => {
    expect(toPiasters(Number.NaN)).toBe(0);
    expect(toPiasters(Number.POSITIVE_INFINITY)).toBe(0);
    expect(fromPiasters(Number.NaN)).toBe(0);
    expect(fromPiasters(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(subMoney(10, 25.5)).toBe(-15.5);
    expect(addMoney(1_000_000.25, 0.75)).toBe(1_000_001);
  });
});

describe('numbers & Arabic-Indic digit normalization', () => {
  it('converts Arabic-Indic (٠-٩) and Persian (۰-۹) digits and Arabic separators', () => {
    expect(normalizeDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
    expect(normalizeDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
    expect(normalizeDigits('١٬٢٥٠٫٧٥')).toBe('1250.75');
    expect(normalizeDigits('١٢،٥')).toBe('12.5');
  });

  it('sanitizes partial and messy numeric inputs properly', () => {
    expect(sanitizeNumericInput('١٢٫٣٤٫٥٦', true)).toBe('12.3456');
    expect(sanitizeNumericInput('1,234.56', true)).toBe('1234.56');
    expect(sanitizeNumericInput('12,5', true)).toBe('12.5');
    expect(sanitizeNumericInput('1,234,567', false)).toBe('1234567');
    expect(sanitizeNumericInput('-15', true, false)).toBe('15');
    expect(sanitizeNumericInput('-15.5', true, true)).toBe('-15.5');
    expect(sanitizeNumericInput('abc١٢', false)).toBe('12');
    expect(sanitizeNumericInput('   ')).toBe('');
  });

  it('parses localized money and clamps zero/negative/huge values', () => {
    expect(parseLocalizedNumber('١٢٫٥٠')).toBe(12.5);
    expect(parseLocalizedNumber('-')).toBeNaN();
    expect(parseMoneyInput('١٢٫٣٤٥')).toBe(12.35);
    expect(parseMoneyInput('0')).toBe(0);
    expect(parseMoneyInput('-50')).toBe(0);
    expect(parseMoneyInput('abc')).toBe(0);
    expect(parseMoneyInput(999_999_999_999)).toBe(MAX_MONEY_AMOUNT);
  });

  it('parses quantities and clamps bounds', () => {
    expect(parseQuantityInput('٥')).toBe(5);
    expect(parseQuantityInput('3.7')).toBe(4);
    expect(parseQuantityInput('-5')).toBe(0);
    expect(parseQuantityInput('-5', { allowNegative: true })).toBe(-5);
    expect(parseQuantityInput('999999999')).toBe(MAX_QUANTITY);
    expect(parseQuantityInput('')).toBe(0);
  });

  it('normalizes phone numbers and generates unique 20-char idempotent IDs', () => {
    expect(normalizePhoneInput('+٢٠ ١٠٠-١٢٣-٤٥٦٧ ext')).toBe('+20 100-123-4567 ');
    const ids = new Set(Array.from({ length: 50 }, () => generateIdempotentId()));
    expect(ids.size).toBe(50);
    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z0-9]{20}$/);
    }
  });
});

describe('dateCairo (Africa/Cairo timezone & DST)', () => {
  it('handles winter (UTC+2) midnight boundaries accurately', () => {
    // 2025-01-15T22:30:00Z is 2025-01-16 00:30 in Cairo (UTC+2)
    expect(getCairoDayKey(Date.parse('2025-01-15T21:59:59Z'))).toBe('2025-01-15');
    expect(getCairoDayKey(Date.parse('2025-01-15T22:00:00Z'))).toBe('2025-01-16');
    const range = getCairoDayRange('2025-01-16');
    expect(range.startMs).toBe(Date.parse('2025-01-15T22:00:00Z'));
    expect(range.endMs).toBe(Date.parse('2025-01-16T22:00:00Z'));
  });

  it('handles summer DST (UTC+3) midnight boundaries accurately', () => {
    // 2025-07-15T21:00:00Z is 2025-07-16 00:00 in Cairo (UTC+3)
    expect(getCairoDayKey(Date.parse('2025-07-15T20:59:59Z'))).toBe('2025-07-15');
    expect(getCairoDayKey(Date.parse('2025-07-15T21:00:00Z'))).toBe('2025-07-16');
    const range = getCairoDayRange('2025-07-16');
    expect(range.startMs).toBe(Date.parse('2025-07-15T21:00:00Z'));
    expect(range.endMs).toBe(Date.parse('2025-07-16T21:00:00Z'));
  });

  it('handles month/year rollovers and leap year Feb 29', () => {
    expect(shiftCairoDayKey('2024-02-28', 1)).toBe('2024-02-29');
    expect(shiftCairoDayKey('2024-02-29', 1)).toBe('2024-03-01');
    expect(shiftCairoDayKey('2025-12-31', 1)).toBe('2026-01-01');
    expect(shiftCairoMonthKey('2025-12', 1)).toBe('2026-01');
    expect(shiftCairoMonthKey('2025-01', -1)).toBe('2024-12');
    expect(getCairoMonthKey(Date.parse('2025-01-31T22:30:00Z'))).toBe('2025-02');
    const febRange = getCairoMonthRange('2024-02');
    expect(febRange.endMs - febRange.startMs).toBe(29 * 24 * 60 * 60 * 1000);
  });

  it('checks same day/month and treats null optimistic timestamps as current', () => {
    const refMs = cairoWallTimeToUtcMs(2025, 3, 1, 0, 15);
    expect(isSameCairoDay(null, refMs)).toBe(true);
    expect(isSameCairoMonth(null, refMs)).toBe(true);
    expect(isSameCairoDay(makeTs('2025-02-28T22:05:00Z'), refMs)).toBe(true);
    expect(isSameCairoDay(makeTs('2025-02-28T21:55:00Z'), refMs)).toBe(false);
    expect(isSameCairoMonth(makeTs('2025-02-28T22:05:00Z'), refMs)).toBe(true);
    expect(isSameCairoMonth(makeTs('2025-02-28T21:55:00Z'), refMs)).toBe(false);
  });
});

describe('ledgerMath: trade normalization, totals, profit, balances, stock', () => {
  it('merges duplicate lines and drops zero/negative qty lines', () => {
    const normalized = normalizeTradeItems([
      { productId: 'p1', name: 'Sugar', qty: 2, price: 25.1, cost: 20 },
      { productId: 'p1', name: 'Sugar', qty: 3, price: 25.2, cost: 20.5 },
      { productId: 'p2', name: 'Zero', qty: 0, price: 10, cost: 5 },
      { productId: 'p3', name: 'Neg', qty: -4, price: 10, cost: 5 },
    ]);
    expect(normalized).toHaveLength(1);
    expect(normalized[0]).toEqual({
      productId: 'p1',
      name: 'Sugar',
      qty: 5,
      price: 25.2,
      cost: 20.5,
    });
  });

  it('computes line totals, trade totals, and profit in integer piasters', () => {
    const items = [
      { productId: 'p1', name: 'A', qty: 3, price: 0.1, cost: 0.05 },
      { productId: 'p2', name: 'B', qty: 2, price: 0.2, cost: 0.1 },
    ];
    expect(computeLineTotalPiasters(19.99, 3)).toBe(5997);
    expect(computeTradeTotalPiasters('sale', items)).toBe(70);
    expect(computeTradeTotalPiasters('purchase', items)).toBe(35);
    expect(computeSaleProfitPiasters(items)).toBe(35);
  });

  it('calculates party balance deltas for all tx types and cancelled flags', () => {
    expect(getTxBalanceDeltaPiasters({ type: 'sale', paymentMethod: 'cash', total: 100, cancelled: false }, 'customer')).toBe(0);
    expect(getTxBalanceDeltaPiasters({ type: 'sale', paymentMethod: 'credit', total: 120.5, cancelled: false }, 'customer')).toBe(12050);
    expect(getTxBalanceDeltaPiasters({ type: 'payment_in', paymentMethod: 'cash', total: 40.25, cancelled: false }, 'customer')).toBe(-4025);
    expect(getTxBalanceDeltaPiasters({ type: 'sale', paymentMethod: 'credit', total: 120.5, cancelled: true }, 'customer')).toBe(0);

    expect(getTxBalanceDeltaPiasters({ type: 'purchase', paymentMethod: 'cash', total: 200, cancelled: false }, 'supplier')).toBe(0);
    expect(getTxBalanceDeltaPiasters({ type: 'purchase', paymentMethod: 'credit', total: 300.75, cancelled: false }, 'supplier')).toBe(30075);
    expect(getTxBalanceDeltaPiasters({ type: 'payment_out', paymentMethod: 'cash', total: 100.25, cancelled: false }, 'supplier')).toBe(-10025);
  });

  it('reverses balance deltas and stock deltas accurately on cancel', () => {
    expect(getCancelBalanceDeltaPiasters({ type: 'sale', paymentMethod: 'credit', total: 100, cancelled: false })).toBe(-10000);
    expect(getCancelBalanceDeltaPiasters({ type: 'purchase', paymentMethod: 'credit', total: 80, cancelled: false })).toBe(-8000);
    expect(getCancelBalanceDeltaPiasters({ type: 'payment_in', paymentMethod: 'cash', total: 50, cancelled: false })).toBe(5000);
    expect(getCancelBalanceDeltaPiasters({ type: 'payment_out', paymentMethod: 'cash', total: 30, cancelled: false })).toBe(3000);
    expect(getCancelBalanceDeltaPiasters({ type: 'sale', paymentMethod: 'cash', total: 50, cancelled: false })).toBe(0);
    expect(getCancelBalanceDeltaPiasters({ type: 'sale', paymentMethod: 'credit', total: 100, cancelled: true })).toBe(0);

    expect(getTxStockDelta('sale', 4)).toBe(-4);
    expect(getTxStockDelta('sale', 4, { reverse: true })).toBe(4);
    expect(getTxStockDelta('purchase', 7)).toBe(7);
    expect(getTxStockDelta('purchase', 7, { reverse: true })).toBe(-7);
    expect(getTxStockDelta('payment_in', 5)).toBe(0);
    expect(getTxStockDelta('sale', -2)).toBe(0);
  });
});

describe('aggregateReportMetrics', () => {
  const branches: Branch[] = [
    { id: 'main', name: 'Main', isDefault: true },
    { id: 'b2', name: 'Branch 2', isDefault: false },
  ];

  const txs: LedgerTransaction[] = [
    makeTx({
      id: 's1',
      type: 'sale',
      paymentMethod: 'cash',
      total: 100,
      branchId: 'main',
      items: [{ productId: 'p1', name: 'Tea', qty: 2, price: 50, cost: 35 }],
      createdAt: makeTs('2025-05-10T10:00:00Z'),
    }),
    makeTx({
      id: 's2',
      type: 'sale',
      paymentMethod: 'credit',
      total: 200,
      branchId: 'b2',
      items: [{ productId: 'p2', name: 'Coffee', qty: 2, price: 100, cost: 80 }],
      createdAt: makeTs('2025-05-10T11:00:00Z'),
    }),
    makeTx({
      id: 's-cancelled',
      type: 'sale',
      paymentMethod: 'cash',
      total: 999,
      cancelled: true,
      branchId: 'main',
      items: [{ productId: 'p1', name: 'Tea', qty: 10, price: 99.9, cost: 10 }],
      createdAt: makeTs('2025-05-10T12:00:00Z'),
    }),
    makeTx({
      id: 'p1',
      type: 'purchase',
      paymentMethod: 'credit',
      total: 150,
      branchId: 'main',
      createdAt: makeTs('2025-05-10T09:00:00Z'),
    }),
    makeTx({
      id: 'pay1',
      type: 'payment_in',
      paymentMethod: 'cash',
      total: 60,
      branchId: 'b2',
      createdAt: makeTs('2025-05-10T13:00:00Z'),
    }),
  ];

  const expenses: Expense[] = [
    { id: 'e1', name: 'Electricity', amount: 100, branchId: 'main', date: makeTs('2025-05-10T12:00:00Z') },
  ];

  it('aggregates metrics accurately, excludes cancelled txs, and allows negative net profit', () => {
    const res = aggregateReportMetrics({
      period: 'daily',
      anchorKey: '2025-05-10',
      lang: 'en',
      branchFilter: 'all',
      branches,
      defaultBranchId: 'main',
      allPeriodTransactions: txs,
      allPeriodExpenses: expenses,
      allChartSales: txs,
    });

    // Gross profit = (50-35)*2 + (100-80)*2 = 30 + 40 = 70; expenses = 100 -> netProfit = -30
    expect(res.sales).toBe(300);
    expect(res.purchases).toBe(150);
    expect(res.expensesTotal).toBe(100);
    expect(res.netProfit).toBe(-30);
    expect(res.cashCollected).toBe(100);
    expect(res.newCreditGiven).toBe(200);
    expect(res.paymentsReceived).toBe(60);
    expect(res.advanced.saleCount).toBe(2);
    expect(res.advanced.avgSaleValue).toBe(150);
    expect(res.advanced.profitMarginPct).toBe(-10);
    expect(res.advanced.branchBreakdown).toHaveLength(2);
    expect(res.advanced.branchBreakdown[0].netProfit).toBe(-70); // 30 - 100
    expect(res.advanced.branchBreakdown[1].netProfit).toBe(40);
    expect(res.chartBars).toHaveLength(7);
    expect(res.chartBars[6].value).toBe(300);
    expect(res.chartBars[6].isPeak).toBe(true);
    expect(res.topProducts).toHaveLength(2);
  });

  it('supports 6-month chart buckets and branch filtering', () => {
    const res = aggregateReportMetrics({
      period: 'monthly',
      anchorKey: '2025-05',
      lang: 'en',
      branchFilter: 'b2',
      branches,
      defaultBranchId: 'main',
      allPeriodTransactions: txs,
      allPeriodExpenses: expenses,
      allChartSales: txs,
    });
    expect(res.sales).toBe(200);
    expect(res.purchases).toBe(0);
    expect(res.expensesTotal).toBe(0);
    expect(res.netProfit).toBe(40);
    expect(res.chartBars).toHaveLength(6);
    expect(res.chartBars[5].key).toBe('2025-05');
    expect(res.chartBars[5].value).toBe(200);
  });
});

describe('computeReconciliationReport', () => {
  it('detects customer/supplier drift, negative stock, and branch sum mismatch while preserving txNetDelta', () => {
    const customers: Party[] = [
      { id: 'c1', name: 'Ali', phone: '010', balance: 50 }, // computed 70 (100 - 30)
      { id: 'c2', name: 'Zero', phone: '011', balance: 0 }, // matches 0
    ];
    const suppliers: Party[] = [
      { id: 's1', name: 'Wholesale', phone: '012', balance: 400 }, // computed 250 (300 - 50)
    ];
    const products: Product[] = [
      { id: 'p1', name: 'Rice', price: 30, cost: 20, quantity: -2, lowStockThreshold: 5 },
      { id: 'p2', name: 'Oil', price: 80, cost: 60, quantity: 10, lowStockThreshold: 3 },
    ];
    const stockRecords: StockRecord[] = [
      { id: 'main__p2', productId: 'p2', branchId: 'main', quantity: 4 },
      { id: 'b2__p2', productId: 'p2', branchId: 'b2', quantity: 3 },
    ];
    const transactions: LedgerTransaction[] = [
      makeTx({
        id: 't1',
        type: 'sale',
        paymentMethod: 'credit',
        partyId: 'c1',
        total: 100,
        items: [{ productId: 'p1', name: 'Rice', qty: 5, price: 20, cost: 15 }],
      }),
      makeTx({
        id: 't2',
        type: 'payment_in',
        paymentMethod: 'cash',
        partyId: 'c1',
        total: 30,
      }),
      makeTx({
        id: 't3',
        type: 'purchase',
        paymentMethod: 'credit',
        partyId: 's1',
        total: 300,
        items: [{ productId: 'p1', name: 'Rice', qty: 3, price: 20, cost: 15 }],
      }),
      makeTx({
        id: 't4',
        type: 'payment_out',
        paymentMethod: 'cash',
        partyId: 's1',
        total: 50,
      }),
      makeTx({
        id: 't5-cancelled',
        type: 'sale',
        paymentMethod: 'credit',
        partyId: 'c2',
        total: 999,
        cancelled: true,
      }),
    ];

    const report = computeReconciliationReport({
      transactions,
      customers,
      suppliers,
      products,
      stockRecords,
      hasMultiBranch: true,
    });

    expect(report.scannedTransactions).toBe(4);
    expect(report.customerDiffs).toEqual([
      { id: 'c1', kind: 'customer', name: 'Ali', currentBalance: 50, computedBalance: 70, diff: 20 },
    ]);
    expect(report.supplierDiffs).toEqual([
      { id: 's1', kind: 'supplier', name: 'Wholesale', currentBalance: 400, computedBalance: 250, diff: -150 },
    ]);
    expect(report.productDiffs).toEqual([
      {
        id: 'p1',
        name: 'Rice',
        currentQty: -2,
        txNetDelta: -2,
        branchStockSum: null,
        suggestedQty: 0,
        reason: 'negative',
      },
      {
        id: 'p2',
        name: 'Oil',
        currentQty: 10,
        txNetDelta: 0,
        branchStockSum: 7,
        suggestedQty: 7,
        reason: 'branch-mismatch',
      },
    ]);
    expect(report.totalIssues).toBe(4);
  });
});

describe('plan limit checks', () => {
  it('enforces exact boundaries for free, pro, and business plans', () => {
    expect(canAddProduct('free', 49)).toBe(true);
    expect(canAddProduct('free', 50)).toBe(false);
    expect(canAddProduct('pro', 1000)).toBe(true);

    expect(canAddTransaction('free', 99)).toBe(true);
    expect(canAddTransaction('free', 100)).toBe(false);
    expect(canAddTransaction('business', 10_000)).toBe(true);

    expect(canInviteStaff('free', 0, 0)).toBe(false);
    expect(canInviteStaff('pro', 2, 0)).toBe(true);
    expect(canInviteStaff('pro', 2, 1)).toBe(false);
    expect(canInviteStaff('business', 50, 10)).toBe(true);

    expect(canAddBranch('free', 1)).toBe(false);
    expect(canAddBranch('pro', 1)).toBe(false);
    expect(canAddBranch('business', 3)).toBe(true);
  });
});
