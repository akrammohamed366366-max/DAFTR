import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  getEffectivePlan,
  PLAN_LIMITS,
  PlanId,
  PlanLimits,
} from '../config/plans';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { isSameCairoMonth } from '../lib/dateCairo';
import { STORAGE_KEYS } from '../config/brand';
import { useAuth } from './AuthContext';
import {
  Branch,
  Expense,
  LedgerTransaction,
  MemberRole,
  Party,
  Product,
  Shop,
  StaffInvite,
  StockRecord,
} from '../types';

interface ShopContextValue {
  shop: Shop | null;
  shopLoading: boolean;
  userRole: MemberRole;
  isOwner: boolean;
  effectivePlan: PlanId;
  planLimits: PlanLimits;
  monthlyTxCount: number;
  products: Product[];
  customers: Party[];
  suppliers: Party[];
  transactions: LedgerTransaction[];
  expenses: Expense[];
  branches: Branch[];
  activeBranchId: string;
  setActiveBranchId: (branchId: string) => void;
  stockRecords: StockRecord[];
  existingStockIds: Set<string>;
  getBranchStock: (product: Product, branchId?: string) => number;
  branchStockByProduct: Record<string, number>;
  staffInvites: StaffInvite[];
  pendingUserInvites: StaffInvite[];
  isOnline: boolean;
  pendingWritesCount: number;
}

const ShopContext = createContext<ShopContextValue | null>(null);

function isCurrentMonthTs(ts?: { seconds: number } | null): boolean {
  return isSameCairoMonth(ts);
}

