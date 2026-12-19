import React, { memo, useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { AppShell } from '../components/AppShell';
import {
  DebouncedSearchInput,
  DebouncedSearchInputHandle,
} from '../components/DebouncedSearchInput';
import { BarcodeIcon, CloseIcon, PlusIcon } from '../components/Icons';
import { UpgradeInlineBanner } from '../components/UpgradeInlineBanner';
import { VirtualList } from '../components/VirtualList';
import { useShop } from '../context/ShopContext';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { useT } from '../i18n';
import { addProductDoc, deleteProductDoc, updateProductDoc } from '../lib/ledgerApi';
import { fromPiasters, toPiasters } from '../lib/money';
import {
  normalizeDigits,
  parseMoneyInput,
  parseQuantityInput,
  sanitizeNumericInput,
} from '../lib/numbers';
import { Product } from '../types';

const ProductTableRow = memo<{
  product: Product;
  qty: number;
  currency: string;
  canEdit: boolean;
  onEdit: (product: Product) => void;
  formatNum: (n: number) => string;
}>(({ product, qty, currency, canEdit, onEdit, formatNum }) => {
  const isLow = qty <= product.lowStockThreshold;
  return (
    <tr
      onClick={canEdit ? () => onEdit(product) : undefined}
      className={canEdit ? 'cursor-pointer hover:bg-light-surface-container-low' : ''}
    >
      <td className="px-3 py-3 font-body text-[14px] text-light-on-surface text-start break-words max-w-[180px]">
        {product.name}
      </td>
      <td
        className={`px-2 py-3 font-headline text-[15px] font-semibold text-center tabular-nums ${
          isLow ? 'text-danger' : 'text-light-on-surface'
        }`}
      >
        {formatNum(qty)}
      </td>
      <td className="px-3 py-3 font-label text-[14px] font-semibold text-light-on-surface text-end tabular-nums">
        {formatNum(product.price)} {currency}
      </td>
    </tr>
  );
});

const ProductsPage: React.FC = () => {
  const { t, formatNum } = useT();
  const {
    shop,
    isOwner,
    planLimits,
    products,
    branches,
    activeBranchId,
    existingStockIds,
    branchStockByProduct,
    getBranchStock,
  } = useShop();

  const { supported: scannerSupported, scanning, scan } = useBarcodeScanner();
  const searchRef = useRef<DebouncedSearchInputHandle | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const handleScanBarcode = async () => {
    const code = await scan();
    if (!code) return;
    if (searchRef.current) {
      searchRef.current.setValue(code);
    } else {
      setDebouncedSearch(code);
    }
  };

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [cost, setCost] = useState('');
  const [quantity, setQuantity] = useState('');
  const [threshold, setThreshold] = useState('5');
  const [barcode, setBarcode] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const submittingRef = useRef(false);

  const productLimitReached =
    planLimits.maxProducts !== null && products.length >= planLimits.maxProducts;

  const totalStockValue = useMemo(() => {
    const piasters = products.reduce(
      (sum, p) => sum + Math.round(toPiasters(p.cost) * getBranchStock(p)),
      0
    );
    return fromPiasters(piasters);
  }, [products, getBranchStock]);

  const deferredSearch = useDeferredValue(debouncedSearch);

  const filtered = useMemo(() => {
    const q = normalizeDigits(deferredSearch).trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.barcode && normalizeDigits(p.barcode).toLowerCase().includes(q))
    );
  }, [products, deferredSearch]);

  const openAddSheet = useCallback(() => {
    if (!isOwner || productLimitReached) return;
    setEditingId(null);
    setConfirmingDelete(false);
    setErrorMsg('');
    setName('');
    setPrice('');
    setCost('');
    setQuantity('');
    setThreshold('5');
    setBarcode('');
    setSheetOpen(true);
  }, [isOwner, productLimitReached]);

  const openEditSheet = useCallback(
    (product: Product) => {
      if (!isOwner) return;
      setEditingId(product.id);
      setConfirmingDelete(false);
      setErrorMsg('');
      setName(product.name);
      setPrice(String(product.price));
      setCost(String(product.cost));
      setQuantity(String(getBranchStock(product)));
      setThreshold(String(product.lowStockThreshold));
      setBarcode(product.barcode ?? '');
      setSheetOpen(true);
    },
    [isOwner, getBranchStock]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !isOwner || !name.trim() || submittingRef.current) return;
    if (!editingId && productLimitReached) return;

    submittingRef.current = true;
    setSaving(true);
    setErrorMsg('');
    try {
      const payload = {
        name,
        price: parseMoneyInput(price),
        cost: parseMoneyInput(cost),
        quantity: parseQuantityInput(quantity, { min: 0 }),
        lowStockThreshold:
          threshold.trim() === '' ? 5 : parseQuantityInput(threshold, { min: 0 }),
        barcode: normalizeDigits(barcode).trim() || undefined,
      };
      if (editingId) {
        const target = products.find((p) => p.id === editingId);
        const prevBranchQty = target ? getBranchStock(target) : 0;
        const stockId = `${activeBranchId}__${editingId}`;
        await updateProductDoc(shop.id, editingId, payload, {
          branchId: activeBranchId,
          hasBranches: branches.length > 0,
          prevBranchQty,
          stockRecordExists: existingStockIds.has(stockId),
        });
      } else {
        await addProductDoc(shop.id, payload, {
          branchId: activeBranchId,
          hasBranches: branches.length > 0,
          currentProductCount: products.length,
        });
      }
      setSheetOpen(false);
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!shop || !isOwner || !editingId || submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    setErrorMsg('');
    try {
      const suffix = `__${editingId}`;
      const relatedStockIds = Array.from(existingStockIds).filter((id) =>
        id.endsWith(suffix)
      );
      await deleteProductDoc(shop.id, editingId, relatedStockIds);
      setSheetOpen(false);
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <AppShell
      title={t.products.title}
      subtitle={`${formatNum(products.length)} ${t.products.countUnit}`}
    >
      {/* Total Stock Value plain line under header (hidden for staff because it derives from cost) */}
      {isOwner ? (
        <div className="flex items-center justify-between border-b border-light-outline-variant pb-2">
          <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.products.stockValueLabel}
          </span>
          <span className="font-headline text-[14px] font-bold text-light-on-surface tabular-nums">
            {formatNum(totalStockValue)} {t.currency}
          </span>
        </div>
      ) : (
        <div className="border-b border-light-outline-variant pb-2 font-label text-[12px] text-light-on-surface-variant">
          {t.products.staffReadOnlyHint}
        </div>
      )}

      {productLimitReached && (
        <UpgradeInlineBanner message={t.plans.productsLimitReached} targetPlan="pro" />
      )}

      {/* Search + Barcode Scan (when supported) + "+" Add Button (owner only) */}
      <div className="flex items-center gap-2">
        <DebouncedSearchInput
          ref={searchRef}
          onDebouncedChange={setDebouncedSearch}
          placeholder={t.products.searchPlaceholder}
        />

        {scannerSupported && (
          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScanBarcode()}
            aria-label={t.products.scanBarcode}
            className="w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface flex items-center justify-center shrink-0 disabled:opacity-40"
          >
            <BarcodeIcon className="w-[20px] h-[20px]" />
          </button>
        )}

        {isOwner && (
          <button
            type="button"
            disabled={productLimitReached}
            onClick={openAddSheet}
            aria-label={t.products.add}
            className="w-11 h-11 rounded-md bg-light-primary text-light-on-primary flex items-center justify-center shrink-0 disabled:opacity-40"
          >
            <PlusIcon className="w-[22px] h-[22px]" />
          </button>
        )}
      </div>

      {/* Simple Product Table (Name, Quantity, Price) */}
      <section
        aria-label={t.products.title}
        className="border border-light-outline-variant rounded-md overflow-hidden bg-light-surface"
      >
        {filtered.length <= 200 ? (
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                <th className="px-3 py-2 font-label text-[12px] font-medium text-light-on-surface-variant text-start">
                  {t.products.colItem}
                </th>
                <th className="px-2 py-2 font-label text-[12px] font-medium text-light-on-surface-variant text-center">
                  {t.products.colQty}
                </th>
                <th className="px-3 py-2 font-label text-[12px] font-medium text-light-on-surface-variant text-end">
                  {t.products.colPrice}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="px-3 py-6 text-center font-body text-[14px] text-light-on-surface-variant"
                  >
                    {t.products.empty}
                  </td>
                </tr>
              ) : (
                filtered.map((product) => (
                  <ProductTableRow
                    key={product.id}
                    product={product}
                    qty={branchStockByProduct[product.id] ?? product.quantity}
                    currency={t.currency}
                    canEdit={isOwner}
                    onEdit={openEditSheet}
                    formatNum={formatNum}
                  />
                ))
              )}
            </tbody>
          </table>
        ) : (
          <>
            <div className="grid grid-cols-[1fr_72px_100px] items-center bg-light-surface-container-low border-b border-light-outline-variant font-label text-[12px] font-medium text-light-on-surface-variant">
              <div className="px-3 py-2 text-start">{t.products.colItem}</div>
              <div className="px-2 py-2 text-center">{t.products.colQty}</div>
              <div className="px-3 py-2 text-end">{t.products.colPrice}</div>
            </div>
            <VirtualList
              items={filtered}
              rowHeight={48}
              maxHeight={520}
              threshold={200}
              className="divide-y divide-light-outline-variant"
              getKey={(product) => product.id}
              renderItem={(product) => {
                const qty = branchStockByProduct[product.id] ?? product.quantity;
                const isLow = qty <= product.lowStockThreshold;
                return (
                  <div
                    role={isOwner ? 'button' : undefined}
                    tabIndex={isOwner ? 0 : undefined}
                    onClick={isOwner ? () => openEditSheet(product) : undefined}
                    onKeyDown={
                      isOwner
                        ? (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openEditSheet(product);
                            }
                          }
                        : undefined
                    }
                    className={`grid grid-cols-[1fr_72px_100px] items-center min-h-[48px] ${
                      isOwner ? 'cursor-pointer hover:bg-light-surface-container-low' : ''
                    }`}
                  >
                    <div className="px-3 py-2 font-body text-[14px] text-light-on-surface text-start truncate">
                      {product.name}
                    </div>
                    <div
                      className={`px-2 py-2 font-headline text-[15px] font-semibold text-center tabular-nums ${
                        isLow ? 'text-danger' : 'text-light-on-surface'
                      }`}
                    >
                      {formatNum(qty)}
                    </div>
                    <div className="px-3 py-2 font-label text-[14px] font-semibold text-light-on-surface text-end tabular-nums">
                      {formatNum(product.price)} {t.currency}
                    </div>
                  </div>
                );
              }}
            />
          </>
        )}
      </section>

      {/* Simple Flat Bottom Sheet Form (Owner only) */}
      {sheetOpen && isOwner && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? t.products.edit : t.products.add}
            className="w-full max-w-md md:max-w-2xl max-h-[90dvh] overflow-y-auto bg-light-surface border-t border-light-outline-variant rounded-t-md p-3 pb-[calc(12px+var(--kb-offset,0px))] flex flex-col gap-2"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-title text-[15px] font-semibold text-light-on-surface">
                {editingId ? t.products.edit : t.products.add}
              </h2>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label={t.products.close}
                className="w-11 h-11 flex items-center justify-center text-light-on-surface-variant"
              >
                <CloseIcon className="w-[20px] h-[20px]" />
              </button>
            </div>

            {errorMsg && (
              <p
                role="alert"
                className="border border-light-outline-variant rounded-md bg-danger-container px-3 py-2 font-label text-[12px] font-semibold text-danger"
              >
                {errorMsg}
              </p>
            )}

            <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-2">
              <input
                type="text"
                required
                maxLength={120}
                aria-label={t.products.namePlaceholder}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t.products.namePlaceholder}
                className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface font-body text-[14px]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  aria-label={t.products.pricePlaceholder}
                  value={price}
                  onChange={(e) => setPrice(sanitizeNumericInput(e.target.value, true))}
                  placeholder={t.products.pricePlaceholder}
                  className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface font-body text-[14px] tabular-nums"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={t.products.costPlaceholder}
                  value={cost}
                  onChange={(e) => setCost(sanitizeNumericInput(e.target.value, true))}
                  placeholder={t.products.costPlaceholder}
                  className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface font-body text-[14px] tabular-nums"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  aria-label={t.products.qtyPlaceholder}
                  value={quantity}
                  onChange={(e) => setQuantity(sanitizeNumericInput(e.target.value, false))}
                  placeholder={t.products.qtyPlaceholder}
                  className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface font-body text-[14px] tabular-nums"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={t.products.thresholdPlaceholder}
                  value={threshold}
                  onChange={(e) => setThreshold(sanitizeNumericInput(e.target.value, false))}
                  placeholder={t.products.thresholdPlaceholder}
                  className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface font-body text-[14px] tabular-nums"
                />
              </div>
              <input
                type="text"
                maxLength={64}
                aria-label={t.products.barcodePlaceholder}
                value={barcode}
                onChange={(e) => setBarcode(normalizeDigits(e.target.value))}
                placeholder={t.products.barcodePlaceholder}
                className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface font-body text-[14px] tabular-nums"
              />
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] rounded-md bg-light-primary text-light-on-primary font-label text-[14px] font-semibold disabled:opacity-50"
              >
                {t.products.save}
              </button>
            </form>

            {editingId && (
              <div className="pt-1 border-t border-light-outline-variant">
                {!confirmingDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(true)}
                    className="w-full min-h-[44px] rounded-md border border-light-outline-variant bg-light-surface text-danger font-label text-[14px] font-semibold"
                  >
                    {t.products.delete}
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-danger-container border border-light-outline-variant rounded-md px-3 py-2">
                    <span className="font-label text-[13px] font-medium text-danger">
                      {t.products.confirmDeleteText}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDelete()}
                        className="min-h-[44px] px-3 rounded-md bg-danger text-on-danger text-[13px] font-semibold disabled:opacity-50"
                      >
                        {t.products.confirmDeleteBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDelete(false)}
                        className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-[13px]"
                      >
                        {t.products.cancelDeleteBtn}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
};

export default ProductsPage;
