import type { PlanId } from './config/plans';

export type Language = 'ar' | 'en';

export type MemberRole = 'owner' | 'staff';

export interface FirestoreTimestampLike {
  seconds: number;
  nanoseconds: number;
}

export interface Shop {
  id: string;
  name: string;
  city: string;
  currency: string;
  ownerId: string;
  members: Record<string, MemberRole>;
  memberEmails?: Record<string, string>;
  invitedEmails?: string[];
  plan: PlanId;
  planExpiresAt?: FirestoreTimestampLike | null;
  defaultBranchId?: string;
  createdAt?: FirestoreTimestampLike | null;
}

export interface Branch {
  id: string;
  name: string;
  isDefault?: boolean;
  createdAt?: FirestoreTimestampLike | null;
}

export interface StockRecord {
  id: string;
  branchId: string;
  productId: string;
  quantity: number;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface StaffInvite {
  id: string;
  shopId: string;
  shopName: string;
  email: string;
  role: 'staff';
  invitedBy: string;
  status: 'pending' | 'accepted' | 'revoked';
  acceptedByUid?: string;
  createdAt?: FirestoreTimestampLike | null;
}

export type UpgradeRequestStatus = 'pending' | 'approved' | 'rejected';

export interface UpgradeRequest {
  id: string;
  shopId: string;
  shopName: string;
  currentPlan: PlanId;
  requestedPlan: Exclude<PlanId, 'free'>;
  name: string;
  phone: string;
  userEmail?: string;
  requestedByUid: string;
  status: UpgradeRequestStatus;
  createdAt?: FirestoreTimestampLike | null;
  reviewedAt?: FirestoreTimestampLike | null;
}

export interface Product {
  id: string;
  name: string;
  price: number;
  cost: number;
  quantity: number;
  lowStockThreshold: number;
  barcode?: string;
  branchId?: string;
  createdAt?: FirestoreTimestampLike | null;
}

export interface Party {
  id: string;
  name: string;
  phone?: string;
  balance: number;
  lastTransactionAt?: FirestoreTimestampLike | null;
}

export type TransactionType = 'sale' | 'purchase' | 'payment_in' | 'payment_out';
export type PaymentMethod = 'cash' | 'credit';

export interface TransactionItem {
  productId: string;
  name: string;
  qty: number;
  price: number;
  cost: number;
}

export interface LedgerTransaction {
  id: string;
  type: TransactionType;
  items: TransactionItem[];
  total: number;
  paymentMethod: PaymentMethod;
  partyId?: string;
  branchId?: string;
  note?: string;
  cancelled?: boolean;
  createdAt?: FirestoreTimestampLike | null;
}

export interface Expense {
  id: string;
  name: string;
  amount: number;
  branchId?: string;
  date?: FirestoreTimestampLike | null;
  createdAt?: FirestoreTimestampLike | null;
}

export interface DailySummary {
  dayKey: string;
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
  updatedAt?: FirestoreTimestampLike | null;
}
