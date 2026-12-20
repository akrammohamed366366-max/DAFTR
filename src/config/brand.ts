/**
 * Single source of truth for application brand identity and storage/cache naming.
 */
export const BRAND = {
  displayName: 'دفتر DAFTR',
  slug: 'daftr',
  appId: 'com.daftr.app',
  storagePrefix: 'daftr-',
  cacheId: 'daftr-v1',
  migrationFlagKey: 'daftr-migrated-v1',
  expectedFirebaseProjectId: 'daftr-123',
  descriptionAr: 'دفتر DAFTR لإدارة المبيعات والمخزون والديون اليومية — يعمل بدون إنترنت.',
  descriptionEn: 'دفتر DAFTR — Offline-first sales, inventory, and debt ledger.',
} as const;

export const STORAGE_KEYS = {
  lang: `${BRAND.storagePrefix}lang`,
  receiptEnabled: `${BRAND.storagePrefix}receipt-enabled`,
  pendingShopPrefix: `${BRAND.storagePrefix}pending-shop-`,
  activeBranchPrefix: `${BRAND.storagePrefix}active-branch-`,
  lowStockNotifiedPrefix: `${BRAND.storagePrefix}low-stock-notified-`,
} as const;
