import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  ActionCodeSettings,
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
import { STORAGE_KEYS } from '../config/brand';
import { env } from '../config/env';
import { isAdminUser } from '../config/plans';
import { auth, clearAppLocalStorage, clearLocalOfflineData, db } from '../lib/firebase';
import { createShopForOwner } from '../lib/ledgerApi';
import { invalidateReportsCache } from '../lib/reportsApi';

const PENDING_SHOP_KEY_PREFIX = STORAGE_KEYS.pendingShopPrefix;
const RESEND_COOLDOWN_SECONDS = 60;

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

export function getAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return 'unknown';
}

function logAuthError(context: string, err: unknown): string {
  const code = getAuthErrorCode(err);
  console.error(`[daftr] ${context}: ${code}`, err);
  return code;
}

function getContinueActionCodeSettings(): ActionCodeSettings | undefined {
  if (typeof window === 'undefined') return undefined;
  const host = window.location.hostname.toLowerCase();
  const projectId = env.firebase.projectId.toLowerCase();
  const authDomain = env.firebase.authDomain.toLowerCase();
  const isAuthorizedOrigin =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === authDomain ||
    host === `${projectId}.firebaseapp.com` ||
    host === `${projectId}.web.app`;
  if (!isAuthorizedOrigin) {
    return undefined;
  }
  return {
    url: `${window.location.origin}/login`,
    handleCodeInApp: false,
  };
}

async function sendVerificationLinkWithFallback(firebaseUser: User): Promise<void> {
  const settings = getContinueActionCodeSettings();
  if (!settings) {
    await sendEmailVerification(firebaseUser);
    return;
  }
  try {
    await sendEmailVerification(firebaseUser, settings);
  } catch (err) {
    const code = logAuthError('sendEmailVerification (continueUrl)', err);
    if (
      code === 'auth/unauthorized-continue-uri' ||
      code === 'auth/invalid-continue-uri' ||
      code === 'auth/missing-continue-uri'
    ) {
      await sendEmailVerification(firebaseUser);
      return;
    }
    throw err;
  }
}

export interface InitialVerificationState {
  cooldownSeconds: number;
  linkSent: boolean;
  errorCode: string | null;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  isGoogleUser: boolean;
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
  resendVerificationEmail: () => Promise<void>;
  refreshVerificationStatus: (options?: { forceTokenRefresh?: boolean }) => Promise<boolean>;
  completePendingShopSetup: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [emailVerifiedState, setEmailVerifiedState] = useState(false);
  const [hasAdminClaimOrDoc, setHasAdminClaimOrDoc] = useState(false);
  const [pendingShopName, setPendingShopName] = useState<string | null>(null);
  const [initialVerificationState, setInitialVerificationState] =
    useState<InitialVerificationState | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);

      if (!firebaseUser) {
        setEmailVerifiedState(false);
        setHasAdminClaimOrDoc(false);
        setPendingShopName(null);
        setInitialVerificationState(null);
        return;
      }

      setPendingShopName(readPendingShop(firebaseUser.uid));
      setEmailVerifiedState(Boolean(firebaseUser.emailVerified));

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

  const isEmailVerified = emailVerifiedState;

  const resendVerificationEmail = useCallback(async (): Promise<void> => {
    const current = auth.currentUser;
    if (!current) return;
    try {
      await sendVerificationLinkWithFallback(current);
    } catch (err) {
      logAuthError('resendVerificationEmail', err);
      throw err;
    }
  }, []);

  const refreshVerificationStatus = useCallback(
    async (options?: { forceTokenRefresh?: boolean }): Promise<boolean> => {
      const current = auth.currentUser;
      if (!current) return false;
      const forceRefresh = options?.forceTokenRefresh ?? true;

      try {
        await current.reload();
      } catch (err) {
        logAuthError('reloadUser', err);
        throw err;
      }

      const refreshedUser = auth.currentUser;
      const verified = Boolean(refreshedUser?.emailVerified);

      // Refresh token claims when requested (manual click) or as soon as verification flips true
      if (refreshedUser && (forceRefresh || verified)) {
        try {
          await refreshedUser.getIdToken(true);
        } catch (err) {
          logAuthError('getIdToken(true)', err);
          if (verified) {
            throw err;
          }
        }
      }

      setUser(auth.currentUser);
      setEmailVerifiedState(verified);
      return verified;
    },
    []
  );

  const completePendingShopSetup = useCallback(async (): Promise<void> => {
    const current = auth.currentUser;
    if (!current || !current.emailVerified) return;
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
      isEmailVerified,
      verificationCheckReady: authReady,
      pendingShopName,
      initialVerificationState,
      clearInitialVerificationState,
      login: async (email, password) => {
        try {
          const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
          setEmailVerifiedState(Boolean(cred.user.emailVerified));
          if (!cred.user.emailVerified) {
            setInitialVerificationState({
              cooldownSeconds: 0,
              linkSent: true,
              errorCode: null,
            });
          }
        } catch (err) {
          logAuthError('login', err);
          throw err;
        }
      },
      loginWithGoogle: async (shopName?: string) => {
        try {
          const provider = new GoogleAuthProvider();
          const cred = await signInWithPopup(auth, provider);
          setEmailVerifiedState(Boolean(cred.user.emailVerified));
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
        } catch (err) {
          logAuthError('loginWithGoogle', err);
          throw err;
        }
      },
      signup: async (email, password, shopName, skipShopCreation = false) => {
        let cred;
        try {
          cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        } catch (err) {
          logAuthError('signup', err);
          throw err;
        }

        setEmailVerifiedState(Boolean(cred.user.emailVerified));
        if (!skipShopCreation && shopName.trim()) {
          writePendingShop(cred.user.uid, shopName.trim());
          setPendingShopName(shopName.trim());
        }

        if (cred.user.emailVerified) {
          if (!skipShopCreation && shopName.trim()) {
            await createShopForOwner(cred.user.uid, shopName.trim(), cred.user.email ?? email);
            clearPendingShop(cred.user.uid);
            setPendingShopName(null);
          }
          setInitialVerificationState(null);
          return;
        }

        try {
          await sendVerificationLinkWithFallback(cred.user);
          setInitialVerificationState({
            cooldownSeconds: RESEND_COOLDOWN_SECONDS,
            linkSent: true,
            errorCode: null,
          });
        } catch (err) {
          const code = logAuthError('signup sendEmailVerification', err);
          setInitialVerificationState({
            cooldownSeconds: 0,
            linkSent: false,
            errorCode: code,
          });
        }
      },
      logout: async (clearLocalData = false) => {
        invalidateReportsCache();
        clearAppLocalStorage();
        setEmailVerifiedState(false);
        setHasAdminClaimOrDoc(false);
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
      resendVerificationEmail,
      refreshVerificationStatus,
      completePendingShopSetup,
    }),
    [
      user,
      authReady,
      isAdmin,
      isGoogleUser,
      isEmailVerified,
      pendingShopName,
      initialVerificationState,
      clearInitialVerificationState,
      resendVerificationEmail,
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
