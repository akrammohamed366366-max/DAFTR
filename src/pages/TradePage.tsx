import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import {
  DebouncedSearchInput,
  DebouncedSearchInputHandle,
} from '../components/DebouncedSearchInput';
import { BackIcon, BarcodeIcon, MinusIcon, PlusIcon } from '../components/Icons';
import { UpgradeInlineBanner } from '../components/UpgradeInlineBanner';
import { VirtualList } from '../components/VirtualList';
import { useShop } from '../context/ShopContext';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { useT } from '../i18n';
import { addPartyDoc, addProductDoc, commitTradeTransaction } from '../lib/ledgerApi';
import { fromPiasters, toPiasters } from '../lib/money';
import {
  generateIdempotentId,
  normalizeDigits,
  normalizePhoneInput,
  parseMoneyInput,
  parseQuantityInput,
  sanitizeNumericInput,
} from '../lib/numbers';
import { Party, PaymentMethod, Product } from '../types';

interface TradePageProps {
  mode: 'sale' | 'purchase';
}

const TradeProductRow = memo<{
  product: Product;
  branchQty: number;
  mode: 'sale' | 'purchase';
  canEditCost: boolean;
  qty: number;
  unitCostInput: string;
  currency: string;
  stockLabel: string;
  exceedsLabel?: string;
  unitCostLabel: string;
  onAdjust: (id: string, delta: number) => void;
  onCostChange: (id: string, rawCost: string) => void;
  formatNum: (n: number) => string;
}>(({
  product,
  branchQty,
  mode,
  canEditCost,
  qty,
  unitCostInput,
  currency,
  stockLabel,
  exceedsLabel,
  unitCostLabel,
  onAdjust,
  onCostChange,
  formatNum,
}) => {
  const numericCost = canEditCost
    ? parseMoneyInput(unitCostInput)
    : product.cost;
  const displayPrice = mode === 'sale' ? product.price : numericCost;
  const exceedsStock = mode === 'sale' && qty > branchQty;

  return (
    <div className="px-3 py-2 flex flex-col gap-1.5 min-h-[56px]">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onAdjust(product.id, 1)}
          className="flex-1 flex flex-col text-start min-w-0 py-1 min-h-[44px] justify-center"
        >
          <span className="font-title text-[15px] font-semibold text-light-on-surface break-words line-clamp-2">
            {product.name}
          </span>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-label text-[12px] font-medium text-light-on-surface-variant tabular-nums">
            {(mode === 'sale' || canEditCost) && (
              <>
                <span>
                  {formatNum(displayPrice)} {currency}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className={exceedsStock ? 'text-danger' : ''}>{stockLabel}</span>
          </div>
          {exceedsStock && exceedsLabel && (
            <span className="font-label text-[12px] font-medium text-danger tabular-nums">
              {exceedsLabel}
            </span>
          )}
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onAdjust(product.id, -1)}
            aria-label="-"
            className="w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface flex items-center justify-center"
          >
            <MinusIcon className="w-[18px] h-[18px]" />
          </button>
          <span className="w-8 text-center font-headline text-[15px] font-semibold text-light-on-surface tabular-nums">
            {formatNum(qty)}
          </span>
          <button
            type="button"
            onClick={() => onAdjust(product.id, 1)}
            aria-label="+"
            className="w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface flex items-center justify-center"
          >
            <PlusIcon className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>

      {mode === 'purchase' && canEditCost && qty > 0 && (
        <label className="flex items-center justify-between gap-2 pt-1 border-t border-light-outline-variant">
          <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {unitCostLabel}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={unitCostInput}
            onChange={(e) => onCostChange(product.id, sanitizeNumericInput(e.target.value, true))}
            className="w-28 min-h-[44px] px-2 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px] text-end tabular-nums"
          />
        </label>
      )}
    </div>
  );
});

