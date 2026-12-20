import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  DocumentData,
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  increment,
  limit,
  orderBy,
  Query,
  query,
  QueryDocumentSnapshot,
  QuerySnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { PlanId } from '../config/plans';
import { formatCairoEndOfDayDate, formatCairoNoonDate, getCairoDayKey } from './dateCairo';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  computeSaleProfitPiasters,
  computeTradeTotalPiasters,
  getCancelBalanceDeltaPiasters,
  getTxStockDelta,
  normalizeTradeItems,
  ReconciliationReport,
} from './ledgerMath';
import { fromPiasters, roundMoney } from './money';
import { MAX_MONEY_AMOUNT, MAX_QUANTITY, normalizeDigits } from './numbers';
import { invalidateReportsCache } from './reportsApi';
import {
  LedgerTransaction,
  PaymentMethod,
  Product,
  Shop,
  StaffInvite,
  TransactionItem,
  TransactionType,
  UpgradeRequest,
} from '../types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clampMoney(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return roundMoney(Math.min(n, MAX_MONEY_AMOUNT));
}

function clampQty(value: number, allowNegative = false): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 0;
  return allowNegative
    ? Math.max(-MAX_QUANTITY, Math.min(n, MAX_QUANTITY))
    : Math.max(0, Math.min(n, MAX_QUANTITY));
}

interface DailySummaryDelta {
  sales?: number;
  purchases?: number;
  expenses?: number;
  profitGross?: number;
  cashCollected?: number;
  newCreditGiven?: number;
  cashPurchases?: number;
  creditPurchases?: number;
  paymentsReceived?: number;
  saleCount?: number;
}

function applyDailySummaryDelta(
  batch: ReturnType<typeof writeBatch>,
  shopId: string,
  dayKey: string,
  delta: DailySummaryDelta
): void {
  const ref = doc(db, 'shops', shopId, 'dailySummaries', dayKey);
  const payload: Record<string, unknown> = {
    dayKey,
    updatedAt: serverTimestamp(),
  };
  for (const [k, v] of Object.entries(delta)) {
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
      payload[k] = increment(k === 'saleCount' ? Math.round(v) : roundMoney(v));
    }
  }
  batch.set(ref, payload, { merge: true });
}

async function commitWithOfflineSupport(
  promise: Promise<void>,
  operationType: OperationType,
  path: string
): Promise<void> {
  const guarded = promise.catch((error) => {
    handleFirestoreError(error, operationType, path);
  });

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await Promise.race([guarded, new Promise((resolve) => setTimeout(resolve, 40))]);
    return;
  }
  await guarded;
}

export async function createShopForOwner(
  uid: string,
  shopName: string,
  ownerEmail?: string | null
): Promise<string> {
  const cleanName = shopName.trim().slice(0, 100);
  const path = `shops/${uid}`;
  const payload: Record<string, unknown> = {
    name: cleanName,
    city: '',
    currency: 'EGP',
    ownerId: uid,
    members: { [uid]: 'owner' },
    invitedEmails: [],
    plan: 'free',
    createdAt: serverTimestamp(),
  };
  if (ownerEmail && ownerEmail.trim()) {
    payload.memberEmails = { [uid]: ownerEmail.trim().toLowerCase() };
  }
  const batch = writeBatch(db);
  batch.set(doc(db, 'shops', uid), payload);
  batch.set(doc(db, 'shops', uid, 'counters', 'stats'), {
    productCount: 0,
    updatedAt: serverTimestamp(),
  });
  await commitWithOfflineSupport(batch.commit(), OperationType.CREATE, path);
  return uid;
}

export async function updateShopInfo(
  shopId: string,
  patch: { name?: string; city?: string; currency?: string }
): Promise<void> {
  const path = `shops/${shopId}`;
  const clean: Record<string, unknown> = {};
  if (patch.name !== undefined) clean.name = patch.name.trim().slice(0, 100);
  if (patch.city !== undefined) clean.city = patch.city.trim().slice(0, 80);
  if (patch.currency !== undefined) clean.currency = patch.currency.trim().slice(0, 20);

  await commitWithOfflineSupport(
    updateDoc(doc(db, 'shops', shopId), clean),
    OperationType.UPDATE,
    path
  );
}

async function getDocOfflineAware(ref: ReturnType<typeof doc>) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    try {
      return await getDocFromCache(ref);
    } catch {
      return null;
    }
  }
  return getDoc(ref);
}

