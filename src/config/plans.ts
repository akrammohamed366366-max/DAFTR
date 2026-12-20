import type { User } from 'firebase/auth';
import { env } from './env';

export type PlanId = 'free' | 'pro' | 'business';

export interface PlanLimits {
  id: PlanId;
  maxProducts: number | null;
  maxMonthlyTransactions: number | null;
  maxStaff: number | null; // Additional staff members beyond owner (0 = owner only)
  maxBranches: number | null;
  monthlyReports: boolean;
  expensesEnabled: boolean;
  exportsEnabled: boolean;
  branchesEnabled: boolean;
  advancedReports: boolean;
}

/**
 * Central plan configuration. Edit limits here in one place.
 */
export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  free: {
    id: 'free',
    maxProducts: 50,
    maxMonthlyTransactions: 100,
    maxStaff: 0,
    maxBranches: 1,
    monthlyReports: false,
    expensesEnabled: false,
    exportsEnabled: false,
    branchesEnabled: false,
    advancedReports: false,
  },
  pro: {
    id: 'pro',
    maxProducts: null,
    maxMonthlyTransactions: null,
    maxStaff: 3,
    maxBranches: 1,
    monthlyReports: true,
    expensesEnabled: true,
    exportsEnabled: true,
    branchesEnabled: false,
    advancedReports: false,
  },
  business: {
    id: 'business',
    maxProducts: null,
    maxMonthlyTransactions: null,
    maxStaff: null,
    maxBranches: null,
    monthlyReports: true,
    expensesEnabled: true,
    exportsEnabled: true,
    branchesEnabled: true,
    advancedReports: true,
  },
};

export const PLAN_ORDER: PlanId[] = ['free', 'pro', 'business'];

/**
 * Admin access config for the hidden /admin route.
 * Configure via VITE_ADMIN_EMAILS (UI gate only) and enforce server-side in firestore.rules
 * using custom claim { admin: true } or a document in /admins/{uid}.
 */
export const ADMIN_UIDS: string[] = [];
export const ADMIN_EMAILS: string[] = env.adminEmails;

/**
 * WhatsApp number (international format without +) used on Upgrade Request screen.
 * Configure via VITE_SUPPORT_WHATSAPP_NUMBER.
 */
export const SUPPORT_WHATSAPP_NUMBER: string = env.supportWhatsappNumber;

export function getMaxUsersForPlan(plan: PlanId): number {
  const maxStaff = PLAN_LIMITS[plan].maxStaff;
  if (maxStaff === null) return 50;
  return 1 + maxStaff;
}

export function isPlanExpired(planExpiresAt?: { seconds: number } | null): boolean {
  if (!planExpiresAt || typeof planExpiresAt.seconds !== 'number') return false;
  return planExpiresAt.seconds * 1000 < Date.now();
}

export function getEffectivePlan(
  plan?: PlanId | null,
  planExpiresAt?: { seconds: number } | null
): PlanId {
  const raw: PlanId = plan === 'pro' || plan === 'business' ? plan : 'free';
  if (raw !== 'free' && isPlanExpired(planExpiresAt)) {
    return 'free';
  }
  return raw;
}

export function isAdminUser(user: User | null, hasAdminClaimOrDoc = false): boolean {
  if (!user) return false;
  if (!user.emailVerified) return false;
  if (hasAdminClaimOrDoc) return true;
  if (ADMIN_UIDS.includes(user.uid)) return true;
  if (user.email && ADMIN_EMAILS.includes(user.email.toLowerCase())) {
    return true;
  }
  return false;
}
