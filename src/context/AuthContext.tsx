import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { isAdminUser } from '../config/plans';
import { app, auth, clearAppLocalStorage, clearLocalOfflineData, db } from '../lib/firebase';
import { createShopForOwner } from '../lib/ledgerApi';
import { invalidateReportsCache } from '../lib/reportsApi';

const PENDING_SHOP_KEY_PREFIX = 'daftar_pending_shop_';

function readPendingShop(uid: string | null): string | null {
  if (!uid) return null;
  try {
    const val = localStorage.getItem(`${PENDING_SHOP_KEY_PREFIX}${uid}`);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function writePendingShop(uid: string, shopName: string): void {
  try {
    localStorage.setItem(`${PENDING_SHOP_KEY_PREFIX}${uid}`, shopName.trim());
  } catch {
    // Ignore storage quota errors
  }
}

function clearPendingShop(uid: string): void {
  try {
    localStorage.removeItem(`${PENDING_SHOP_KEY_PREFIX}${uid}`);
  } catch {
    // Ignore storage errors
  }
}

export type SendCodeOutcome =
  | { ok: true; cooldownSeconds: number }
  | { ok: false; reason: 'already-verified' }
  | { ok: false; reason: 'cooldown' | 'hourly-limit'; retryAfterSeconds: number }
  | { ok: false; reason: 'fallback' };

export type VerifyCodeOutcome =
  | { ok: true }
  | { ok: false; reason: 'wrong-code'; remainingAttempts: number }
  | { ok: false; reason: 'expired' | 'too-many-attempts' | 'invalid-format' | 'unknown' };

export interface InitialVerificationState {
  mode: 'code' | 'link-fallback';
  cooldownSeconds: number;
  autoFallbackNotice: boolean;
  linkSent: boolean;
}

interface CallableErrorLike {
  code?: string;
  message?: string;
  details?: {
    reason?: string;
    retryAfterSeconds?: number;
    remainingAttempts?: number;
  };
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  isGoogleUser: boolean;
  emailVerifiedByCode: boolean;
  isEmailVerified: boolean;
  verificationCheckReady: boolean;
  pendingShopName: string | null;
  initialVerificationState: InitialVerificationState | null;
  clearInitialVerificationState: () => void;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: (shopName?: string) => Promise<void>;
  signup: (
    email: string,
    password: string,
    shopName: string,
    skipShopCreation?: boolean
  ) => Promise<void>;
  logout: (clearLocalData?: boolean) => Promise<void>;
  sendCodeVerification: () => Promise<SendCodeOutcome>;
  verifyCode: (code: string) => Promise<VerifyCodeOutcome>;
  sendLinkVerificationFallback: () => Promise<void>;
  refreshVerificationStatus: () => Promise<boolean>;
  completePendingShopSetup: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function getFunctionsClient() {
  const { getFunctions, httpsCallable } = await import('firebase/functions');
  const fns = getFunctions(app, 'us-central1');
  return { fns, httpsCallable };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [hasAdminClaimOrDoc, setHasAdminClaimOrDoc] = useState(false);
  const [emailVerifiedByCode, setEmailVerifiedByCode] = useState(false);
  const [verificationCheckReady, setVerificationCheckReady] = useState(false);
  const [pendingShopName, setPendingShopName] = useState<string | null>(null);
  const [initialVerificationState, setInitialVerificationState] =
    useState<InitialVerificationState | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);

      if (!firebaseUser) {
        setHasAdminClaimOrDoc(false);
        setEmailVerifiedByCode(false);
        setVerificationCheckReady(true);
        setPendingShopName(null);
        setInitialVerificationState(null);
        return;
      }

      setPendingShopName(readPendingShop(firebaseUser.uid));

      const isGoogle = firebaseUser.providerData.some((p) => p.providerId === 'google.com');
      if (firebaseUser.emailVerified || isGoogle) {
        setEmailVerifiedByCode(false);
        setVerificationCheckReady(true);
      } else {
        setVerificationCheckReady(false);
      }

      void (async () => {
        if (firebaseUser.emailVerified) {
          try {
            const tokenRes = await firebaseUser.getIdTokenResult();
            if (tokenRes.claims?.admin === true) {
              setHasAdminClaimOrDoc(true);
            } else {
              const snap = await getDoc(doc(db, 'admins', firebaseUser.uid));
              setHasAdminClaimOrDoc(snap.exists());
            }
          } catch {
            setHasAdminClaimOrDoc(false);
          }
        } else {
          setHasAdminClaimOrDoc(false);
        }

        if (!firebaseUser.emailVerified && !isGoogle) {
          try {
            const userDocSnap = await getDoc(doc(db, 'users', firebaseUser.uid));
            setEmailVerifiedByCode(
              userDocSnap.exists() && userDocSnap.data()?.emailVerifiedByCode === true
            );
          } catch {
            // Offline or doc not created yet
            setEmailVerifiedByCode(false);
          } finally {
            setVerificationCheckReady(true);
          }
        }
      })();
    });
    return unsub;
  }, []);

  const isAdmin = useMemo(
    () => isAdminUser(user, hasAdminClaimOrDoc),
    [user, hasAdminClaimOrDoc]
  );

  const isGoogleUser = useMemo(
    () => user?.providerData?.some((p) => p.providerId === 'google.com') ?? false,
    [user]
  );

  const isEmailVerified = useMemo(
    () => Boolean(user?.emailVerified || emailVerifiedByCode),
    [user?.emailVerified, emailVerifiedByCode]
  );

  const sendCodeVerification = useCallback(async (): Promise<SendCodeOutcome> => {
    try {
      const { fns, httpsCallable } = await getFunctionsClient();
      const sendVerificationCodeFn = httpsCallable<
        undefined,
        { sent: boolean; cooldownSeconds?: number }
      >(fns, 'sendVerificationCode');
      const res = await sendVerificationCodeFn();
      const cooldownSeconds =
        typeof res.data?.cooldownSeconds === 'number' ? res.data.cooldownSeconds : 60;
      return { ok: true, cooldownSeconds };
    } catch (err) {
      const e = err as CallableErrorLike;
      const reason = e?.details?.reason || e?.message || '';
      if (reason === 'already-verified') {
        return { ok: false, reason: 'already-verified' };
      }
      if (reason === 'cooldown') {
        const retry =
          typeof e?.details?.retryAfterSeconds === 'number' ? e.details.retryAfterSeconds : 60;
        return { ok: false, reason: 'cooldown', retryAfterSeconds: retry };
      }
      if (reason === 'hourly-limit') {
        const retry =
          typeof e?.details?.retryAfterSeconds === 'number' ? e.details.retryAfterSeconds : 300;
        return { ok: false, reason: 'hourly-limit', retryAfterSeconds: retry };
      }
      return { ok: false, reason: 'fallback' };
    }
  }, []);

  const verifyCode = useCallback(async (code: string): Promise<VerifyCodeOutcome> => {
    const clean = code.trim();
    if (!/^\d{6}$/.test(clean)) {
      return { ok: false, reason: 'invalid-format' };
    }
    try {
      const { fns, httpsCallable } = await getFunctionsClient();
      const verifyEmailCodeFn = httpsCallable<{ code: string }, { verified: boolean }>(
        fns,
        'verifyEmailCode'
      );
      const res = await verifyEmailCodeFn({ code: clean });
      if (res.data?.verified) {
        setEmailVerifiedByCode(true);
        if (auth.currentUser) {
          try {
            await auth.currentUser.getIdToken(true);
          } catch {
            // Token refresh is optional when emailVerifiedByCode is set in Firestore
          }
        }
        return { ok: true };
      }
      return { ok: false, reason: 'unknown' };
    } catch (err) {
      const e = err as CallableErrorLike;
      const reason = e?.details?.reason || e?.message || '';
      if (reason === 'wrong-code') {
        const remaining =
          typeof e?.details?.remainingAttempts === 'number' ? e.details.remainingAttempts : 0;
        return { ok: false, reason: 'wrong-code', remainingAttempts: remaining };
      }
      if (reason === 'expired' || reason === 'no-code') {
        return { ok: false, reason: 'expired' };
      }
      if (reason === 'too-many-attempts') {
        return { ok: false, reason: 'too-many-attempts' };
      }
      if (reason === 'invalid-format') {
        return { ok: false, reason: 'invalid-format' };
      }
      return { ok: false, reason: 'unknown' };
    }
  }, []);

  const sendLinkVerificationFallback = useCallback(async (): Promise<void> => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  }, []);

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    await current.reload();
    try {
      await current.getIdToken(true);
    } catch {
      // Ignore offline refresh error
    }
    setUser(auth.currentUser);
    if (auth.currentUser?.emailVerified) {
      return true;
    }
    try {
      const snap = await getDoc(doc(db, 'users', current.uid));
      const verifiedByCode = snap.exists() && snap.data()?.emailVerifiedByCode === true;
      setEmailVerifiedByCode(verifiedByCode);
      return verifiedByCode;
    } catch {
      return false;
    }
  }, []);

  const completePendingShopSetup = useCallback(async (): Promise<void> => {
    const current = auth.currentUser;
    if (!current) return;
    const savedName = readPendingShop(current.uid);
    if (!savedName) return;
    await createShopForOwner(current.uid, savedName, current.email ?? '');
    clearPendingShop(current.uid);
    setPendingShopName(null);
  }, []);

  const clearInitialVerificationState = useCallback(() => {
    setInitialVerificationState(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      authReady,
      isAdmin,
      isGoogleUser,
      emailVerifiedByCode,
      isEmailVerified,
      verificationCheckReady,
      pendingShopName,
      initialVerificationState,
      clearInitialVerificationState,
      login: async (email, password) => {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      },
      loginWithGoogle: async (shopName?: string) => {
        const provider = new GoogleAuthProvider();
        const cred = await signInWithPopup(auth, provider);
        const trimmedName = shopName?.trim();
        if (trimmedName) {
          const directSnap = await getDoc(doc(db, 'shops', cred.user.uid)).catch(() => null);
          let hasExistingShop = Boolean(directSnap && directSnap.exists());
          if (!hasExistingShop) {
            const existingSnap = await getDocs(
              query(
                collection(db, 'shops'),
                where('ownerId', '==', cred.user.uid),
                limit(1)
              )
            ).catch(() => null);
            hasExistingShop = Boolean(existingSnap && !existingSnap.empty);
          }
          if (!hasExistingShop) {
            await createShopForOwner(cred.user.uid, trimmedName, cred.user.email ?? '');
          }
        }
      },
      signup: async (email, password, shopName, skipShopCreation = false) => {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (!skipShopCreation && shopName.trim()) {
          writePendingShop(cred.user.uid, shopName.trim());
          setPendingShopName(shopName.trim());
        }

        // Prefer 6-digit Cloud Function code; automatically fall back to verification link if unavailable
        const sendOutcome = await sendCodeVerification();
        if (sendOutcome.ok) {
          setInitialVerificationState({
            mode: 'code',
            cooldownSeconds: sendOutcome.cooldownSeconds,
            autoFallbackNotice: false,
            linkSent: false,
          });
        } else if (sendOutcome.reason === 'cooldown' || sendOutcome.reason === 'hourly-limit') {
          setInitialVerificationState({
            mode: 'code',
            cooldownSeconds: sendOutcome.retryAfterSeconds,
            autoFallbackNotice: false,
            linkSent: false,
          });
        } else if (sendOutcome.reason === 'already-verified') {
          if (!skipShopCreation && shopName.trim()) {
            await createShopForOwner(cred.user.uid, shopName.trim(), cred.user.email ?? email);
            clearPendingShop(cred.user.uid);
            setPendingShopName(null);
          }
          setInitialVerificationState(null);
        } else {
          let linkSent = false;
          try {
            await sendEmailVerification(cred.user);
            linkSent = true;
          } catch {
            linkSent = false;
          }
          setInitialVerificationState({
            mode: 'link-fallback',
            cooldownSeconds: 60,
            autoFallbackNotice: true,
            linkSent,
          });
        }
      },
      logout: async (clearLocalData = false) => {
        invalidateReportsCache();
        clearAppLocalStorage();
        setHasAdminClaimOrDoc(false);
        setEmailVerifiedByCode(false);
        setPendingShopName(null);
        setInitialVerificationState(null);
        await signOut(auth);
        if (clearLocalData) {
          await clearLocalOfflineData();
          if (typeof window !== 'undefined') {
            window.location.replace('/login');
          }
        }
      },
      sendCodeVerification,
      verifyCode,
      sendLinkVerificationFallback,
      refreshVerificationStatus,
      completePendingShopSetup,
    }),
    [
      user,
      authReady,
      isAdmin,
      isGoogleUser,
      emailVerifiedByCode,
      isEmailVerified,
      verificationCheckReady,
      pendingShopName,
      initialVerificationState,
      clearInitialVerificationState,
      sendCodeVerification,
      verifyCode,
      sendLinkVerificationFallback,
      refreshVerificationStatus,
      completePendingShopSetup,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