export async function addProductDoc(
  shopId: string,
  input: {
    name: string;
    price: number;
    cost: number;
    quantity: number;
    lowStockThreshold: number;
    barcode?: string;
  },
  branchOptions?: {
    branchId: string;
    hasBranches: boolean;
    currentProductCount?: number;
  }
): Promise<string> {
  const colRef = collection(db, 'shops', shopId, 'products');
  const newRef = doc(colRef);
  const path = `shops/${shopId}/products/${newRef.id}`;
  const qtyVal = clampQty(input.quantity, false);
  const payload: Record<string, unknown> = {
    name: input.name.trim().slice(0, 120),
    price: clampMoney(input.price),
    cost: clampMoney(input.cost),
    quantity: qtyVal,
    lowStockThreshold: clampQty(input.lowStockThreshold, false),
    createdAt: serverTimestamp(),
  };
  if (input.barcode && input.barcode.trim()) {
    payload.barcode = normalizeDigits(input.barcode).trim().slice(0, 64);
  }
  if (branchOptions?.branchId) {
    payload.branchId = branchOptions.branchId;
  }

  const statsRef = doc(db, 'shops', shopId, 'counters', 'stats');
  const statsSnap = await getDocOfflineAware(statsRef).catch(() => null);
  const batch = writeBatch(db);
  batch.set(newRef, payload);

  if (statsSnap && statsSnap.exists()) {
    const existingCount = Number(statsSnap.data()?.productCount ?? 0);
    batch.update(statsRef, {
      productCount: Math.max(0, Math.round(existingCount)) + 1,
      updatedAt: serverTimestamp(),
    });
  } else {
    const bootstrapCount = Math.max(1, Math.round(branchOptions?.currentProductCount ?? 0) + 1);
    batch.set(statsRef, {
      productCount: bootstrapCount,
      updatedAt: serverTimestamp(),
    });
  }

  if (branchOptions?.hasBranches && branchOptions.branchId) {
    const stockRef = doc(
      db,
      'shops',
      shopId,
      'stock',
      `${branchOptions.branchId}__${newRef.id}`
    );
    batch.set(stockRef, {
      branchId: branchOptions.branchId,
      productId: newRef.id,
      quantity: qtyVal,
      updatedAt: serverTimestamp(),
    });
  }

  await commitWithOfflineSupport(batch.commit(), OperationType.CREATE, path);
  return newRef.id;
}

export async function updateProductDoc(
  shopId: string,
  productId: string,
  input: {
    name: string;
    price: number;
    cost: number;
    quantity: number;
    lowStockThreshold: number;
    barcode?: string;
  },
  branchOptions?: {
    branchId: string;
    hasBranches: boolean;
    prevBranchQty: number;
    stockRecordExists: boolean;
  }
): Promise<void> {
  const path = `shops/${shopId}/products/${productId}`;
  const newQty = clampQty(input.quantity, false);
  const cleanBarcode = input.barcode ? normalizeDigits(input.barcode).trim().slice(0, 64) : '';

  if (branchOptions?.hasBranches && branchOptions.branchId) {
    const delta = newQty - Math.round(branchOptions.prevBranchQty);
    const batch = writeBatch(db);
    const prodPayload: Record<string, unknown> = {
      name: input.name.trim().slice(0, 120),
      price: clampMoney(input.price),
      cost: clampMoney(input.cost),
      quantity: increment(delta),
      lowStockThreshold: clampQty(input.lowStockThreshold, false),
      barcode: cleanBarcode ? cleanBarcode : deleteField(),
    };
    batch.update(doc(db, 'shops', shopId, 'products', productId), prodPayload);

    const stockRef = doc(
      db,
      'shops',
      shopId,
      'stock',
      `${branchOptions.branchId}__${productId}`
    );
    if (branchOptions.stockRecordExists) {
      batch.update(stockRef, {
        quantity: newQty,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(stockRef, {
        branchId: branchOptions.branchId,
        productId,
        quantity: newQty,
        updatedAt: serverTimestamp(),
      });
    }
    await commitWithOfflineSupport(batch.commit(), OperationType.UPDATE, path);
    return;
  }

  const payload: Record<string, unknown> = {
    name: input.name.trim().slice(0, 120),
    price: clampMoney(input.price),
    cost: clampMoney(input.cost),
    quantity: newQty,
    lowStockThreshold: clampQty(input.lowStockThreshold, false),
    barcode: cleanBarcode ? cleanBarcode : deleteField(),
  };
  await commitWithOfflineSupport(
    updateDoc(doc(db, 'shops', shopId, 'products', productId), payload),
    OperationType.UPDATE,
    path
  );
}

export async function deleteProductDoc(
  shopId: string,
  productId: string,
  branchStockIds: string[] = []
): Promise<void> {
  const path = `shops/${shopId}/products/${productId}`;
  const statsRef = doc(db, 'shops', shopId, 'counters', 'stats');
  const statsSnap = await getDocOfflineAware(statsRef).catch(() => null);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'shops', shopId, 'products', productId));
  for (const stockId of branchStockIds.slice(0, 400)) {
    batch.delete(doc(db, 'shops', shopId, 'stock', stockId));
  }
  if (statsSnap && statsSnap.exists()) {
    const existingCount = Number(statsSnap.data()?.productCount ?? 0);
    if (existingCount > 0) {
      batch.update(statsRef, {
        productCount: Math.max(0, Math.round(existingCount) - 1),
        updatedAt: serverTimestamp(),
      });
    }
  }
  await commitWithOfflineSupport(batch.commit(), OperationType.DELETE, path);
}