const PartyPickerRow = memo<{
  party: Party;
  selected: boolean;
  currency: string;
  onSelect: (id: string) => void;
  formatNum: (n: number) => string;
}>(({ party, selected, currency, onSelect, formatNum }) => (
  <button
    type="button"
    onClick={() => onSelect(party.id)}
    className={`w-full px-3 py-2 text-start flex items-center justify-between gap-2 min-h-[44px] ${
      selected
        ? 'bg-light-primary text-light-on-primary'
        : 'bg-light-surface text-light-on-surface hover:bg-light-surface-container-low'
    }`}
  >
    <span className="font-body text-[14px] truncate">{party.name}</span>
    <span
      className={`font-label text-[12px] font-semibold tabular-nums shrink-0 ${
        selected ? 'text-light-on-primary' : 'text-light-on-surface-variant'
      }`}
    >
      {formatNum(party.balance)} {currency}
    </span>
  </button>
));

const TradePage: React.FC<TradePageProps> = ({ mode }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t, formatNum } = useT();
  const {
    shop,
    isOwner,
    planLimits,
    monthlyTxCount,
    products,
    customers,
    suppliers,
    branches,
    activeBranchId,
    existingStockIds,
    branchStockByProduct,
  } = useShop();

  const prefillProductId = mode === 'purchase' ? searchParams.get('productId') ?? '' : '';
  const { supported: scannerSupported, scanning, scan } = useBarcodeScanner();

  const searchRef = useRef<DebouncedSearchInputHandle | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    prefillProductId ? { [prefillProductId]: 1 } : {}
  );
  const [unitCosts, setUnitCosts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!prefillProductId) return;
    setQuantities((prev) =>
      prev[prefillProductId] ? prev : { ...prev, [prefillProductId]: 1 }
    );
  }, [prefillProductId]);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [partyId, setPartyId] = useState('');
  const [cashSupplierOpen, setCashSupplierOpen] = useState(false);

  // Party search & inline add
  const [debouncedPartySearch, setDebouncedPartySearch] = useState('');
  const [showAddParty, setShowAddParty] = useState(false);
  const [newPartyName, setNewPartyName] = useState('');
  const [newPartyPhone, setNewPartyPhone] = useState('');
  const [addingParty, setAddingParty] = useState(false);

  // Inline new product on /purchase (owner only)
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdCost, setNewProdCost] = useState('');
  const [newProdQty, setNewProdQty] = useState('1');
  const [addingProduct, setAddingProduct] = useState(false);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const submittingRef = useRef(false);
  const addingPartyRef = useRef(false);
  const addingProductRef = useRef(false);
  const draftTxIdRef = useRef<string>(generateIdempotentId());

  const handleScanBarcode = async () => {
    const code = await scan();
    if (!code) return;
    if (searchRef.current) {
      searchRef.current.setValue(code);
    } else {
      setDebouncedSearch(code);
    }
  };

  const txLimitReached =
    planLimits.maxMonthlyTransactions !== null &&
    monthlyTxCount >= planLimits.maxMonthlyTransactions;
  const productLimitReached =
    planLimits.maxProducts !== null && products.length >= planLimits.maxProducts;

  const parties = mode === 'sale' ? customers : suppliers;

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === partyId),
    [parties, partyId]
  );

  const deferredSearch = useDeferredValue(debouncedSearch);

  const filteredProducts = useMemo(() => {
    const q = normalizeDigits(deferredSearch).trim().toLowerCase();
    const list = !q
      ? products
      : products.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            (p.barcode && normalizeDigits(p.barcode).toLowerCase().includes(q))
        );
    if (!prefillProductId) return list;
    const idx = list.findIndex((p) => p.id === prefillProductId);
    if (idx <= 0) return list;
    return [list[idx], ...list.slice(0, idx), ...list.slice(idx + 1)];
  }, [products, deferredSearch, prefillProductId]);

  const filteredParties = useMemo(() => {
    const q = normalizeDigits(debouncedPartySearch).trim().toLowerCase();
    if (!q) return parties;
    return parties.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.phone && normalizeDigits(p.phone).toLowerCase().includes(q))
    );
  }, [parties, debouncedPartySearch]);

  const total = useMemo(() => {
    const totalPiasters = products.reduce((sum, p) => {
      const qty = quantities[p.id] || 0;
      if (qty <= 0) return sum;
      const rawCost = unitCosts[p.id];
      const unit =
        mode === 'sale'
          ? p.price
          : isOwner && rawCost !== undefined
          ? parseMoneyInput(rawCost)
          : p.cost;
      return sum + toPiasters(unit) * qty;
    }, 0);
    return fromPiasters(totalPiasters);
  }, [products, quantities, unitCosts, mode, isOwner]);

  const hasSelectedItems = useMemo(
    () => products.some((p) => (quantities[p.id] || 0) > 0),
    [products, quantities]
  );

  const handleAdjust = useCallback((id: string, delta: number) => {
    setQuantities((prev) => ({
      ...prev,
      [id]: Math.max(0, (prev[id] || 0) + delta),
    }));
  }, []);

  const handleCostChange = useCallback((id: string, rawCost: string) => {
    setUnitCosts((prev) => ({
      ...prev,
      [id]: rawCost,
    }));
  }, []);

  const handleSelectParty = useCallback(
    (id: string) => {
      setPartyId((prev) => (prev === id && paymentMethod === 'cash' ? '' : id));
    },
    [paymentMethod]
  );

  const handleAddParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !newPartyName.trim() || addingPartyRef.current) return;
    addingPartyRef.current = true;
    setAddingParty(true);
    setErrorMsg('');
    try {
      const createdId = await addPartyDoc(
        shop.id,
        mode === 'sale' ? 'customer' : 'supplier',
        { name: newPartyName, phone: normalizePhoneInput(newPartyPhone) }
      );
      setPartyId(createdId);
      setNewPartyName('');
      setNewPartyPhone('');
      setShowAddParty(false);
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      addingPartyRef.current = false;
      setAddingParty(false);
    }
  };

  const handleAddInlineProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !isOwner || productLimitReached || !newProdName.trim() || addingProductRef.current) {
      return;
    }
    addingProductRef.current = true;
    setAddingProduct(true);
    setErrorMsg('');
    try {
      const costVal = parseMoneyInput(newProdCost);
      const priceVal = parseMoneyInput(newProdPrice);
      const qtyVal = parseQuantityInput(newProdQty, { min: 0 });
      const newId = await addProductDoc(
        shop.id,
        {
          name: newProdName,
          price: priceVal,
          cost: costVal,
          quantity: 0,
          lowStockThreshold: 5,
        },
        {
          branchId: activeBranchId,
          hasBranches: branches.length > 0,
          currentProductCount: products.length,
        }
      );
      if (qtyVal > 0) {
        setQuantities((prev) => ({ ...prev, [newId]: qtyVal }));
        setUnitCosts((prev) => ({ ...prev, [newId]: String(costVal) }));
      }
      setNewProdName('');
      setNewProdPrice('');
      setNewProdCost('');
      setNewProdQty('1');
      setShowAddProduct(false);
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      addingProductRef.current = false;
      setAddingProduct(false);
    }
  };

  const creditRequiresParty = paymentMethod === 'credit' && !partyId;
  const canSave = !saving && !txLimitReached && hasSelectedItems && !creditRequiresParty;

  const handleSave = async () => {
    if (!shop || !canSave || submittingRef.current) return;
    const items = products
      .filter((p) => (quantities[p.id] || 0) > 0)
      .map((p) => {
        const rawCost = unitCosts[p.id];
        const purchaseCost =
          isOwner && rawCost !== undefined ? parseMoneyInput(rawCost) : p.cost;
        return {
          productId: p.id,
          name: p.name,
          qty: quantities[p.id],
          price: p.price,
          cost: mode === 'purchase' ? purchaseCost : p.cost,
        };
      });
    if (items.length === 0) return;

    const effectivePartyId =
      mode === 'sale' && paymentMethod === 'cash' ? undefined : partyId || undefined;

    submittingRef.current = true;
    setSaving(true);
    setErrorMsg('');
    const txId = draftTxIdRef.current;
    try {
      await commitTradeTransaction({
        shopId: shop.id,
        type: mode,
        items,
        paymentMethod,
        partyId: effectivePartyId,
        branchId: activeBranchId,
        hasBranches: branches.length > 0,
        existingStockIds,
        branchStockByProduct,
        canUpdateCost: isOwner,
        txId,
      });
      draftTxIdRef.current = generateIdempotentId();
      navigate('/', {
        replace: true,
        state: {
          confirmation:
            mode === 'sale' ? t.home.saleSavedNotice : t.home.purchaseSavedNotice,
          ...(mode === 'sale'
            ? {
                receiptSale: {
                  shopName: shop.name,
                  items,
                  total,
                  paymentMethod,
                  partyName: effectivePartyId ? selectedParty?.name : undefined,
                  timestampMs: Date.now(),
                },
              }
            : {}),
        },
      });
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const backButton = (
    <Link
      to="/"
      aria-label={t.sell.back}
      className="inline-flex items-center justify-center w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface shrink-0"
    >
      <BackIcon className="w-[20px] h-[20px]" />
    </Link>
  );

  const showPartyPicker =
    paymentMethod === 'credit' || (mode === 'purchase' && cashSupplierOpen);

  return (
    <AppShell
      title={mode === 'sale' ? t.sell.title : t.sell.purchaseTitle}
      subtitle={t.sell.localSave}
      leadingAction={backButton}
      hideBottomNav
    >
      {txLimitReached && (
        <UpgradeInlineBanner message={t.plans.txLimitReached} targetPlan="pro" />
      )}

      {errorMsg && (
        <p
          role="alert"
          className="border border-light-outline-variant rounded-md bg-danger-container px-3 py-2 font-label text-[13px] font-semibold text-danger"
        >
          {errorMsg}
        </p>
      )}

      {/* Search Field (+ Barcode Scan on Sell, + Inline Add Product on Purchase) */}
      <div className="flex items-center gap-2">
        <DebouncedSearchInput
          ref={searchRef}
          onDebouncedChange={setDebouncedSearch}
          placeholder={t.sell.searchPlaceholder}
        />

        {mode === 'sale' && scannerSupported && (
          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScanBarcode()}
            aria-label={t.sell.scanBarcode}
            className="w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface flex items-center justify-center shrink-0 disabled:opacity-40"
          >
            <BarcodeIcon className="w-[20px] h-[20px]" />
          </button>
        )}

        {mode === 'purchase' && isOwner && (
          <button
            type="button"
            disabled={productLimitReached}
            onClick={() => setShowAddProduct((v) => !v)}
            aria-label={t.sell.addProductInline}
            className="w-11 h-11 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface flex items-center justify-center shrink-0 disabled:opacity-40"
          >
            <PlusIcon className="w-[20px] h-[20px]" />
          </button>
        )}
      </div>

      {mode === 'purchase' && isOwner && productLimitReached && (
        <UpgradeInlineBanner message={t.plans.productsLimitReached} targetPlan="pro" />
      )}

      {/* Inline Add New Product on /purchase (owner only) */}
      {mode === 'purchase' && isOwner && showAddProduct && !productLimitReached && (
        <form
          onSubmit={(e) => void handleAddInlineProduct(e)}
          className="border border-light-outline-variant rounded-md bg-light-surface-container-low p-3 flex flex-col gap-2"
        >
          <span className="font-label text-[12px] font-semibold text-light-on-surface">
            {t.sell.addProductInline}
          </span>
          <input
            type="text"
            required
            maxLength={120}
            aria-label={t.products.namePlaceholder}
            value={newProdName}
            onChange={(e) => setNewProdName(e.target.value)}
            placeholder={t.products.namePlaceholder}
            className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px]"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              inputMode="decimal"
              required
              aria-label={t.products.pricePlaceholder}
              value={newProdPrice}
              onChange={(e) => setNewProdPrice(sanitizeNumericInput(e.target.value, true))}
              placeholder={t.products.pricePlaceholder}
              className="w-full min-h-[44px] px-2 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[13px] tabular-nums"
            />
            <input
              type="text"
              inputMode="decimal"
              required
              aria-label={t.products.costPlaceholder}
              value={newProdCost}
              onChange={(e) => setNewProdCost(sanitizeNumericInput(e.target.value, true))}
              placeholder={t.products.costPlaceholder}
              className="w-full min-h-[44px] px-2 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[13px] tabular-nums"
            />
            <input
              type="text"
              inputMode="numeric"
              required
              aria-label={t.products.qtyPlaceholder}
              value={newProdQty}
              onChange={(e) => setNewProdQty(sanitizeNumericInput(e.target.value, false))}
              placeholder={t.products.qtyPlaceholder}
              className="w-full min-h-[44px] px-2 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[13px] tabular-nums"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={addingProduct}
              className="flex-1 min-h-[44px] rounded-md bg-light-primary text-light-on-primary text-[14px] font-semibold disabled:opacity-50"
            >
              {t.sell.addPartyBtn}
            </button>
            <button
              type="button"
              onClick={() => setShowAddProduct(false)}
              className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-[14px]"
            >
              {t.sell.cancelBtn}
            </button>
          </div>
        </form>
      )}

      {/* Compact Optional Supplier Selector Bar on Cash Purchase */}
      {mode === 'purchase' && paymentMethod === 'cash' && (
        <div className="border border-light-outline-variant rounded-md bg-light-surface-container-low px-3 py-1 flex items-center justify-between gap-2 min-h-[44px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-label text-[12px] font-medium text-light-on-surface-variant shrink-0">
              {t.sell.optionalSupplier}:
            </span>
            <span className="font-body text-[13px] font-medium text-light-on-surface truncate">
              {selectedParty ? selectedParty.name : t.sell.noParty}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCashSupplierOpen((v) => !v)}
            className="min-h-[44px] px-2 font-label text-[12px] font-semibold text-light-primary shrink-0 hover:underline"
          >
            {cashSupplierOpen ? t.sell.cancelBtn : t.sell.change}
          </button>
        </div>
      )}

      {/* Customer / Supplier Picker */}
      {showPartyPicker && (
        <section
          aria-label={mode === 'sale' ? t.sell.selectCustomer : t.sell.selectSupplier}
          className="border border-light-outline-variant rounded-md bg-light-surface-container-low p-3 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-[12px] font-semibold text-light-on-surface">
              {mode === 'sale'
                ? t.sell.selectCustomer
                : paymentMethod === 'credit'
                ? t.sell.selectSupplier
                : t.sell.optionalSupplier}
            </span>
            <button
              type="button"
              onClick={() => setShowAddParty((v) => !v)}
              className="min-h-[44px] px-1 font-label text-[12px] font-semibold text-light-primary hover:underline"
            >
              {mode === 'sale' ? t.sell.addNewCustomer : t.sell.addNewSupplier}
            </button>
          </div>

          {showAddParty && (
            <form
              onSubmit={(e) => void handleAddParty(e)}
              className="flex flex-col gap-2 border border-light-outline-variant rounded-md bg-light-surface p-2"
            >
              <input
                type="text"
                required
                maxLength={100}
                aria-label={t.sell.partyNamePlaceholder}
                value={newPartyName}
                onChange={(e) => setNewPartyName(e.target.value)}
                placeholder={t.sell.partyNamePlaceholder}
                className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px]"
              />
              <input
                type="tel"
                maxLength={32}
                aria-label={t.sell.partyPhonePlaceholder}
                value={newPartyPhone}
                onChange={(e) => setNewPartyPhone(normalizePhoneInput(e.target.value))}
                placeholder={t.sell.partyPhonePlaceholder}
                className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px] tabular-nums"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={addingParty}
                  className="flex-1 min-h-[44px] rounded-md bg-light-primary text-light-on-primary text-[14px] font-semibold disabled:opacity-50"
                >
                  {t.sell.addPartyBtn}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddParty(false)}
                  className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-[14px]"
                >
                  {t.sell.cancelBtn}
                </button>
              </div>
            </form>
          )}

          <DebouncedSearchInput
            onDebouncedChange={setDebouncedPartySearch}
            placeholder={t.sell.searchPartyPlaceholder}
            compact
          />

          <div className="max-h-40 overflow-y-auto border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
            {filteredParties.length === 0 ? (
              <p className="px-3 py-3 text-center text-[13px] text-light-on-surface-variant">
                {t.sell.noPartiesMatch}
              </p>
            ) : (
              filteredParties.map((party) => (
                <PartyPickerRow
                  key={party.id}
                  party={party}
                  selected={partyId === party.id}
                  currency={t.currency}
                  onSelect={handleSelectParty}
                  formatNum={formatNum}
                />
              ))
            )}
          </div>
        </section>
      )}

      {/* Compact Product List with +/- Quantity */}
      <section aria-label={t.products.title}>
        <div className="border border-light-outline-variant rounded-md overflow-hidden bg-light-surface">
          {filteredProducts.length === 0 ? (
            <p className="px-3 py-6 text-center text-[14px] text-light-on-surface-variant">
              {t.sell.emptyProducts}
            </p>
          ) : (
            <VirtualList
              items={filteredProducts}
              rowHeight={64}
              maxHeight={520}
              threshold={200}
              className="divide-y divide-light-outline-variant"
              getKey={(product) => product.id}
              renderItem={(product) => {
                const branchQty = branchStockByProduct[product.id] ?? product.quantity;
                return (
                  <TradeProductRow
                    product={product}
                    branchQty={branchQty}
                    mode={mode}
                    canEditCost={isOwner}
                    qty={quantities[product.id] || 0}
                    unitCostInput={unitCosts[product.id] ?? String(product.cost)}
                    currency={t.currency}
                    stockLabel={t.sell.stockLabel.replace('{stock}', formatNum(branchQty))}
                    exceedsLabel={t.sell.exceedsStock.replace('{stock}', formatNum(branchQty))}
                    unitCostLabel={t.sell.unitCostLabel}
                    onAdjust={handleAdjust}
                    onCostChange={handleCostChange}
                    formatNum={formatNum}
                  />
                );
              }}
            />
          )}
        </div>
      </section>

      {/* Pinned Bottom Total, Cash/Credit Toggle, Save Button */}
      <footer className="fixed bottom-[var(--kb-offset,0px)] inset-x-0 z-30 max-w-md md:max-w-2xl mx-auto bg-light-surface border-t border-light-outline-variant p-3 flex flex-col gap-2">
        {creditRequiresParty && (
          <p className="font-label text-[12px] font-medium text-danger">
            {mode === 'sale' ? t.sell.customerRequiredHint : t.sell.supplierRequiredHint}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label={t.sell.cash}
            className="grid grid-cols-2 border border-light-outline-variant rounded-md overflow-hidden shrink-0"
          >
            <button
              role="tab"
              aria-selected={paymentMethod === 'cash'}
              type="button"
              onClick={() => setPaymentMethod('cash')}
              className={`min-h-[44px] px-4 font-label text-[14px] font-semibold ${
                paymentMethod === 'cash'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface-container-low text-light-on-surface'
              }`}
            >
              {t.sell.cash}
            </button>
            <button
              role="tab"
              aria-selected={paymentMethod === 'credit'}
              type="button"
              onClick={() => setPaymentMethod('credit')}
              className={`min-h-[44px] px-4 font-label text-[14px] font-semibold ${
                paymentMethod === 'credit'
                  ? 'bg-danger text-on-danger'
                  : 'bg-light-surface-container-low text-light-on-surface'
              }`}
            >
              {t.sell.credit}
            </button>
          </div>

          {(mode === 'sale' || isOwner) && (
            <div className="flex items-baseline gap-1 min-w-0 ms-auto">
              <span className="font-label text-[12px] font-medium text-light-on-surface-variant shrink-0">
                {t.sell.total}
              </span>
              <span className="font-headline text-[20px] sm:text-[22px] leading-[26px] sm:leading-[28px] font-bold text-light-on-surface tabular-nums break-all">
                {formatNum(total)} {t.currency}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={!canSave}
          onClick={() => void handleSave()}
          className="w-full min-h-12 rounded-md bg-light-primary text-light-on-primary font-label flex items-center justify-center disabled:opacity-50"
        >
          <span className="font-title text-[15px] font-semibold">
            {saving ? t.sell.saving : t.sell.save}
          </span>
        </button>
      </footer>
    </AppShell>
  );
};

export default TradePage;
