import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { UpgradeInlineBanner } from '../components/UpgradeInlineBanner';
import {
  isPlanExpired,
  PlanId,
  SUPPORT_WHATSAPP_NUMBER,
} from '../config/plans';
import { useAuth } from '../context/AuthContext';
import { usePWA } from '../context/PWAContext';
import { useShop } from '../context/ShopContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useT } from '../i18n';
import { getCairoDayKey } from '../lib/dateCairo';
import { exportBackupFiles } from '../lib/exportBackup';
import {
  addBranchDoc,
  applyReconciliationFixes,
  fetchAllTransactionsForReconciliation,
  fetchTransactionsForBackup,
  inviteStaffByEmail,
  removeStaffMember,
  revokeStaffInvite,
  submitUpgradeRequest,
  updateShopInfo,
} from '../lib/ledgerApi';
import {
  computeReconciliationReport,
  ReconciliationReport,
} from '../lib/ledgerMath';
import { normalizePhoneInput } from '../lib/numbers';

function formatExpiryDate(ts?: { seconds: number } | null): string {
  if (!ts || typeof ts.seconds !== 'number') return '';
  return getCairoDayKey(new Date(ts.seconds * 1000));
}

const SettingsPage: React.FC = () => {
  const { t, lang, setLang, formatNum } = useT();
  const { user, logout } = useAuth();
  const { offlineReady, receiptPrintEnabled, setReceiptPrintEnabled } = usePWA();
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const {
    shop,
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
    stockRecords,
    existingStockIds,
    staffInvites,
    pendingWritesCount,
  } = useShop();

  const [searchParams, setSearchParams] = useSearchParams();
  const upgradeSectionRef = useRef<HTMLElement | null>(null);

  const [editingShop, setEditingShop] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [cityInput, setCityInput] = useState('');
  const [savingShop, setSavingShop] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [seededMessage, setSeededMessage] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState(false);

  // Upgrade request state
  const [showUpgradeForm, setShowUpgradeForm] = useState(false);
  const [reqName, setReqName] = useState('');
  const [reqPhone, setReqPhone] = useState('');
  const [reqPlan, setReqPlan] = useState<'pro' | 'business'>('pro');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [submittedReqDetails, setSubmittedReqDetails] = useState<{
    name: string;
    phone: string;
    plan: 'pro' | 'business';
  } | null>(null);
  const [upgradeError, setUpgradeError] = useState('');

  // Staff invite state
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitingStaff, setInvitingStaff] = useState(false);
  const [inviteNotice, setInviteNotice] = useState('');
  const [staffError, setStaffError] = useState('');

  // Branch creation state
  const [branchName, setBranchName] = useState('');
  const [addingBranch, setAddingBranch] = useState(false);
  const [branchError, setBranchError] = useState('');

  // Reconciliation state (Owner only)
  const [reconciling, setReconciling] = useState(false);
  const [applyingReconcile, setApplyingReconcile] = useState(false);
  const [reconcileReport, setReconcileReport] = useState<ReconciliationReport | null>(null);
  const [reconcileNotice, setReconcileNotice] = useState('');
  const [reconcileError, setReconcileError] = useState('');
  const [shopError, setShopError] = useState('');
  const [clearLocalOnSignOut, setClearLocalOnSignOut] = useState(false);
  const [confirmLogoutPending, setConfirmLogoutPending] = useState(false);

  // Synchronous double-tap guards
  const savingShopRef = useRef(false);
  const submittingReqRef = useRef(false);
  const invitingStaffRef = useRef(false);
  const addingBranchRef = useRef(false);
  const exportingRef = useRef(false);
  const reconcilingRef = useRef(false);
  const applyingReconcileRef = useRef(false);

  const upgradeParam = searchParams.get('upgrade');
  useEffect(() => {
    if (!upgradeParam || !isOwner) return;
    if (upgradeParam === 'business') {
      setReqPlan('business');
    } else {
      setReqPlan('pro');
    }
    setShowUpgradeForm(true);
    setSubmittedReqDetails(null);
    const timer = setTimeout(() => {
      upgradeSectionRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
    }, 50);
    return () => clearTimeout(timer);
  }, [upgradeParam, isOwner]);

  const openUpgradeForm = (targetPlan: 'pro' | 'business') => {
    setReqPlan(targetPlan);
    setShowUpgradeForm(true);
    setSubmittedReqDetails(null);
    setUpgradeError('');
    setSearchParams({ upgrade: targetPlan }, { replace: true });
    setTimeout(() => {
      upgradeSectionRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
    }, 50);
  };

  const planDisplayName = (plan: PlanId): string => {
    if (plan === 'business') return t.settings.planBusiness;
    if (plan === 'pro') return t.settings.planPro;
    return t.settings.planFree;
  };

  const rawPlan: PlanId =
    shop?.plan === 'pro' || shop?.plan === 'business' ? shop.plan : 'free';
  const expired = rawPlan !== 'free' && isPlanExpired(shop?.planExpiresAt);
  const expiryDateStr = formatExpiryDate(shop?.planExpiresAt);

  const memberEntries = useMemo(() => {
    if (!shop?.members) return [];
    return Object.entries(shop.members).sort(([, aRole], [, bRole]) => {
      if (aRole === 'owner' && bRole !== 'owner') return -1;
      if (aRole !== 'owner' && bRole === 'owner') return 1;
      return 0;
    });
  }, [shop?.members]);

  const activeStaffCount = useMemo(
    () => memberEntries.filter(([, role]) => role === 'staff').length,
    [memberEntries]
  );

  const totalStaffReserved = activeStaffCount + staffInvites.length;
  const staffLimitReached =
    planLimits.maxStaff !== null && totalStaffReserved >= planLimits.maxStaff;

  const startEdit = () => {
    setNameInput(shop?.name ?? '');
    setCityInput(shop?.city ?? '');
    setShopError('');
    setEditingShop(true);
  };

  const handleSaveShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !nameInput.trim() || !isOwner || savingShopRef.current) return;
    savingShopRef.current = true;
    setSavingShop(true);
    setShopError('');
    try {
      await updateShopInfo(shop.id, {
        name: nameInput,
        city: cityInput,
      });
      setEditingShop(false);
    } catch {
      setShopError(t.error.errorSaveFailed);
    } finally {
      savingShopRef.current = false;
      setSavingShop(false);
    }
  };

  const handleSubmitUpgrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !user || !reqName.trim() || !reqPhone.trim() || submittingReqRef.current) return;
    const cleanPhone = normalizePhoneInput(reqPhone);
    submittingReqRef.current = true;
    setSubmittingReq(true);
    setUpgradeError('');
    try {
      await submitUpgradeRequest({
        shop,
        requestedPlan: reqPlan,
        name: reqName,
        phone: cleanPhone,
        requestedByUid: user.uid,
        userEmail: user.email,
      });
      setSubmittedReqDetails({
        name: reqName.trim(),
        phone: cleanPhone,
        plan: reqPlan,
      });
      setShowUpgradeForm(false);
    } catch (err) {
      if (err instanceof Error && err.message === 'PENDING_REQUEST_EXISTS') {
        setUpgradeError(t.settings.pendingUpgradeExists);
      } else {
        setUpgradeError(t.error.errorSaveFailed);
      }
    } finally {
      submittingReqRef.current = false;
      setSubmittingReq(false);
    }
  };

  const upgradeWhatsAppHref = useMemo(() => {
    if (!submittedReqDetails || !shop) return '#';
    const planText =
      submittedReqDetails.plan === 'business'
        ? t.plans.planBusiness
        : submittedReqDetails.plan === 'pro'
        ? t.plans.planPro
        : t.plans.planFree;
    const stripCtrl = (s: string) =>
      s.replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '').trim().slice(0, 120);
    const msg = t.plans.requestWhatsAppMsg
      .replace('{shopName}', stripCtrl(shop.name))
      .replace('{shopId}', stripCtrl(shop.id))
      .replace('{plan}', stripCtrl(planText))
      .replace('{name}', stripCtrl(submittedReqDetails.name))
      .replace('{phone}', stripCtrl(submittedReqDetails.phone))
      .slice(0, 1000);
    const safeNumber = SUPPORT_WHATSAPP_NUMBER.replace(/\D/g, '');
    return /^[1-9]\d{6,14}$/.test(safeNumber)
      ? `https://wa.me/${safeNumber}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }, [
    submittedReqDetails,
    shop,
    t.plans.requestWhatsAppMsg,
    t.plans.planPro,
    t.plans.planBusiness,
    t.plans.planFree,
  ]);

  const handleInviteStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !user || !isOwner || !inviteEmail.trim() || invitingStaffRef.current) return;
    if (planLimits.maxStaff === 0 || staffLimitReached) return;
    invitingStaffRef.current = true;
    setInvitingStaff(true);
    setInviteNotice('');
    setStaffError('');
    try {
      await inviteStaffByEmail({
        shop,
        invitedByUid: user.uid,
        email: inviteEmail,
      });
      setInviteEmail('');
      setInviteNotice(t.settings.inviteSent);
      setTimeout(() => setInviteNotice(''), 3000);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'INVALID_EMAIL') setStaffError(t.error.errorInvalidEmail);
      else if (code === 'DUPLICATE_EMAIL') setStaffError(t.error.errorDuplicateEmail);
      else setStaffError(t.error.errorSaveFailed);
    } finally {
      invitingStaffRef.current = false;
      setInvitingStaff(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string, email: string) => {
    if (!shop || !isOwner) return;
    setStaffError('');
    try {
      await revokeStaffInvite({ shopId: shop.id, inviteId, email });
    } catch {
      setStaffError(t.error.errorSaveFailed);
    }
  };

  const handleRemoveStaff = async (staffUid: string) => {
    if (!shop || !isOwner) return;
    setStaffError('');
    try {
      await removeStaffMember({ shop, staffUid });
    } catch {
      setStaffError(t.error.errorSaveFailed);
    }
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !isOwner || !planLimits.branchesEnabled || !branchName.trim() || addingBranchRef.current) {
      return;
    }
    addingBranchRef.current = true;
    setAddingBranch(true);
    setBranchError('');
    try {
      await addBranchDoc({
        shopId: shop.id,
        name: branchName,
        defaultBranchName: t.branches.mainBranch,
        existingBranchesCount: branches.length,
        products,
        existingStockIds,
      });
      setBranchName('');
    } catch {
      setBranchError(t.error.errorSaveFailed);
    } finally {
      addingBranchRef.current = false;
      setAddingBranch(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!import.meta.env.DEV || !shop) return;
    setSeeding(true);
    try {
      const { seedDemoShopData } = await import('../lib/ledgerApi');
      await seedDemoShopData(shop.id, lang);
      setSeededMessage(true);
      setTimeout(() => setSeededMessage(false), 2000);
    } finally {
      setSeeding(false);
    }
  };

  const handleExport = async (mode: 'both' | 'json' | 'csv') => {
    if (!shop || !planLimits.exportsEnabled || !isOwner || exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      let fullTransactions = transactions;
      try {
        fullTransactions = await fetchTransactionsForBackup(shop.id);
      } catch {
        fullTransactions = transactions;
      }

      await exportBackupFiles({
        mode,
        shop,
        products,
        customers,
        suppliers,
        transactions: fullTransactions,
        expenses,
      });

      setExportNotice(true);
      setTimeout(() => setExportNotice(false), 2500);
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  };

  const handleRunReconcile = async () => {
    if (!shop || !isOwner || reconcilingRef.current) return;
    reconcilingRef.current = true;
    setReconciling(true);
    setReconcileError('');
    setReconcileNotice('');
    try {
      const allTx = await fetchAllTransactionsForReconciliation(shop.id);
      const report = computeReconciliationReport({
        transactions: allTx,
        customers,
        suppliers,
        products,
        stockRecords,
        hasMultiBranch: branches.length > 1,
      });
      setReconcileReport(report);
    } catch {
      setReconcileError(t.error.errorSaveFailed);
    } finally {
      reconcilingRef.current = false;
      setReconciling(false);
    }
  };

  const handleApplyReconcile = async () => {
    if (!shop || !isOwner || !reconcileReport || applyingReconcileRef.current) return;
    applyingReconcileRef.current = true;
    setApplyingReconcile(true);
    setReconcileError('');
    try {
      const updatedCount = await applyReconciliationFixes({
        shopId: shop.id,
        report: reconcileReport,
      });
      setReconcileReport(null);
      setReconcileNotice(
        t.settings.reconcileApplied.replace('{count}', formatNum(updatedCount))
      );
      setTimeout(() => setReconcileNotice(''), 3500);
    } catch {
      setReconcileError(t.error.errorSaveFailed);
    } finally {
      applyingReconcileRef.current = false;
      setApplyingReconcile(false);
    }
  };

  return (
    <AppShell title={t.settings.title}>
      {/* Language Switch (AR / EN) */}
      <section aria-label={t.settings.language} className="flex flex-col gap-1">
        <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
          {t.settings.language}
        </h2>
        <div
          role="tablist"
          aria-label={t.settings.language}
          className="grid grid-cols-2 border border-light-outline-variant rounded-md overflow-hidden bg-light-surface"
        >
          <button
            role="tab"
            aria-selected={lang === 'ar'}
            type="button"
            onClick={() => setLang('ar')}
            className={`min-h-[44px] font-label text-[14px] font-semibold ${
              lang === 'ar'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            {t.settings.arabic}
          </button>
          <button
            role="tab"
            aria-selected={lang === 'en'}
            type="button"
            onClick={() => setLang('en')}
            className={`min-h-[44px] border-s border-light-outline-variant font-label text-[14px] font-semibold ${
              lang === 'en'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            {t.settings.english}
          </button>
        </div>
      </section>

      {/* Shop Info */}
      <section aria-label={t.settings.shopInfo} className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.settings.shopInfo}
          </h2>
          {isOwner &&
            (!editingShop ? (
              <button
                type="button"
                onClick={startEdit}
                className="min-h-[44px] px-2 font-label text-[12px] font-medium text-light-primary hover:underline"
              >
                {t.settings.edit}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setEditingShop(false)}
                className="min-h-[44px] px-2 font-label text-[12px] font-medium text-light-on-surface-variant hover:underline"
              >
                {t.settings.cancel}
              </button>
            ))}
        </div>

        {!editingShop ? (
          <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="font-label text-[12px] font-medium text-light-on-surface-variant shrink-0">
                {t.settings.shopName}
              </span>
              <span className="font-title text-[15px] font-semibold text-light-on-surface break-words text-end min-w-0">
                {shop?.name || t.settings.notSet}
              </span>
            </div>
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="font-label text-[12px] font-medium text-light-on-surface-variant shrink-0">
                {t.settings.city}
              </span>
              <span className="font-body text-[14px] text-light-on-surface break-words text-end min-w-0">
                {shop?.city || t.settings.notSet}
              </span>
            </div>
            <div className="px-3 py-2 flex items-center justify-between">
              <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
                {t.settings.currency}
              </span>
              <span className="font-body text-[14px] text-light-on-surface">
                {t.settings.currencyValue}
              </span>
            </div>
            <div className="px-3 py-2 flex items-center justify-between">
              <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
                {t.settings.roleLabel}
              </span>
              <span className="font-label text-[13px] font-semibold text-light-on-surface">
                {isOwner ? t.settings.roleOwner : t.settings.roleStaff}
              </span>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => void handleSaveShop(e)}
            className="border border-light-outline-variant rounded-md bg-light-surface p-3 flex flex-col gap-2"
          >
            <input
              type="text"
              required
              maxLength={100}
              aria-label={t.settings.shopName}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder={t.settings.shopName}
              className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px]"
            />
            <input
              type="text"
              maxLength={80}
              aria-label={t.settings.city}
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              placeholder={t.settings.city}
              className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px]"
            />
            {shopError && (
              <p role="alert" className="font-label text-[12px] text-danger">
                {shopError}
              </p>
            )}
            <button
              type="submit"
              disabled={savingShop}
              className="min-h-[44px] rounded-md bg-light-primary text-light-on-primary text-[14px] font-semibold disabled:opacity-60"
            >
              {t.settings.save}
            </button>
          </form>
        )}
      </section>

      {/* Plan, Usage & Comparison Table */}
      <section
        ref={upgradeSectionRef}
        aria-label={t.settings.subscription}
        className="flex flex-col gap-2"
      >
        <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
          {t.settings.subscription}
        </h2>

        <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
          <div className="px-3 py-2.5 flex items-center justify-between gap-2">
            <div className="flex flex-col">
              <span className="font-title text-[15px] font-semibold text-light-on-surface">
                {planDisplayName(effectivePlan)}
              </span>
              {expiryDateStr && (
                <span
                  className={`font-label text-[11px] tabular-nums ${
                    expired ? 'text-danger font-semibold' : 'text-light-on-surface-variant'
                  }`}
                >
                  {expired
                    ? t.plans.expiredLabel
                    : `${t.plans.expiresLabel} ${expiryDateStr}`}
                </span>
              )}
            </div>
            {isOwner && effectivePlan !== 'business' ? (
              <button
                type="button"
                onClick={() =>
                  openUpgradeForm(effectivePlan === 'pro' ? 'business' : 'pro')
                }
                className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[12px] font-semibold shrink-0"
              >
                {t.plans.upgradeBtn}
              </button>
            ) : (
              <span className="font-label text-[12px] font-medium text-light-primary">
                {t.settings.active}
              </span>
            )}
          </div>

          {/* Usage lines */}
          <div className="px-3 py-2 flex flex-col gap-1 bg-light-surface-container-low">
            <span className="font-label text-[11px] font-medium text-light-on-surface-variant">
              {t.plans.usageTitle}
            </span>
            <p className="font-body text-[13px] text-light-on-surface tabular-nums">
              {planLimits.maxProducts !== null
                ? t.plans.usageProducts
                    .replace('{count}', formatNum(products.length))
                    .replace('{max}', formatNum(planLimits.maxProducts))
                : t.plans.usageProductsUnlimited.replace(
                    '{count}',
                    formatNum(products.length)
                  )}
            </p>
            <p className="font-body text-[13px] text-light-on-surface tabular-nums">
              {planLimits.maxMonthlyTransactions !== null
                ? t.plans.usageTx
                    .replace('{count}', formatNum(monthlyTxCount))
                    .replace('{max}', formatNum(planLimits.maxMonthlyTransactions))
                : t.plans.usageTxUnlimited.replace('{count}', formatNum(monthlyTxCount))}
            </p>
            {planLimits.maxStaff !== 0 && (
              <p className="font-body text-[13px] text-light-on-surface tabular-nums">
                {planLimits.maxStaff !== null
                  ? t.plans.usageStaff
                      .replace('{count}', formatNum(activeStaffCount))
                      .replace('{max}', formatNum(planLimits.maxStaff))
                  : t.plans.usageStaffUnlimited.replace(
                      '{count}',
                      formatNum(activeStaffCount)
                    )}
              </p>
            )}
            {planLimits.branchesEnabled && (
              <p className="font-body text-[13px] text-light-on-surface tabular-nums">
                {t.plans.usageBranches.replace(
                  '{count}',
                  formatNum(Math.max(1, branches.length))
                )}
              </p>
            )}
          </div>
        </div>

        {/* Inline Upgrade Request Form */}
        {isOwner && showUpgradeForm && (
          <form
            onSubmit={(e) => void handleSubmitUpgrade(e)}
            className="border border-light-outline-variant rounded-md bg-light-surface p-3 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between">
              <span className="font-title text-[14px] font-semibold text-light-on-surface">
                {t.plans.requestTitle}
              </span>
              <button
                type="button"
                onClick={() => setShowUpgradeForm(false)}
                className="min-h-[44px] px-2 font-label text-[12px] text-light-on-surface-variant hover:underline"
              >
                {t.settings.cancel}
              </button>
            </div>
            <input
              type="text"
              required
              maxLength={100}
              aria-label={t.plans.requesterName}
              value={reqName}
              onChange={(e) => setReqName(e.target.value)}
              placeholder={t.plans.requesterName}
              className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px]"
            />
            <input
              type="tel"
              required
              maxLength={32}
              dir="ltr"
              aria-label={t.plans.requesterPhone}
              value={reqPhone}
              onChange={(e) => setReqPhone(normalizePhoneInput(e.target.value))}
              placeholder={t.plans.requesterPhone}
              className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px] tabular-nums"
            />
            <div className="flex flex-col gap-1">
              <span className="font-label text-[12px] text-light-on-surface-variant">
                {t.plans.chosenPlan}
              </span>
              <div className="grid grid-cols-2 border border-light-outline-variant rounded-md overflow-hidden">
                <button
                  type="button"
                  onClick={() => setReqPlan('pro')}
                  className={`min-h-[44px] font-label text-[13px] font-semibold ${
                    reqPlan === 'pro'
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface text-light-on-surface-variant'
                  }`}
                >
                  {t.plans.planPro}
                </button>
                <button
                  type="button"
                  onClick={() => setReqPlan('business')}
                  className={`min-h-[44px] border-s border-light-outline-variant font-label text-[13px] font-semibold ${
                    reqPlan === 'business'
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface text-light-on-surface-variant'
                  }`}
                >
                  {t.plans.planBusiness}
                </button>
              </div>
            </div>
            {upgradeError && (
              <p role="alert" className="font-label text-[12px] text-danger">
                {upgradeError}
              </p>
            )}
            <button
              type="submit"
              disabled={submittingReq}
              className="min-h-[44px] rounded-md bg-light-primary text-light-on-primary font-label text-[14px] font-semibold disabled:opacity-60"
            >
              {submittingReq ? t.plans.submittingRequest : t.plans.submitRequest}
            </button>
          </form>
        )}

        {/* Submitted Upgrade Request Confirmation + WhatsApp link */}
        {isOwner && submittedReqDetails && (
          <div className="border border-light-outline-variant rounded-md bg-light-surface-container-low p-3 flex flex-col gap-2">
            <p className="font-body text-[13px] text-light-primary font-semibold">
              {t.plans.requestSent}
            </p>
            <a
              href={upgradeWhatsAppHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[13px] font-semibold inline-flex items-center justify-center"
            >
              {t.plans.contactWhatsApp}
            </a>
          </div>
        )}

        {/* 3-Plan Comparison Table */}
        <div className="flex flex-col gap-1">
          <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.plans.compareTitle}
          </span>
          <div className="border border-light-outline-variant rounded-md bg-light-surface overflow-x-auto">
            <table className="w-full text-start border-collapse text-[12px]">
              <thead>
                <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                  <th className="px-2.5 py-2 text-start font-label font-medium text-light-on-surface-variant">
                    {t.plans.colFeature}
                  </th>
                  <th
                    className={`px-2 py-2 text-center font-label font-semibold ${
                      effectivePlan === 'free'
                        ? 'text-light-primary'
                        : 'text-light-on-surface'
                    }`}
                  >
                    {t.plans.planFree}
                  </th>
                  <th
                    className={`px-2 py-2 text-center font-label font-semibold border-s border-light-outline-variant ${
                      effectivePlan === 'pro'
                        ? 'text-light-primary'
                        : 'text-light-on-surface'
                    }`}
                  >
                    {t.plans.planPro}
                  </th>
                  <th
                    className={`px-2 py-2 text-center font-label font-semibold border-s border-light-outline-variant ${
                      effectivePlan === 'business'
                        ? 'text-light-primary'
                        : 'text-light-on-surface'
                    }`}
                  >
                    {t.plans.planBusiness}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant tabular-nums">
                <tr>
                  <td className="px-2.5 py-2 text-light-on-surface">
                    {t.plans.featProducts}
                  </td>
                  <td className="px-2 py-2 text-center text-light-on-surface">
                    {formatNum(50)}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-on-surface">
                    {t.plans.valUnlimited}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-on-surface">
                    {t.plans.valUnlimited}
                  </td>
                </tr>
                <tr>
                  <td className="px-2.5 py-2 text-light-on-surface">
                    {t.plans.featMonthlyTx}
                  </td>
                  <td className="px-2 py-2 text-center text-light-on-surface">
                    {formatNum(100)}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-on-surface">
                    {t.plans.valUnlimited}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-on-surface">
                    {t.plans.valUnlimited}
                  </td>
                </tr>
                <tr>
                  <td className="px-2.5 py-2 text-light-on-surface">
                    {t.plans.featUsers}
                  </td>
                  <td className="px-2 py-2 text-center text-light-on-surface">
                    {t.plans.valOneUser}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-on-surface">
                    {t.plans.valUpTo3Staff}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-on-surface">
                    {t.plans.valMultiUsers}
                  </td>
                </tr>
                <tr>
                  <td className="px-2.5 py-2 text-light-on-surface">
                    {t.plans.featBranches}
                  </td>
                  <td className="px-2 py-2 text-center text-light-on-surface">
                    {t.plans.valOneBranch}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-on-surface">
                    {t.plans.valOneBranch}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-on-surface">
                    {t.plans.valMultiBranch}
                  </td>
                </tr>
                <tr>
                  <td className="px-2.5 py-2 text-light-on-surface">
                    {t.plans.featReports}
                  </td>
                  <td className="px-2 py-2 text-center text-light-on-surface">
                    {t.plans.valDailyOnly}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-on-surface">
                    {t.plans.valDailyMonthly}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-on-surface">
                    {t.plans.valAdvanced}
                  </td>
                </tr>
                <tr>
                  <td className="px-2.5 py-2 text-light-on-surface">
                    {t.plans.featExpensesExports}
                  </td>
                  <td className="px-2 py-2 text-center text-light-on-surface-variant">
                    {t.plans.valNotIncluded}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-primary font-semibold">
                    {t.plans.valIncluded}
                  </td>
                  <td className="px-2 py-2 text-center border-s border-light-outline-variant text-light-primary font-semibold">
                    {t.plans.valIncluded}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Staff Users Section (Owner only) */}
      {isOwner && (
        <section aria-label={t.settings.staffSection} className="flex flex-col gap-1.5">
          <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.settings.staffSection}
          </h2>

          {planLimits.maxStaff === 0 ? (
            <UpgradeInlineBanner
              message={t.plans.staffLocked}
              targetPlan="pro"
              onUpgradeClick={() => openUpgradeForm('pro')}
            />
          ) : (
            <div className="border border-light-outline-variant rounded-md bg-light-surface divide-y divide-light-outline-variant">
              {/* Active Members */}
              <div className="px-3 py-2 flex flex-col gap-1.5">
                <span className="font-label text-[11px] font-medium text-light-on-surface-variant">
                  {t.settings.activeMembers}
                </span>
                {memberEntries.map(([memberUid, role]) => {
                  const emailLabel = shop?.memberEmails?.[memberUid] || memberUid;
                  return (
                    <div
                      key={memberUid}
                      className="flex items-center justify-between gap-2 text-[13px]"
                    >
                      <span className="truncate text-light-on-surface">{emailLabel}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-label text-[11px] text-light-on-surface-variant">
                          {role === 'owner'
                            ? t.settings.roleOwner
                            : t.settings.roleStaff}
                        </span>
                        {role === 'staff' && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveStaff(memberUid)}
                            className="min-h-[44px] px-2 font-label text-[12px] font-semibold text-danger hover:underline"
                          >
                            {t.settings.removeMember}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pending Invites */}
              {staffInvites.length > 0 && (
                <div className="px-3 py-2 flex flex-col gap-1.5 bg-light-surface-container-low">
                  <span className="font-label text-[11px] font-medium text-light-on-surface-variant">
                    {t.settings.pendingInvites}
                  </span>
                  {staffInvites.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 text-[13px]"
                    >
                      <span className="truncate text-light-on-surface">{inv.email}</span>
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvite(inv.id, inv.email)}
                        className="min-h-[44px] px-2 font-label text-[12px] font-semibold text-danger hover:underline shrink-0"
                      >
                        {t.settings.revokeInvite}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Invite Form or Staff Limit Banner */}
              <div className="p-3 flex flex-col gap-2">
                {staffLimitReached && planLimits.maxStaff !== null ? (
                  <UpgradeInlineBanner
                    message={t.plans.staffLimitReached.replace(
                      '{max}',
                      formatNum(planLimits.maxStaff)
                    )}
                    targetPlan="business"
                    onUpgradeClick={() => openUpgradeForm('business')}
                  />
                ) : (
                  <form
                    onSubmit={(e) => void handleInviteStaff(e)}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="email"
                      required
                      maxLength={160}
                      dir="ltr"
                      aria-label={t.settings.inviteEmailPlaceholder}
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder={t.settings.inviteEmailPlaceholder}
                      className="flex-1 min-w-0 min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[13px]"
                    />
                    <button
                      type="submit"
                      disabled={invitingStaff}
                      className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[12px] font-semibold shrink-0 disabled:opacity-60"
                    >
                      {invitingStaff ? t.settings.inviting : t.settings.inviteBtn}
                    </button>
                  </form>
                )}
                {inviteNotice && (
                  <p role="status" className="font-label text-[12px] text-light-primary font-medium">
                    {inviteNotice}
                  </p>
                )}
                {staffError && (
                  <p role="alert" className="font-label text-[12px] text-danger">
                    {staffError}
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Branches Section (Owner only, Business plan) */}
      {isOwner && (
        <section aria-label={t.branches.sectionTitle} className="flex flex-col gap-1.5">
          <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.branches.sectionTitle}
          </h2>

          {!planLimits.branchesEnabled ? (
            <UpgradeInlineBanner
              message={t.plans.branchesLocked}
              targetPlan="business"
              onUpgradeClick={() => openUpgradeForm('business')}
            />
          ) : (
            <div className="border border-light-outline-variant rounded-md bg-light-surface divide-y divide-light-outline-variant">
              {branches.length === 0 ? (
                <div className="px-3 py-2 flex items-center justify-between text-[13px]">
                  <span className="text-light-on-surface">{t.branches.mainBranch}</span>
                  <span className="font-label text-[11px] text-light-primary font-semibold">
                    {t.branches.defaultTag}
                  </span>
                </div>
              ) : (
                branches.map((b) => (
                  <div
                    key={b.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-[13px]"
                  >
                    <span className="text-light-on-surface break-words min-w-0">{b.name}</span>
                    {b.isDefault && (
                      <span className="font-label text-[11px] text-light-primary font-semibold shrink-0">
                        {t.branches.defaultTag}
                      </span>
                    )}
                  </div>
                ))
              )}
              <form
                onSubmit={(e) => void handleAddBranch(e)}
                className="p-3 flex flex-col gap-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    maxLength={80}
                    aria-label={t.branches.branchPlaceholder}
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder={t.branches.branchPlaceholder}
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[13px]"
                  />
                  <button
                    type="submit"
                    disabled={addingBranch}
                    className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[12px] font-semibold shrink-0 disabled:opacity-60"
                  >
                    {addingBranch ? t.branches.addingBranch : t.branches.addBranch}
                  </button>
                </div>
                {branchError && (
                  <p role="alert" className="font-label text-[12px] text-danger">
                    {branchError}
                  </p>
                )}
              </form>
            </div>
          )}
        </section>
      )}

      {/* Receipt Print Toggle + Offline / Install Status */}
      <section aria-label={t.settings.receiptToggleLabel} className="flex flex-col gap-1">
        <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
          <div className="px-3 py-2.5 flex items-center justify-between gap-2">
            <span className="font-body text-[14px] text-light-on-surface">
              {t.settings.receiptToggleLabel}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={receiptPrintEnabled}
              onClick={() => setReceiptPrintEnabled(!receiptPrintEnabled)}
              className={`min-h-[44px] px-3 rounded-md border font-label text-[12px] font-semibold shrink-0 ${
                receiptPrintEnabled
                  ? 'bg-light-primary text-light-on-primary border-light-primary'
                  : 'bg-light-surface-container-low text-light-on-surface-variant border-light-outline-variant'
              }`}
            >
              {receiptPrintEnabled ? t.settings.receiptToggleOn : t.settings.receiptToggleOff}
            </button>
          </div>

          {offlineReady && (
            <div className="px-3 py-2 font-label text-[13px] font-semibold text-light-primary">
              {t.settings.offlineReady}
            </div>
          )}

          <div className="px-3 py-2.5">
            {isInstalled ? (
              <span className="font-label text-[13px] text-light-on-surface-variant">
                {t.settings.appInstalled}
              </span>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="w-full min-h-[44px] px-4 rounded-md bg-light-primary text-light-on-primary font-label text-[14px] font-semibold"
              >
                {t.settings.installApp}
              </button>
            ) : (
              <p className="font-label text-[12px] text-light-on-surface-variant">
                {t.settings.iosInstallLine}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Data Safety / Export JSON + CSV (Owner & Pro/Business only) */}
      {isOwner && (
        <section aria-label={t.settings.exportSection} className="flex flex-col gap-1">
          <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.settings.exportSection}
          </h2>
          {!planLimits.exportsEnabled ? (
            <UpgradeInlineBanner
              message={t.plans.exportsLocked}
              targetPlan="pro"
              onUpgradeClick={() => openUpgradeForm('pro')}
            />
          ) : (
            <div className="border border-light-outline-variant rounded-md bg-light-surface p-3 flex flex-col gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExport('both')}
                className="w-full min-h-[44px] px-4 rounded-md bg-light-surface-container-low border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-high font-label text-[14px] font-semibold disabled:opacity-60"
              >
                {exporting ? t.settings.exporting : t.settings.exportData}
              </button>
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="font-label text-light-on-surface-variant min-w-0">
                  {exportNotice ? t.settings.exportDone : t.settings.exportDesc}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExport('json')}
                    className="min-h-[44px] px-2 font-label font-semibold text-light-primary hover:underline"
                  >
                    {t.settings.exportJsonBtn}
                  </button>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExport('csv')}
                    className="min-h-[44px] px-2 font-label font-semibold text-light-primary hover:underline"
                  >
                    {t.settings.exportCsvBtn}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Balances & Stock Reconciliation (Owner only) */}
      {isOwner && (
        <section aria-label={t.settings.reconcileTitle} className="flex flex-col gap-1.5">
          <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.settings.reconcileTitle}
          </h2>
          <div className="border border-light-outline-variant rounded-md bg-light-surface p-3 flex flex-col gap-2">
            <p className="font-body text-[12px] text-light-on-surface-variant">
              {t.settings.reconcileOfflineRaceHint}
            </p>
            <button
              type="button"
              disabled={reconciling || applyingReconcile}
              onClick={() => void handleRunReconcile()}
              className="w-full min-h-[44px] px-4 rounded-md bg-light-surface-container-low border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-high font-label text-[14px] font-semibold disabled:opacity-60"
            >
              {reconciling ? t.settings.reconciling : t.settings.reconcileBtn}
            </button>

            {reconcileError && (
              <p role="alert" className="font-label text-[12px] font-semibold text-danger">
                {reconcileError}
              </p>
            )}
            {reconcileNotice && (
              <p role="status" className="font-label text-[12px] font-semibold text-light-primary">
                {reconcileNotice}
              </p>
            )}

            {reconcileReport && (
              <div className="border border-light-outline-variant rounded-md bg-light-surface-container-low p-3 flex flex-col gap-2">
                {reconcileReport.totalIssues === 0 ? (
                  <p className="font-label text-[13px] font-semibold text-light-primary">
                    {t.settings.reconcileNoIssues.replace(
                      '{count}',
                      formatNum(reconcileReport.scannedTransactions)
                    )}
                  </p>
                ) : (
                  <>
                    <p className="font-label text-[13px] font-semibold text-danger tabular-nums">
                      {t.settings.reconcileScanned
                        .replace('{count}', formatNum(reconcileReport.scannedTransactions))
                        .replace('{issues}', formatNum(reconcileReport.totalIssues))}
                    </p>

                    {reconcileReport.customerDiffs.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <span className="font-label text-[11px] font-semibold text-light-on-surface-variant">
                          {t.settings.reconcileCustomers}
                        </span>
                        <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
                          {reconcileReport.customerDiffs.map((d) => (
                            <div
                              key={d.id}
                              className="px-2.5 py-2 flex flex-col gap-0.5 text-[12px]"
                            >
                              <span className="font-semibold text-light-on-surface break-words">
                                {d.name}
                              </span>
                              <span className="font-label text-light-on-surface-variant tabular-nums">
                                {t.settings.reconcileCurrent}: {formatNum(d.currentBalance)} →{' '}
                                {t.settings.reconcileComputed}: {formatNum(d.computedBalance)}{' '}
                                {t.currency}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {reconcileReport.supplierDiffs.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <span className="font-label text-[11px] font-semibold text-light-on-surface-variant">
                          {t.settings.reconcileSuppliers}
                        </span>
                        <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
                          {reconcileReport.supplierDiffs.map((d) => (
                            <div
                              key={d.id}
                              className="px-2.5 py-2 flex flex-col gap-0.5 text-[12px]"
                            >
                              <span className="font-semibold text-light-on-surface break-words">
                                {d.name}
                              </span>
                              <span className="font-label text-light-on-surface-variant tabular-nums">
                                {t.settings.reconcileCurrent}: {formatNum(d.currentBalance)} →{' '}
                                {t.settings.reconcileComputed}: {formatNum(d.computedBalance)}{' '}
                                {t.currency}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {reconcileReport.productDiffs.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <span className="font-label text-[11px] font-semibold text-light-on-surface-variant">
                          {t.settings.reconcileProducts}
                        </span>
                        <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
                          {reconcileReport.productDiffs.map((d) => (
                            <div
                              key={d.id}
                              className="px-2.5 py-2 flex flex-col gap-0.5 text-[12px]"
                            >
                              <span className="font-semibold text-light-on-surface break-words">
                                {d.name}
                              </span>
                              <span className="font-label text-light-on-surface-variant tabular-nums">
                                {t.settings.reconcileCurrent}: {formatNum(d.currentQty)} →{' '}
                                {t.settings.reconcileComputed}: {formatNum(d.suggestedQty)} ·{' '}
                                {t.settings.reconcileTxNet}: {formatNum(d.txNetDelta)}
                                {d.branchStockSum !== null
                                  ? ` · ${t.settings.reconcileBranchSum}: ${formatNum(
                                      d.branchStockSum
                                    )}`
                                  : ''}
                              </span>
                              <span className="font-label text-[11px] text-danger">
                                {d.reason === 'negative'
                                  ? t.settings.reconcileNoteNegative
                                  : t.settings.reconcileNoteBranch}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={applyingReconcile}
                        onClick={() => void handleApplyReconcile()}
                        className="flex-1 min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[13px] font-semibold disabled:opacity-60"
                      >
                        {applyingReconcile
                          ? t.settings.reconcileApplying
                          : t.settings.reconcileApplyBtn}
                      </button>
                      <button
                        type="button"
                        disabled={applyingReconcile}
                        onClick={() => setReconcileReport(null)}
                        className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-light-on-surface font-label text-[13px]"
                      >
                        {t.settings.reconcileCancel}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Dev-only Load Demo Data button */}
      {import.meta.env.DEV && isOwner && (
        <section aria-label={t.settings.devSection} className="flex flex-col gap-1">
          <h2 className="font-label text-[12px] font-medium text-light-on-surface-variant">
            {t.settings.devSection}
          </h2>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedDemo()}
            className="min-h-[44px] px-4 rounded-md border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container-high text-light-on-surface font-label text-[14px] font-semibold text-start"
          >
            {seededMessage ? t.settings.demoLoaded : t.settings.loadDemo}
          </button>
        </section>
      )}

      {/* Sign Out */}
      <section aria-label={t.settings.account} className="pt-2 flex flex-col gap-2">
        <div className="border border-light-outline-variant rounded-md bg-light-surface-container-low p-3 flex flex-col gap-1.5">
          <label className="flex items-center gap-2 min-h-[44px] cursor-pointer font-label text-[13px] font-semibold text-light-on-surface">
            <input
              type="checkbox"
              checked={clearLocalOnSignOut}
              onChange={(e) => setClearLocalOnSignOut(e.target.checked)}
              className="w-4 h-4 accent-light-primary shrink-0"
            />
            <span>{t.settings.clearLocalDataLabel}</span>
          </label>
          <p className="font-body text-[12px] text-light-on-surface-variant leading-snug">
            {t.settings.clearLocalDataNote}
          </p>
        </div>
        {confirmLogoutPending && pendingWritesCount > 0 ? (
          <div
            role="alert"
            className="border border-light-outline-variant rounded-md bg-danger-container p-3 flex flex-col gap-2"
          >
            <p className="font-body text-[13px] font-medium text-danger leading-snug">
              {t.settings.pendingWritesLogoutWarning.replace(
                '{count}',
                formatNum(pendingWritesCount)
              )}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void logout(clearLocalOnSignOut)}
                className="min-h-[44px] px-3 rounded-md bg-danger text-on-danger font-label text-[13px] font-semibold"
              >
                {t.settings.confirmLogoutAnyway}
              </button>
              <button
                type="button"
                onClick={() => setConfirmLogoutPending(false)}
                className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-light-on-surface font-label text-[13px] font-semibold"
              >
                {t.settings.cancelLogout}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (pendingWritesCount > 0) {
                setConfirmLogoutPending(true);
              } else {
                void logout(clearLocalOnSignOut);
              }
            }}
            className="w-full min-h-[44px] px-4 rounded-md border border-light-outline-variant bg-light-surface text-danger hover:bg-danger-container font-label text-[14px] font-semibold"
          >
            {t.auth.logout}
          </button>
        )}
      </section>
    </AppShell>
  );
};

export default SettingsPage;