export async function addPartyDoc(
  shopId: string,
  kind: 'customer' | 'supplier',
  input: { name: string; phone?: string }
): Promise<string> {
  const colName = kind === 'customer' ? 'customers' : 'suppliers';
  const newRef = doc(collection(db, 'shops', shopId, colName));
  const path = `shops/${shopId}/${colName}/${newRef.id}`;
  const payload: Record<string, unknown> = {
    name: input.name.trim().slice(0, 100),
    balance: 0,
  };
  if (input.phone && input.phone.trim()) {
    payload.phone = input.phone.trim().slice(0, 32);
  }
  await commitWithOfflineSupport(setDoc(newRef, payload), OperationType.CREATE, path);
  return newRef.id;
}

export async function commitTradeTransaction(params: {
  shopId: string;
  type: Extract<TransactionType, 'sale' | 'purchase'>;
  items: TransactionItem[];
  paymentMethod: PaymentMethod;
  partyId?: string;
  branchId?: string;
  hasBranches?: boolean;
  existingStockIds?: Set<string>;
  branchStockByProduct?: Record<string, number>;
  canUpdateCost?: boolean;
  txId?: string;
}): Promise<void> {
  const {
    shopId,
    type,
    items,
    paymentMethod,
    partyId,
    branchId = 'main',
    hasBranches = false,
    existingStockIds,
    branchStockByProduct,
    canUpdateCost = true,
    txId,
  } = params;

  const normalizedItems = normalizeTradeItems(items).map((it) => ({
    ...it,
    qty: clampQty(it.qty, false),
    price: clampMoney(it.price),
    cost: clampMoney(it.cost),
  })).filter((it) => it.qty > 0);
  if (normalizedItems.length === 0) return;

  const totalPiasters = computeTradeTotalPiasters(type, normalizedItems);
  const total = clampMoney(fromPiasters(totalPiasters));

  const batch = writeBatch(db);
  const txCol = collection(db, 'shops', shopId, 'transactions');
  const txRef = txId ? doc(txCol, txId) : doc(txCol);
  const txPayload: Record<string, unknown> = {
    type,
    items: normalizedItems,
    total,
    paymentMethod,
    branchId,
    cancelled: false,
    createdAt: serverTimestamp(),
  };
  if (partyId) {
    txPayload.partyId = partyId;
  }
  batch.set(txRef, txPayload);

  for (const item of normalizedItems) {
    const delta = type === 'sale' ? -item.qty : item.qty;
    const prodRef = doc(db, 'shops', shopId, 'products', item.productId);
    if (type === 'sale' || !canUpdateCost) {
      batch.update(prodRef, { quantity: increment(delta) });
    } else {
      batch.update(prodRef, {
        quantity: increment(delta),
        cost: item.cost,
      });
    }

    if (hasBranches && branchId) {
      const stockId = `${branchId}__${item.productId}`;
      const stockRef = doc(db, 'shops', shopId, 'stock', stockId);
      if (existingStockIds?.has(stockId)) {
        batch.update(stockRef, {
          quantity: increment(delta),
          updatedAt: serverTimestamp(),
        });
      } else {
        const currentQty = branchStockByProduct?.[item.productId] ?? 0;
        batch.set(stockRef, {
          branchId,
          productId: item.productId,
          quantity: currentQty + delta,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  if (partyId) {
    const partyCol = type === 'sale' ? 'customers' : 'suppliers';
    const partyRef = doc(db, 'shops', shopId, partyCol, partyId);
    if (paymentMethod === 'credit') {
      batch.update(partyRef, {
        balance: increment(total),
        lastTransactionAt: serverTimestamp(),
      });
    } else {
      batch.update(partyRef, {
        lastTransactionAt: serverTimestamp(),
      });
    }
  }

  const todayKey = getCairoDayKey(new Date());
  if (type === 'sale') {
    const grossProfit = fromPiasters(computeSaleProfitPiasters(normalizedItems));
    applyDailySummaryDelta(batch, shopId, todayKey, {
      sales: total,
      profitGross: grossProfit,
      saleCount: 1,
      ...(paymentMethod === 'cash' ? { cashCollected: total } : { newCreditGiven: total }),
    });
  } else {
    applyDailySummaryDelta(batch, shopId, todayKey, {
      purchases: total,
      ...(paymentMethod === 'cash' ? { cashPurchases: total } : { creditPurchases: total }),
    });
  }

  await commitWithOfflineSupport(
    batch.commit(),
    OperationType.WRITE,
    `shops/${shopId}/transactions`
  );
  invalidateReportsCache(shopId);
}

export async function commitPaymentTransaction(params: {
  shopId: string;
  partyKind: 'customer' | 'supplier';
  partyId: string;
  amount: number;
  note?: string;
  branchId?: string;
  txId?: string;
}): Promise<void> {
  const { shopId, partyKind, partyId, amount, note, branchId = 'main', txId } = params;
  const rounded = clampMoney(amount);
  if (rounded <= 0) return;

  const batch = writeBatch(db);
  const txCol = collection(db, 'shops', shopId, 'transactions');
  const txRef = txId ? doc(txCol, txId) : doc(txCol);
  const txPayload: Record<string, unknown> = {
    type: partyKind === 'customer' ? 'payment_in' : 'payment_out',
    items: [],
    total: rounded,
    paymentMethod: 'cash',
    partyId,
    branchId,
    cancelled: false,
    createdAt: serverTimestamp(),
  };
  if (note && note.trim()) {
    txPayload.note = note.trim().slice(0, 200);
  }
  batch.set(txRef, txPayload);

  const col = partyKind === 'customer' ? 'customers' : 'suppliers';
  const partyRef = doc(db, 'shops', shopId, col, partyId);
  batch.update(partyRef, {
    balance: increment(-rounded),
    lastTransactionAt: serverTimestamp(),
  });

  if (partyKind === 'customer') {
    applyDailySummaryDelta(batch, shopId, getCairoDayKey(new Date()), {
      paymentsReceived: rounded,
    });
  }

  await commitWithOfflineSupport(
    batch.commit(),
    OperationType.WRITE,
    `shops/${shopId}/${col}/${partyId}`
  );
  invalidateReportsCache(shopId);
}

export async function commitCancelTransaction(params: {
  shopId: string;
  tx: LedgerTransaction;
  existingProductIds: Set<string>;
  existingCustomerIds: Set<string>;
  existingSupplierIds: Set<string>;
  hasBranches?: boolean;
  existingStockIds?: Set<string>;
  defaultBranchId?: string;
}): Promise<void> {
  const {
    shopId,
    tx,
    existingProductIds,
    existingCustomerIds,
    existingSupplierIds,
    hasBranches = false,
    existingStockIds,
    defaultBranchId = 'main',
  } = params;
  if (tx.cancelled) return;

  const batch = writeBatch(db);
  const txRef = doc(db, 'shops', shopId, 'transactions', tx.id);
  batch.update(txRef, { cancelled: true });

  const balanceDelta = fromPiasters(getCancelBalanceDeltaPiasters(tx));
  const targetBranchId = tx.branchId || defaultBranchId;

  if (tx.type === 'sale' || tx.type === 'purchase') {
    for (const item of tx.items) {
      const stockDelta = getTxStockDelta(tx.type, item.qty, { reverse: true });
      if (stockDelta === 0) continue;
      if (existingProductIds.has(item.productId)) {
        batch.update(doc(db, 'shops', shopId, 'products', item.productId), {
          quantity: increment(stockDelta),
        });
      }
      const stockId = `${targetBranchId}__${item.productId}`;
      if (hasBranches && existingStockIds?.has(stockId)) {
        batch.update(doc(db, 'shops', shopId, 'stock', stockId), {
          quantity: increment(stockDelta),
          updatedAt: serverTimestamp(),
        });
      }
    }
    if (tx.paymentMethod === 'credit' && tx.partyId && balanceDelta !== 0) {
      const partyCol = tx.type === 'sale' ? 'customers' : 'suppliers';
      const exists =
        tx.type === 'sale'
          ? existingCustomerIds.has(tx.partyId)
          : existingSupplierIds.has(tx.partyId);
      if (exists) {
        batch.update(doc(db, 'shops', shopId, partyCol, tx.partyId), {
          balance: increment(balanceDelta),
        });
      }
    }
  } else if (
    tx.type === 'payment_in' &&
    tx.partyId &&
    balanceDelta !== 0 &&
    existingCustomerIds.has(tx.partyId)
  ) {
    batch.update(doc(db, 'shops', shopId, 'customers', tx.partyId), {
      balance: increment(balanceDelta),
    });
  } else if (
    tx.type === 'payment_out' &&
    tx.partyId &&
    balanceDelta !== 0 &&
    existingSupplierIds.has(tx.partyId)
  ) {
    batch.update(doc(db, 'shops', shopId, 'suppliers', tx.partyId), {
      balance: increment(balanceDelta),
    });
  }

  const txDayKey = getCairoDayKey(tx.createdAt);
  if (tx.type === 'sale') {
    const grossProfit = fromPiasters(computeSaleProfitPiasters(tx.items));
    applyDailySummaryDelta(batch, shopId, txDayKey, {
      sales: -tx.total,
      profitGross: -grossProfit,
      saleCount: -1,
      ...(tx.paymentMethod === 'cash'
        ? { cashCollected: -tx.total }
        : { newCreditGiven: -tx.total }),
    });
  } else if (tx.type === 'purchase') {
    applyDailySummaryDelta(batch, shopId, txDayKey, {
      purchases: -tx.total,
      ...(tx.paymentMethod === 'cash'
        ? { cashPurchases: -tx.total }
        : { creditPurchases: -tx.total }),
    });
  } else if (tx.type === 'payment_in') {
    applyDailySummaryDelta(batch, shopId, txDayKey, {
      paymentsReceived: -tx.total,
    });
  }

  await commitWithOfflineSupport(
    batch.commit(),
    OperationType.WRITE,
    `shops/${shopId}/transactions/${tx.id}`
  );
  invalidateReportsCache(shopId);
}

export async function addExpenseDoc(
  shopId: string,
  input: { name: string; amount: number; dateStr: string; branchId?: string }
): Promise<string> {
  const colRef = collection(db, 'shops', shopId, 'expenses');
  const newRef = doc(colRef);
  const path = `shops/${shopId}/expenses/${newRef.id}`;

  const cairoNoon = formatCairoNoonDate(input.dateStr);
  const clampedAmount = clampMoney(input.amount);

  const payload: Record<string, unknown> = {
    name: input.name.trim().slice(0, 120),
    amount: clampedAmount,
    date: Timestamp.fromDate(cairoNoon),
    createdAt: serverTimestamp(),
  };
  if (input.branchId) {
    payload.branchId = input.branchId;
  }

  const batch = writeBatch(db);
  batch.set(newRef, payload);
  applyDailySummaryDelta(batch, shopId, getCairoDayKey(cairoNoon), {
    expenses: clampedAmount,
  });

  await commitWithOfflineSupport(batch.commit(), OperationType.CREATE, path);
  invalidateReportsCache(shopId);
  return newRef.id;
}

export async function deleteExpenseDoc(
  shopId: string,
  expenseId: string,
  expenseMeta?: { amount: number; date?: { seconds: number } | null }
): Promise<void> {
  const path = `shops/${shopId}/expenses/${expenseId}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'shops', shopId, 'expenses', expenseId));
  if (expenseMeta && expenseMeta.amount > 0) {
    applyDailySummaryDelta(batch, shopId, getCairoDayKey(expenseMeta.date), {
      expenses: -clampMoney(expenseMeta.amount),
    });
  }
  await commitWithOfflineSupport(batch.commit(), OperationType.DELETE, path);
  invalidateReportsCache(shopId);
}

export async function addBranchDoc(params: {
  shopId: string;
  name: string;
  defaultBranchName: string;
  existingBranchesCount: number;
  products: Product[];
  existingStockIds: Set<string>;
}): Promise<string> {
  const {
    shopId,
    name,
    defaultBranchName,
    existingBranchesCount,
    products,
    existingStockIds,
  } = params;
  const cleanName = name.trim().slice(0, 80);
  const batch = writeBatch(db);

  const toSeed: Product[] = [];
  if (existingBranchesCount === 0) {
    const mainRef = doc(db, 'shops', shopId, 'branches', 'main');
    batch.set(mainRef, {
      name: defaultBranchName.slice(0, 80),
      isDefault: true,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'shops', shopId), {
      defaultBranchId: 'main',
    });
    for (const prod of products) {
      const stockId = `main__${prod.id}`;
      if (!existingStockIds.has(stockId)) {
        toSeed.push(prod);
      }
    }
    for (const prod of toSeed.slice(0, 440)) {
      const stockId = `main__${prod.id}`;
      batch.set(doc(db, 'shops', shopId, 'stock', stockId), {
        branchId: 'main',
        productId: prod.id,
        quantity: clampQty(prod.quantity, true),
        updatedAt: serverTimestamp(),
      });
    }
  }

  const newRef = doc(collection(db, 'shops', shopId, 'branches'));
  batch.set(newRef, {
    name: cleanName,
    isDefault: false,
    createdAt: serverTimestamp(),
  });

  await commitWithOfflineSupport(
    batch.commit(),
    OperationType.CREATE,
    `shops/${shopId}/branches/${newRef.id}`
  );

  // Chunk remaining stock seeding for shops with >440 products
  for (let i = 440; i < toSeed.length; i += 440) {
    const chunk = toSeed.slice(i, i + 440);
    const extraBatch = writeBatch(db);
    for (const prod of chunk) {
      const stockId = `main__${prod.id}`;
      extraBatch.set(doc(db, 'shops', shopId, 'stock', stockId), {
        branchId: 'main',
        productId: prod.id,
        quantity: clampQty(prod.quantity, true),
        updatedAt: serverTimestamp(),
      });
    }
    await commitWithOfflineSupport(
      extraBatch.commit(),
      OperationType.WRITE,
      `shops/${shopId}/stock`
    );
  }
  return newRef.id;
}

export async function inviteStaffByEmail(params: {
  shop: Shop;
  invitedByUid: string;
  email: string;
}): Promise<string> {
  const { shop, invitedByUid, email } = params;
  const cleanEmail = normalizeDigits(email).trim().toLowerCase().slice(0, 160);
  if (!EMAIL_RE.test(cleanEmail)) {
    throw new Error('INVALID_EMAIL');
  }
  const existingMemberEmails = Object.values(shop.memberEmails ?? {}).map((e) =>
    e.trim().toLowerCase()
  );
  const existingInvites = (shop.invitedEmails ?? []).map((e) => e.trim().toLowerCase());
  if (existingMemberEmails.includes(cleanEmail) || existingInvites.includes(cleanEmail)) {
    throw new Error('DUPLICATE_EMAIL');
  }
  const batch = writeBatch(db);
  const inviteRef = doc(collection(db, 'staffInvites'));
  batch.set(inviteRef, {
    shopId: shop.id,
    shopName: shop.name.slice(0, 100),
    email: cleanEmail,
    role: 'staff',
    invitedBy: invitedByUid,
    status: 'pending',
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'shops', shop.id), {
    invitedEmails: arrayUnion(cleanEmail),
  });
  await commitWithOfflineSupport(
    batch.commit(),
    OperationType.CREATE,
    `staffInvites/${inviteRef.id}`
  );
  return inviteRef.id;
}

export async function revokeStaffInvite(params: {
  shopId: string;
  inviteId: string;
  email: string;
}): Promise<void> {
  const { shopId, inviteId, email } = params;
  const batch = writeBatch(db);
  batch.update(doc(db, 'staffInvites', inviteId), { status: 'revoked' });
  batch.update(doc(db, 'shops', shopId), {
    invitedEmails: arrayRemove(email.trim().toLowerCase()),
  });
  await commitWithOfflineSupport(
    batch.commit(),
    OperationType.UPDATE,
    `staffInvites/${inviteId}`
  );
}

export async function removeStaffMember(params: {
  shop: Shop;
  staffUid: string;
}): Promise<void> {
  const { shop, staffUid } = params;
  if (staffUid === shop.ownerId) return;

  const nextMembers = { ...shop.members };
  delete nextMembers[staffUid];

  const nextMemberEmails = { ...(shop.memberEmails ?? {}) };
  delete nextMemberEmails[staffUid];

  await commitWithOfflineSupport(
    updateDoc(doc(db, 'shops', shop.id), {
      members: nextMembers,
      memberEmails: nextMemberEmails,
    }),
    OperationType.UPDATE,
    `shops/${shop.id}`
  );
}

export async function acceptStaffInvite(params: {
  invite: StaffInvite;
  uid: string;
  userEmail: string;
}): Promise<void> {
  const { invite, uid, userEmail } = params;
  const cleanEmail = userEmail.trim().toLowerCase();
  const batch = writeBatch(db);

  batch.update(doc(db, 'shops', invite.shopId), {
    [`members.${uid}`]: 'staff',
    [`memberEmails.${uid}`]: cleanEmail,
    invitedEmails: arrayRemove(invite.email.toLowerCase()),
  });
  batch.update(doc(db, 'staffInvites', invite.id), {
    status: 'accepted',
    acceptedByUid: uid,
  });

  await commitWithOfflineSupport(
    batch.commit(),
    OperationType.WRITE,
    `shops/${invite.shopId}`
  );
}

export async function submitUpgradeRequest(params: {
  shop: Shop;
  requestedPlan: Exclude<PlanId, 'free'>;
  name: string;
  phone: string;
  requestedByUid: string;
  userEmail?: string | null;
}): Promise<string> {
  const { shop, requestedPlan, name, phone, requestedByUid, userEmail } = params;
  // Deterministic doc ID (shop.id) prevents spamming duplicate pending upgrade requests
  const reqRef = doc(db, 'upgradeRequests', shop.id);
  const existingSnap = await getDocOfflineAware(reqRef).catch(() => null);
  if (existingSnap && existingSnap.exists()) {
    const currentStatus = existingSnap.data()?.status;
    if (currentStatus === 'pending') {
      throw new Error('PENDING_REQUEST_EXISTS');
    }
    const updatePayload: Record<string, unknown> = {
      shopName: shop.name.slice(0, 100),
      currentPlan: shop.plan,
      requestedPlan,
      name: name.trim().slice(0, 100),
      phone: phone.trim().slice(0, 32),
      status: 'pending',
      createdAt: serverTimestamp(),
    };
    if (userEmail) {
      updatePayload.userEmail = userEmail.trim().slice(0, 160);
    }
    await commitWithOfflineSupport(
      updateDoc(reqRef, updatePayload),
      OperationType.UPDATE,
      `upgradeRequests/${reqRef.id}`
    );
    return reqRef.id;
  }

  const payload: Record<string, unknown> = {
    shopId: shop.id,
    shopName: shop.name.slice(0, 100),
    currentPlan: shop.plan,
    requestedPlan,
    name: name.trim().slice(0, 100),
    phone: phone.trim().slice(0, 32),
    requestedByUid,
    status: 'pending',
    createdAt: serverTimestamp(),
  };
  if (userEmail) {
    payload.userEmail = userEmail.trim().slice(0, 160);
  }
  await commitWithOfflineSupport(
    setDoc(reqRef, payload),
    OperationType.CREATE,
    `upgradeRequests/${reqRef.id}`
  );
  return reqRef.id;
}

export async function fetchAllUpgradeRequestsAdmin(): Promise<UpgradeRequest[]> {
  const path = 'upgradeRequests';
  try {
    const snap = await getDocs(
      query(collection(db, 'upgradeRequests'), orderBy('createdAt', 'desc'), limit(200))
    );
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<UpgradeRequest, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAllShopsAdmin(): Promise<Shop[]> {
  const path = 'shops';
  try {
    const snap = await getDocs(
      query(collection(db, 'shops'), orderBy('createdAt', 'desc'), limit(200))
    );
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<Shop, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminUpdateShopPlan(params: {
  shopId: string;
  plan: PlanId;
  expiresAtDateStr?: string;
  requestId?: string;
}): Promise<void> {
  const { shopId, plan, expiresAtDateStr, requestId } = params;
  const batch = writeBatch(db);

  let planExpiresAtValue: Timestamp | null = null;
  if (expiresAtDateStr && expiresAtDateStr.trim()) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(expiresAtDateStr.trim())) {
      planExpiresAtValue = Timestamp.fromDate(
        formatCairoEndOfDayDate(expiresAtDateStr.trim())
      );
    }
  }

  batch.update(doc(db, 'shops', shopId), {
    plan,
    planExpiresAt: planExpiresAtValue,
  });

  if (requestId) {
    batch.update(doc(db, 'upgradeRequests', requestId), {
      status: 'approved',
      reviewedAt: serverTimestamp(),
    });
  }

  await commitWithOfflineSupport(
    batch.commit(),
    OperationType.WRITE,
    `shops/${shopId}`
  );
}

export async function adminRejectUpgradeRequest(requestId: string): Promise<void> {
  await commitWithOfflineSupport(
    updateDoc(doc(db, 'upgradeRequests', requestId), {
      status: 'rejected',
      reviewedAt: serverTimestamp(),
    }),
    OperationType.UPDATE,
    `upgradeRequests/${requestId}`
  );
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

export async function fetchPartyLedger(
  shopId: string,
  partyId: string
): Promise<LedgerTransaction[]> {
  const txCol = collection(db, 'shops', shopId, 'transactions');
  const path = `shops/${shopId}/transactions`;
  try {
    const qIndexed = query(
      txCol,
      where('partyId', '==', partyId),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocsOfflineAware(qIndexed);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<LedgerTransaction, 'id'>),
    }));
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const msg = (err as { message?: string })?.message ?? '';
    if (code === 'failed-precondition' || msg.includes('index')) {
      try {
        const snap = await getDocsOfflineAware(
          query(txCol, where('partyId', '==', partyId), limit(100))
        );
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerTransaction, 'id'>) }))
          .sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function fetchTransactionsPaginated(
  shopId: string,
  pageSize: number,
  maxPages: number
): Promise<LedgerTransaction[]> {
  const txCol = collection(db, 'shops', shopId, 'transactions');
  const path = `shops/${shopId}/transactions`;
  const results: LedgerTransaction[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  try {
    for (let page = 0; page < maxPages; page += 1) {
      const q = cursor
        ? query(txCol, orderBy('createdAt', 'desc'), startAfter(cursor), limit(pageSize))
        : query(txCol, orderBy('createdAt', 'desc'), limit(pageSize));
      const snap = await getDocsOfflineAware(q);
      if (snap.empty) break;
      for (const d of snap.docs) {
        results.push({
          id: d.id,
          ...(d.data() as Omit<LedgerTransaction, 'id'>),
        });
      }
      if (snap.docs.length < pageSize) break;
      cursor = snap.docs[snap.docs.length - 1];
    }
    return results;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchTransactionsForBackup(
  shopId: string
): Promise<LedgerTransaction[]> {
  return fetchTransactionsPaginated(shopId, 500, 4);
}

export async function fetchAllTransactionsForReconciliation(
  shopId: string
): Promise<LedgerTransaction[]> {
  return fetchTransactionsPaginated(shopId, 500, 10);
}

export async function applyReconciliationFixes(params: {
  shopId: string;
  report: ReconciliationReport;
}): Promise<number> {
  const { shopId, report } = params;
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  for (const diff of report.customerDiffs) {
    ops.push((batch) => {
      batch.update(doc(db, 'shops', shopId, 'customers', diff.id), {
        balance: roundMoney(diff.computedBalance),
      });
    });
  }
  for (const diff of report.supplierDiffs) {
    ops.push((batch) => {
      batch.update(doc(db, 'shops', shopId, 'suppliers', diff.id), {
        balance: roundMoney(diff.computedBalance),
      });
    });
  }
  for (const diff of report.productDiffs) {
    ops.push((batch) => {
      batch.update(doc(db, 'shops', shopId, 'products', diff.id), {
        quantity: clampQty(diff.suggestedQty, false),
      });
    });
  }

  for (let i = 0; i < ops.length; i += 440) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 440)) {
      op(batch);
    }
    await commitWithOfflineSupport(
      batch.commit(),
      OperationType.WRITE,
      `shops/${shopId}/reconcile`
    );
  }
  invalidateReportsCache(shopId);
  return ops.length;
}

export async function seedDemoShopData(shopId: string, lang: 'ar' | 'en'): Promise<void> {
  if (!import.meta.env.DEV) {
    return;
  }
  const batch = writeBatch(db);

  const demoProducts =
    lang === 'ar'
      ? [
          { name: 'زيت عباد الشمس 1 لتر', price: 75, cost: 62, quantity: 3, lowStockThreshold: 5, barcode: '6221001001' },
          { name: 'سكر أبيض 1 كجم', price: 42, cost: 35, quantity: 2, lowStockThreshold: 5, barcode: '6221001002' },
          { name: 'أرز مصري 1 كجم', price: 35, cost: 28, quantity: 28, lowStockThreshold: 5, barcode: '6221001003' },
          { name: 'شاي العروسة 250 جم', price: 65, cost: 54, quantity: 19, lowStockThreshold: 5, barcode: '6221001004' },
          { name: 'لبن جهينة 1 لتر', price: 48, cost: 40, quantity: 4, lowStockThreshold: 5, barcode: '6221001005' },
          { name: 'مكرونة الملكة 400 جم', price: 18, cost: 14, quantity: 4, lowStockThreshold: 5, barcode: '6221001006' },
          { name: 'سمن روابي 700 جم', price: 92, cost: 78, quantity: 14, lowStockThreshold: 5, barcode: '6221001007' },
          { name: 'جبنة عبور لاند 500 جم', price: 52, cost: 43, quantity: 22, lowStockThreshold: 5, barcode: '6221001008' },
          { name: 'دقيق الضحى 1 كجم', price: 28, cost: 22, quantity: 30, lowStockThreshold: 5, barcode: '6221001009' },
          { name: 'صلصة طماطم 320 جم', price: 32, cost: 25, quantity: 18, lowStockThreshold: 5, barcode: '6221001010' },
        ]
      : [
          { name: 'Sunflower Oil 1L', price: 75, cost: 62, quantity: 3, lowStockThreshold: 5, barcode: '6221001001' },
          { name: 'White Sugar 1kg', price: 42, cost: 35, quantity: 2, lowStockThreshold: 5, barcode: '6221001002' },
          { name: 'Egyptian Rice 1kg', price: 35, cost: 28, quantity: 28, lowStockThreshold: 5, barcode: '6221001003' },
          { name: 'Black Tea 250g', price: 65, cost: 54, quantity: 19, lowStockThreshold: 5, barcode: '6221001004' },
          { name: 'Full Cream Milk 1L', price: 48, cost: 40, quantity: 4, lowStockThreshold: 5, barcode: '6221001005' },
          { name: 'Pasta 400g', price: 18, cost: 14, quantity: 4, lowStockThreshold: 5, barcode: '6221001006' },
          { name: 'Cooking Ghee 700g', price: 92, cost: 78, quantity: 14, lowStockThreshold: 5, barcode: '6221001007' },
          { name: 'Feta Cheese 500g', price: 52, cost: 43, quantity: 22, lowStockThreshold: 5, barcode: '6221001008' },
          { name: 'Wheat Flour 1kg', price: 28, cost: 22, quantity: 30, lowStockThreshold: 5, barcode: '6221001009' },
          { name: 'Tomato Paste 320g', price: 32, cost: 25, quantity: 18, lowStockThreshold: 5, barcode: '6221001010' },
        ];

  const productRefs: string[] = [];
  for (const prod of demoProducts) {
    const id = await addProductDoc(shopId, prod);
    productRefs.push(id);
  }

  const demoCustomers =
    lang === 'ar'
      ? [
          { name: 'أ. محمود حسن', phone: '01012345678', balance: 130 },
          { name: 'مدام سعاد علي', phone: '01123456789', balance: 0 },
          { name: 'الحاج إبراهيم سعيد', phone: '01234567890', balance: 0 },
        ]
      : [
          { name: 'Mr. Mahmoud Hassan', phone: '01012345678', balance: 130 },
          { name: 'Mrs. Soad Ali', phone: '01123456789', balance: 0 },
          { name: 'Haj Ibrahim Saeed', phone: '01234567890', balance: 0 },
        ];

  const customerRefs = demoCustomers.map((c) => {
    const cRef = doc(collection(db, 'shops', shopId, 'customers'));
    batch.set(cRef, { ...c, lastTransactionAt: serverTimestamp() });
    return cRef.id;
  });

  const demoSuppliers =
    lang === 'ar'
      ? [
          { name: 'شركة الدلتا للتوزيع', phone: '01099887766', balance: 0 },
          { name: 'مخازن البركة للزيوت', phone: '01255443322', balance: 0 },
        ]
      : [
          { name: 'Delta Distribution Co.', phone: '01099887766', balance: 0 },
          { name: 'Al-Baraka Oils Depot', phone: '01255443322', balance: 0 },
        ];

  for (const sup of demoSuppliers) {
    const sRef = doc(collection(db, 'shops', shopId, 'suppliers'));
    batch.set(sRef, { ...sup, lastTransactionAt: serverTimestamp() });
  }

  const tx1 = doc(collection(db, 'shops', shopId, 'transactions'));
  batch.set(tx1, {
    type: 'sale',
    items: [
      { productId: productRefs[0], name: demoProducts[0].name, qty: 2, price: 75, cost: 62 },
      { productId: productRefs[2], name: demoProducts[2].name, qty: 2, price: 35, cost: 28 },
    ],
    total: 220,
    paymentMethod: 'cash',
    branchId: 'main',
    cancelled: false,
    createdAt: serverTimestamp(),
  });

  const tx2 = doc(collection(db, 'shops', shopId, 'transactions'));
  batch.set(tx2, {
    type: 'sale',
    items: [{ productId: productRefs[3], name: demoProducts[3].name, qty: 2, price: 65, cost: 54 }],
    total: 130,
    paymentMethod: 'credit',
    partyId: customerRefs[0],
    branchId: 'main',
    cancelled: false,
    createdAt: serverTimestamp(),
  });

  await commitWithOfflineSupport(
    batch.commit(),
    OperationType.WRITE,
    `shops/${shopId}/seed`
  );
  invalidateReportsCache(shopId);
}