export const ShopProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, authReady, isEmailVerified } = useAuth();
  const uid = user?.uid ?? null;
  const userEmailLower = user?.email ? user.email.trim().toLowerCase() : null;

  const [shop, setShop] = useState<Shop | null>(null);
  const [shopLoading, setShopLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Party[]>([]);
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [stockRecords, setStockRecords] = useState<StockRecord[]>([]);
  const [staffInvites, setStaffInvites] = useState<StaffInvite[]>([]);
  const [pendingUserInvites, setPendingUserInvites] = useState<StaffInvite[]>([]);
  const [selectedBranchState, setSelectedBranchState] = useState<string>('');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingFlags, setPendingFlags] = useState({
    shop: 0,
    products: 0,
    customers: 0,
    suppliers: 0,
    transactions: 0,
    expenses: 0,
    branches: 0,
    stock: 0,
  });

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Listen to user's shop document (only after email is verified).
  // Resolution order avoids dynamic map-key list queries that Firestore query planners can reject:
  //   1) Direct doc get: shops/{uid} (fast O(1) path for owners created via createShopForOwner)
  //   2) Equality query: where('ownerId', '==', uid) (handles legacy owners with shopId != uid)
  //   3) Accepted staff invite lookup by verified email -> direct doc get: shops/{invite.shopId}
  useEffect(() => {
    if (!authReady) return;
    if (!uid || !isEmailVerified) {
      setShop(null);
      setProducts([]);
      setCustomers([]);
      setSuppliers([]);
      setTransactions([]);
      setExpenses([]);
      setBranches([]);
      setStockRecords([]);
      setStaffInvites([]);
      setPendingUserInvites([]);
      setPendingFlags({
        shop: 0,
        products: 0,
        customers: 0,
        suppliers: 0,
        transactions: 0,
        expenses: 0,
        branches: 0,
        stock: 0,
      });
      setShopLoading(false);
      return;
    }

    setShopLoading(true);
    let cancelled = false;
    let unsubOwnerQuery: (() => void) | null = null;
    let unsubStaffInviteQuery: (() => void) | null = null;
    let unsubStaffShopDoc: (() => void) | null = null;
    let boundStaffShopId: string | null = null;

    const cleanupFallbacks = () => {
      if (unsubOwnerQuery) {
        unsubOwnerQuery();
        unsubOwnerQuery = null;
      }
      if (unsubStaffInviteQuery) {
        unsubStaffInviteQuery();
        unsubStaffInviteQuery = null;
      }
      if (unsubStaffShopDoc) {
        unsubStaffShopDoc();
        unsubStaffShopDoc = null;
      }
      boundStaffShopId = null;
    };

    const startStaffInviteFallback = () => {
      if (cancelled || !userEmailLower) {
        setShop(null);
        setShopLoading(false);
        return;
      }
      if (unsubStaffInviteQuery) return;
      const inviteQuery = query(
        collection(db, 'staffInvites'),
        where('email', '==', userEmailLower),
        limit(10)
      );
      unsubStaffInviteQuery = onSnapshot(
        inviteQuery,
        (invSnap) => {
          if (cancelled) return;
          const allInvites = invSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StaffInvite, 'id'>),
          }));
          setPendingUserInvites(allInvites.filter((inv) => inv.status === 'pending'));
          const accepted = allInvites.find(
            (inv) => inv.status === 'accepted' && (!inv.acceptedByUid || inv.acceptedByUid === uid)
          );
          if (!accepted) {
            if (unsubStaffShopDoc) {
              unsubStaffShopDoc();
              unsubStaffShopDoc = null;
            }
            boundStaffShopId = null;
            setShop(null);
            setShopLoading(false);
            return;
          }
          if (boundStaffShopId === accepted.shopId) return;
          if (unsubStaffShopDoc) {
            unsubStaffShopDoc();
            unsubStaffShopDoc = null;
          }
          boundStaffShopId = accepted.shopId;
          unsubStaffShopDoc = onSnapshot(
            doc(db, 'shops', accepted.shopId),
            { includeMetadataChanges: true },
            (shopDoc) => {
              if (cancelled) return;
              if (shopDoc.exists()) {
                setShop({ id: shopDoc.id, ...(shopDoc.data() as Omit<Shop, 'id'>) });
                setPendingFlags((p) => ({
                  ...p,
                  shop: shopDoc.metadata.hasPendingWrites ? 1 : 0,
                }));
              } else {
                setShop(null);
              }
              setShopLoading(false);
            },
            () => {
              if (!cancelled) {
                setShop(null);
                setShopLoading(false);
              }
            }
          );
        },
        () => {
          if (!cancelled) {
            setShop(null);
            setShopLoading(false);
          }
        }
      );
    };

    const startOwnerQueryFallback = () => {
      if (cancelled || unsubOwnerQuery) return;
      const ownerQuery = query(
        collection(db, 'shops'),
        where('ownerId', '==', uid),
        limit(1)
      );
      unsubOwnerQuery = onSnapshot(
        ownerQuery,
        { includeMetadataChanges: true },
        (snapshot) => {
          if (cancelled) return;
          const firstDoc = snapshot.docs[0];
          if (firstDoc) {
            if (unsubStaffInviteQuery) {
              unsubStaffInviteQuery();
              unsubStaffInviteQuery = null;
            }
            if (unsubStaffShopDoc) {
              unsubStaffShopDoc();
              unsubStaffShopDoc = null;
            }
            boundStaffShopId = null;
            setPendingUserInvites([]);
            setShop({ id: firstDoc.id, ...(firstDoc.data() as Omit<Shop, 'id'>) });
            let pending = 0;
            for (const d of snapshot.docs) {
              if (d.metadata.hasPendingWrites) pending += 1;
            }
            if (pending === 0 && snapshot.metadata.hasPendingWrites) pending = 1;
            setPendingFlags((p) => ({ ...p, shop: pending }));
            setShopLoading(false);
          } else {
            startStaffInviteFallback();
          }
        },
        () => {
          if (!cancelled) {
            startStaffInviteFallback();
          }
        }
      );
    };

    const unsubDirectShop = onSnapshot(
      doc(db, 'shops', uid),
      { includeMetadataChanges: true },
      (docSnap) => {
        if (cancelled) return;
        if (docSnap.exists()) {
          cleanupFallbacks();
          setPendingUserInvites([]);
          setShop({ id: docSnap.id, ...(docSnap.data() as Omit<Shop, 'id'>) });
          setPendingFlags((p) => ({
            ...p,
            shop: docSnap.metadata.hasPendingWrites ? 1 : 0,
          }));
          setShopLoading(false);
        } else {
          startOwnerQueryFallback();
        }
      },
      (error) => {
        if (cancelled) return;
        const code = (error as { code?: string })?.code;
        if (code === 'permission-denied') {
          // Document may not exist yet (default-deny fires when resource is null on get)
          startOwnerQueryFallback();
          return;
        }
        setShopLoading(false);
        handleFirestoreError(error, OperationType.GET, `shops/${uid}`);
      }
    );

    return () => {
      cancelled = true;
      unsubDirectShop();
      cleanupFallbacks();
    };
  }, [authReady, uid, isEmailVerified, userEmailLower]);

  const shopId = shop?.id ?? null;

  const userRole: MemberRole = useMemo(() => {
    if (!shop || !uid) return 'owner';
    return shop.members?.[uid] === 'staff' ? 'staff' : 'owner';
  }, [shop, uid]);

  const isOwner = userRole === 'owner';

  // Listen to shop subcollections once shopId is resolved and email is verified
  useEffect(() => {
    if (!authReady || !uid || !isEmailVerified || !shopId) return;

    const productsPath = `shops/${shopId}/products`;
    const unsubProducts = onSnapshot(
      query(collection(db, 'shops', shopId, 'products'), orderBy('createdAt', 'desc'), limit(200)),
      { includeMetadataChanges: true },
      (snap) => {
        let pending = 0;
        const rows: Product[] = snap.docs.map((d) => {
          if (d.metadata.hasPendingWrites) pending += 1;
          return { id: d.id, ...(d.data() as Omit<Product, 'id'>) };
        });
        if (pending === 0 && snap.metadata.hasPendingWrites) pending = 1;
        setProducts(rows);
        setPendingFlags((p) => ({ ...p, products: pending }));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, productsPath)
    );

    const customersPath = `shops/${shopId}/customers`;
    const unsubCustomers = onSnapshot(
      query(collection(db, 'shops', shopId, 'customers'), limit(200)),
      { includeMetadataChanges: true },
      (snap) => {
        let pending = 0;
        const rows: Party[] = snap.docs.map((d) => {
          if (d.metadata.hasPendingWrites) pending += 1;
          return { id: d.id, ...(d.data() as Omit<Party, 'id'>) };
        });
        if (pending === 0 && snap.metadata.hasPendingWrites) pending = 1;
        setCustomers(rows);
        setPendingFlags((p) => ({ ...p, customers: pending }));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, customersPath)
    );

    const suppliersPath = `shops/${shopId}/suppliers`;
    const unsubSuppliers = onSnapshot(
      query(collection(db, 'shops', shopId, 'suppliers'), limit(200)),
      { includeMetadataChanges: true },
      (snap) => {
        let pending = 0;
        const rows: Party[] = snap.docs.map((d) => {
          if (d.metadata.hasPendingWrites) pending += 1;
          return { id: d.id, ...(d.data() as Omit<Party, 'id'>) };
        });
        if (pending === 0 && snap.metadata.hasPendingWrites) pending = 1;
        setSuppliers(rows);
        setPendingFlags((p) => ({ ...p, suppliers: pending }));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, suppliersPath)
    );

    const txPath = `shops/${shopId}/transactions`;
    const unsubTransactions = onSnapshot(
      query(collection(db, 'shops', shopId, 'transactions'), orderBy('createdAt', 'desc'), limit(150)),
      { includeMetadataChanges: true },
      (snap) => {
        let pending = 0;
        const rows: LedgerTransaction[] = snap.docs.map((d) => {
          if (d.metadata.hasPendingWrites) pending += 1;
          return { id: d.id, ...(d.data() as Omit<LedgerTransaction, 'id'>) };
        });
        if (pending === 0 && snap.metadata.hasPendingWrites) pending = 1;
        setTransactions(rows);
        setPendingFlags((p) => ({ ...p, transactions: pending }));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, txPath)
    );

    const expPath = `shops/${shopId}/expenses`;
    const unsubExpenses = onSnapshot(
      query(collection(db, 'shops', shopId, 'expenses'), orderBy('createdAt', 'desc'), limit(50)),
      { includeMetadataChanges: true },
      (snap) => {
        let pending = 0;
        const rows: Expense[] = snap.docs.map((d) => {
          if (d.metadata.hasPendingWrites) pending += 1;
          return { id: d.id, ...(d.data() as Omit<Expense, 'id'>) };
        });
        if (pending === 0 && snap.metadata.hasPendingWrites) pending = 1;
        setExpenses(rows);
        setPendingFlags((p) => ({ ...p, expenses: pending }));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, expPath)
    );

    const branchPath = `shops/${shopId}/branches`;
    const unsubBranches = onSnapshot(
      query(collection(db, 'shops', shopId, 'branches'), orderBy('createdAt', 'asc'), limit(30)),
      { includeMetadataChanges: true },
      (snap) => {
        let pending = 0;
        const rows: Branch[] = snap.docs.map((d) => {
          if (d.metadata.hasPendingWrites) pending += 1;
          return { id: d.id, ...(d.data() as Omit<Branch, 'id'>) };
        });
        if (pending === 0 && snap.metadata.hasPendingWrites) pending = 1;
        setBranches(rows);
        setPendingFlags((p) => ({ ...p, branches: pending }));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, branchPath)
    );

    const stockPath = `shops/${shopId}/stock`;
    const unsubStock = onSnapshot(
      query(collection(db, 'shops', shopId, 'stock'), limit(500)),
      { includeMetadataChanges: true },
      (snap) => {
        let pending = 0;
        const rows: StockRecord[] = snap.docs.map((d) => {
          if (d.metadata.hasPendingWrites) pending += 1;
          return { id: d.id, ...(d.data() as Omit<StockRecord, 'id'>) };
        });
        if (pending === 0 && snap.metadata.hasPendingWrites) pending = 1;
        setStockRecords(rows);
        setPendingFlags((p) => ({ ...p, stock: pending }));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, stockPath)
    );

    return () => {
      unsubProducts();
      unsubCustomers();
      unsubSuppliers();
      unsubTransactions();
      unsubExpenses();
      unsubBranches();
      unsubStock();
    };
  }, [authReady, uid, isEmailVerified, shopId]);

  // Listen to owner's sent staff invites
  useEffect(() => {
    if (!authReady || !uid || !isEmailVerified || !shopId || !isOwner) {
      setStaffInvites([]);
      return;
    }
    const qInvites = query(
      collection(db, 'staffInvites'),
      where('invitedBy', '==', uid),
      limit(50)
    );
    const unsub = onSnapshot(
      qInvites,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<StaffInvite, 'id'>) }))
          .filter((inv) => inv.shopId === shopId && inv.status === 'pending');
        setStaffInvites(rows);
      },
      () => {
        setStaffInvites([]);
      }
    );
    return unsub;
  }, [authReady, uid, isEmailVerified, shopId, isOwner]);

  // Restore stored active branch for this shop
  useEffect(() => {
    if (!shopId) {
      setSelectedBranchState('');
      return;
    }
    try {
      const saved = localStorage.getItem(`${STORAGE_KEYS.activeBranchPrefix}${shopId}`) ?? '';
      setSelectedBranchState(saved);
    } catch {
      setSelectedBranchState('');
    }
  }, [shopId]);

  const activeBranchId = useMemo(() => {
    if (branches.length === 0) return shop?.defaultBranchId || 'main';
    if (selectedBranchState && branches.some((b) => b.id === selectedBranchState)) {
      return selectedBranchState;
    }
    const defaultMatch = branches.find((b) => b.id === shop?.defaultBranchId || b.isDefault);
    return defaultMatch?.id ?? branches[0].id;
  }, [branches, selectedBranchState, shop?.defaultBranchId]);

  const setActiveBranchId = useCallback(
    (branchId: string) => {
      setSelectedBranchState(branchId);
      if (shopId) {
        try {
          localStorage.setItem(`${STORAGE_KEYS.activeBranchPrefix}${shopId}`, branchId);
        } catch {
          // Ignore storage error
        }
      }
    },
    [shopId]
  );

  const effectivePlan = useMemo(
    () => getEffectivePlan(shop?.plan, shop?.planExpiresAt),
    [shop?.plan, shop?.planExpiresAt]
  );

  const planLimits = useMemo(() => PLAN_LIMITS[effectivePlan], [effectivePlan]);

  const monthlyTxCount = useMemo(
    () =>
      transactions.filter((tx) => !tx.cancelled && isCurrentMonthTs(tx.createdAt)).length,
    [transactions]
  );

  const stockLookup = useMemo(() => {
    const map = new Map<string, number>();
    const ids = new Set<string>();
    for (const rec of stockRecords) {
      const key = `${rec.branchId}__${rec.productId}`;
      map.set(key, rec.quantity);
      ids.add(rec.id);
    }
    return { map, ids };
  }, [stockRecords]);

  const defaultBranchKey = shop?.defaultBranchId || branches[0]?.id || 'main';

  const getBranchStock = useCallback(
    (product: Product, branchId?: string): number => {
      const targetBranch = branchId || activeBranchId;
      if (branches.length <= 1) {
        const stored = stockLookup.map.get(`${targetBranch}__${product.id}`);
        return stored !== undefined ? stored : product.quantity;
      }
      const stored = stockLookup.map.get(`${targetBranch}__${product.id}`);
      if (stored !== undefined) return stored;
      return targetBranch === defaultBranchKey ? product.quantity : 0;
    },
    [activeBranchId, branches.length, defaultBranchKey, stockLookup.map]
  );

  const branchStockByProduct = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of products) {
      map[p.id] = getBranchStock(p, activeBranchId);
    }
    return map;
  }, [products, getBranchStock, activeBranchId]);

  const pendingWritesCount =
    pendingFlags.shop +
    pendingFlags.products +
    pendingFlags.customers +
    pendingFlags.suppliers +
    pendingFlags.transactions +
    pendingFlags.expenses +
    pendingFlags.branches +
    pendingFlags.stock;

  const value = useMemo<ShopContextValue>(
    () => ({
      shop,
      shopLoading,
      userRole,
      isOwner,
      effectivePlan,
      planLimits,
      monthlyTxCount,
      products,
      customers,
      suppliers,
      transactions,
      expenses,
      branches,
      activeBranchId,
      setActiveBranchId,
      stockRecords,
      existingStockIds: stockLookup.ids,
      getBranchStock,
      branchStockByProduct,
      staffInvites,
      pendingUserInvites,
      isOnline,
      pendingWritesCount,
    }),
    [
      shop,
      shopLoading,
      userRole,
      isOwner,
      effectivePlan,
      planLimits,
      monthlyTxCount,
      products,
      customers,
      suppliers,
      transactions,
      expenses,
      branches,
      activeBranchId,
      setActiveBranchId,
      stockRecords,
      stockLookup.ids,
      getBranchStock,
      branchStockByProduct,
      staffInvites,
      pendingUserInvites,
      isOnline,
      pendingWritesCount,
    ]
  );

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
};

export function useShop(): ShopContextValue {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error('useShop must be used inside ShopProvider');
  return ctx;
}
