import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { PLAN_ORDER, PlanId } from '../config/plans';
import { useAuth } from '../context/AuthContext';
import { useT } from '../i18n';
import { addDaysCairoKey, getCairoDayKey } from '../lib/dateCairo';
import {
  adminRejectUpgradeRequest,
  adminUpdateShopPlan,
  fetchAllShopsAdmin,
  fetchAllUpgradeRequestsAdmin,
} from '../lib/ledgerApi';
import { Shop, UpgradeRequest } from '../types';

function toInputDate(ts?: { seconds: number } | null): string {
  if (!ts || typeof ts.seconds !== 'number') return '';
  return getCairoDayKey(new Date(ts.seconds * 1000));
}

function default30DaysDate(): string {
  return addDaysCairoKey(30);
}

const AdminPage: React.FC = () => {
  const { t } = useT();
  const { user, isAdmin } = useAuth();

  const [tab, setTab] = useState<'requests' | 'shops'>('requests');
  const [requests, setRequests] = useState<UpgradeRequest[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Manual shop plan editor
  const [targetShopId, setTargetShopId] = useState('');
  const [targetPlan, setTargetPlan] = useState<PlanId>('pro');
  const [targetExpiry, setTargetExpiry] = useState(default30DaysDate());
  const [savingPlan, setSavingPlan] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const savingPlanRef = useRef(false);
  const busyReqRef = useRef(false);

  const loadData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const [reqs, shopList] = await Promise.all([
        fetchAllUpgradeRequestsAdmin(),
        fetchAllShopsAdmin(),
      ]);
      setRequests(reqs);
      setShops(shopList);
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, t.error.errorSaveFailed]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const planLabel = (plan: PlanId): string => {
    if (plan === 'business') return t.plans.planBusiness;
    if (plan === 'pro') return t.plans.planPro;
    return t.plans.planFree;
  };

  const handleSaveShopPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetShopId.trim() || savingPlanRef.current) return;
    savingPlanRef.current = true;
    setSavingPlan(true);
    setErrorMsg('');
    setNotice('');
    try {
      await adminUpdateShopPlan({
        shopId: targetShopId.trim(),
        plan: targetPlan,
        expiresAtDateStr: targetExpiry,
      });
      setNotice(t.admin.savedNotice);
      setTimeout(() => setNotice(''), 2500);
      await loadData();
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      savingPlanRef.current = false;
      setSavingPlan(false);
    }
  };

  const handleApproveRequest = async (req: UpgradeRequest) => {
    if (busyReqRef.current) return;
    busyReqRef.current = true;
    setBusyRequestId(req.id);
    setErrorMsg('');
    setNotice('');
    try {
      await adminUpdateShopPlan({
        shopId: req.shopId,
        plan: req.requestedPlan,
        expiresAtDateStr: default30DaysDate(),
        requestId: req.id,
      });
      setNotice(t.admin.savedNotice);
      setTimeout(() => setNotice(''), 2500);
      await loadData();
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      busyReqRef.current = false;
      setBusyRequestId(null);
    }
  };

  const handleRejectRequest = async (requestId: string) => {
    if (busyReqRef.current) return;
    busyReqRef.current = true;
    setBusyRequestId(requestId);
    setErrorMsg('');
    try {
      await adminRejectUpgradeRequest(requestId);
      await loadData();
    } catch {
      setErrorMsg(t.error.errorSaveFailed);
    } finally {
      busyReqRef.current = false;
      setBusyRequestId(null);
    }
  };

  if (!isAdmin) {
    return (
      <AppShell title={t.admin.title}>
        <div className="border border-light-outline-variant rounded-md bg-light-surface p-4 flex flex-col gap-3">
          <p className="font-body text-[14px] text-danger font-semibold">
            {t.admin.unauthorized}
          </p>
          {user && (
            <div className="border border-light-outline-variant rounded-md bg-light-surface-container-low p-2.5 flex flex-col gap-1">
              <span className="font-label text-[11px] text-light-on-surface-variant">
                {t.admin.yourUid}
              </span>
              <code className="text-[12px] text-light-on-surface break-all">
                {user.uid}
              </code>
            </div>
          )}
          <Link
            to="/"
            className="min-h-[42px] px-4 rounded-md bg-light-primary text-light-on-primary font-label text-[14px] font-semibold inline-flex items-center justify-center"
          >
            {t.admin.backHome}
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title={t.admin.title}>
      {/* Tabs */}
      <div
        role="tablist"
        aria-label={t.admin.title}
        className="grid grid-cols-2 border border-light-outline-variant rounded-md overflow-hidden bg-light-surface"
      >
        <button
          role="tab"
          aria-selected={tab === 'requests'}
          type="button"
          onClick={() => setTab('requests')}
          className={`min-h-[44px] font-label text-[13px] font-semibold ${
            tab === 'requests'
              ? 'bg-light-primary text-light-on-primary'
              : 'bg-light-surface text-light-on-surface-variant'
          }`}
        >
          {t.admin.requestsTab}
        </button>
        <button
          role="tab"
          aria-selected={tab === 'shops'}
          type="button"
          onClick={() => setTab('shops')}
          className={`min-h-[44px] border-s border-light-outline-variant font-label text-[13px] font-semibold ${
            tab === 'shops'
              ? 'bg-light-primary text-light-on-primary'
              : 'bg-light-surface text-light-on-surface-variant'
          }`}
        >
          {t.admin.shopsTab}
        </button>
      </div>

      {notice && (
        <p
          role="status"
          className="border border-light-outline-variant rounded-md bg-light-surface-container-low px-3 py-2 font-label text-[13px] font-semibold text-light-primary"
        >
          {notice}
        </p>
      )}
      {errorMsg && (
        <p
          role="alert"
          className="border border-light-outline-variant rounded-md bg-danger-container px-3 py-2 font-label text-[13px] font-semibold text-danger"
        >
          {errorMsg}
        </p>
      )}

      {tab === 'requests' ? (
        <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
          {loading && requests.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-light-on-surface-variant">
              {t.auth.loading}
            </p>
          ) : requests.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-light-on-surface-variant">
              {t.admin.emptyRequests}
            </p>
          ) : (
            requests.map((req) => (
              <div key={req.id} className="px-3 py-2.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-title text-[14px] font-semibold text-light-on-surface">
                    {req.shopName}
                  </span>
                  <span
                    className={`font-label text-[11px] font-semibold ${
                      req.status === 'approved'
                        ? 'text-light-primary'
                        : req.status === 'rejected'
                          ? 'text-danger'
                          : 'text-light-on-surface-variant'
                    }`}
                  >
                    {req.status === 'approved'
                      ? t.admin.statusApproved
                      : req.status === 'rejected'
                        ? t.admin.statusRejected
                        : t.admin.statusPending}
                  </span>
                </div>

                <div className="font-body text-[12px] text-light-on-surface-variant flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                  <span>
                    {t.admin.requesterLabel} {req.name} ({req.phone})
                  </span>
                  <span>
                    {t.admin.requestedLabel}{' '}
                    <strong className="text-light-on-surface">
                      {planLabel(req.requestedPlan)}
                    </strong>
                  </span>
                  <span>
                    {t.admin.currentLabel} {planLabel(req.currentPlan)}
                  </span>
                </div>

                <div className="font-label text-[11px] text-light-on-surface-variant tabular-nums">
                  {req.shopId}
                </div>

                {req.status === 'pending' && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busyRequestId !== null}
                      onClick={() => void handleApproveRequest(req)}
                      className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[12px] font-semibold disabled:opacity-60"
                    >
                      {t.admin.approve}
                    </button>
                    <button
                      type="button"
                      disabled={busyRequestId !== null}
                      onClick={() => void handleRejectRequest(req.id)}
                      className="min-h-[44px] px-3 rounded-md border border-light-outline-variant bg-light-surface text-danger font-label text-[12px] font-semibold disabled:opacity-60"
                    >
                      {t.admin.reject}
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Plan Editor Form */}
          <form
            onSubmit={(e) => void handleSaveShopPlan(e)}
            className="border border-light-outline-variant rounded-md bg-light-surface p-3 flex flex-col gap-2"
          >
            <label className="flex flex-col gap-1">
              <span className="font-label text-[12px] text-light-on-surface-variant">
                {t.admin.shopIdLabel}
              </span>
              <input
                type="text"
                required
                value={targetShopId}
                onChange={(e) => setTargetShopId(e.target.value)}
                placeholder={t.admin.shopIdPlaceholder}
                className="w-full min-h-10 px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[13px]"
              />
            </label>

            <div className="flex flex-col gap-1">
              <span className="font-label text-[12px] text-light-on-surface-variant">
                {t.admin.planLabel}
              </span>
              <div className="grid grid-cols-3 border border-light-outline-variant rounded-md overflow-hidden">
                {PLAN_ORDER.map((pid, idx) => (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => setTargetPlan(pid)}
                    className={`min-h-[44px] font-label text-[12px] font-semibold ${
                      idx > 0 ? 'border-s border-light-outline-variant' : ''
                    } ${
                      targetPlan === pid
                        ? 'bg-light-primary text-light-on-primary'
                        : 'bg-light-surface text-light-on-surface-variant'
                    }`}
                  >
                    {planLabel(pid)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-[12px] text-light-on-surface-variant">
                  {t.admin.expiryLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setTargetExpiry('')}
                  className="min-h-[44px] px-2 font-label text-[11px] text-light-primary hover:underline"
                >
                  {t.admin.clearExpiry}
                </button>
              </div>
              <input
                type="date"
                value={targetExpiry}
                onChange={(e) => setTargetExpiry(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[13px] tabular-nums"
              />
            </div>

            <button
              type="submit"
              disabled={savingPlan}
              className="min-h-[44px] rounded-md bg-light-primary text-light-on-primary font-label text-[14px] font-semibold disabled:opacity-60"
            >
              {savingPlan ? t.admin.savingPlan : t.admin.savePlan}
            </button>
          </form>

          {/* Shops List */}
          <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant bg-light-surface">
            {shops.length === 0 ? (
              <p className="px-3 py-6 text-center text-[13px] text-light-on-surface-variant">
                {t.admin.emptyShops}
              </p>
            ) : (
              shops.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setTargetShopId(s.id);
                    setTargetPlan(s.plan || 'free');
                    setTargetExpiry(toInputDate(s.planExpiresAt));
                  }}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-start hover:bg-light-surface-container-low"
                >
                  <div className="flex flex-col min-w-0">
                    <span className="font-title text-[14px] font-semibold text-light-on-surface truncate">
                      {s.name}
                    </span>
                    <span className="font-label text-[11px] text-light-on-surface-variant truncate tabular-nums">
                      {s.id}
                    </span>
                  </div>
                  <div className="flex flex-col items-end shrink-0 tabular-nums">
                    <span className="font-label text-[12px] font-semibold text-light-primary">
                      {planLabel(s.plan || 'free')}
                    </span>
                    {s.planExpiresAt && (
                      <span className="font-label text-[11px] text-light-on-surface-variant">
                        {toInputDate(s.planExpiresAt)}
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
};

export default AdminPage;
