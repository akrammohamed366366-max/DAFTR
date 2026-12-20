import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getAuthErrorCode, useAuth } from '../context/AuthContext';
import { useT } from '../i18n';

interface EmailVerificationScreenProps {
  onVerified: () => void;
}

const RESEND_COOLDOWN_SECONDS = 60;
const POLL_INTERVAL_MS = 3000;

export const EmailVerificationScreen: React.FC<EmailVerificationScreenProps> = ({ onVerified }) => {
  const {
    user,
    initialVerificationState,
    clearInitialVerificationState,
    resendVerificationEmail,
    refreshVerificationStatus,
    completePendingShopSetup,
    logout,
  } = useAuth();
  const { t } = useT();

  const mapFriendlyError = useCallback(
    (code: string | null | undefined): string => {
      if (code === 'auth/too-many-requests') {
        return t.auth.errorTooManyRequests;
      }
      if (code === 'auth/network-request-failed') {
        return t.auth.errorNetwork;
      }
      if (
        code === 'auth/unauthorized-continue-uri' ||
        code === 'auth/invalid-continue-uri' ||
        code === 'auth/missing-continue-uri'
      ) {
        return t.auth.errorUnauthorizedUrl;
      }
      return t.auth.errorSendLinkFailed;
    },
    [
      t.auth.errorNetwork,
      t.auth.errorSendLinkFailed,
      t.auth.errorTooManyRequests,
      t.auth.errorUnauthorizedUrl,
    ]
  );

  const [cooldown, setCooldown] = useState<number>(initialVerificationState?.cooldownSeconds ?? 0);
  const [resending, setResending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [settingUpShop, setSettingUpShop] = useState(false);
  const [error, setError] = useState<string>(() =>
    initialVerificationState?.errorCode ? mapFriendlyError(initialVerificationState.errorCode) : ''
  );
  const [notice, setNotice] = useState<string>(() =>
    initialVerificationState?.linkSent ? t.auth.linkSentNotice : ''
  );

  const checkingRef = useRef(false);
  const completedRef = useRef(false);

  // Countdown timer for resend button
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const finishVerification = useCallback(async () => {
    if (completedRef.current) return;
    completedRef.current = true;
    setSettingUpShop(true);
    setError('');
    try {
      await completePendingShopSetup();
      clearInitialVerificationState();
      onVerified();
    } catch (err) {
      completedRef.current = false;
      const code = getAuthErrorCode(err);
      console.error(`[daftr] completePendingShopSetup: ${code}`, err);
      setError(mapFriendlyError(code));
      setSettingUpShop(false);
    }
  }, [completePendingShopSetup, clearInitialVerificationState, mapFriendlyError, onVerified]);

  const checkVerification = useCallback(
    async (manual: boolean) => {
      if (completedRef.current || checkingRef.current) return;
      checkingRef.current = true;
      if (manual) {
        setChecking(true);
        setError('');
        setNotice('');
      }
      try {
        const verified = await refreshVerificationStatus({ forceTokenRefresh: manual });
        if (verified) {
          await finishVerification();
        } else if (manual) {
          setError(t.auth.notVerifiedYet);
        }
      } catch (err) {
        if (manual) {
          const code = getAuthErrorCode(err);
          setError(code === 'auth/network-request-failed' ? t.auth.errorNetwork : t.auth.errorGeneric);
        }
      } finally {
        checkingRef.current = false;
        if (manual) {
          setChecking(false);
        }
      }
    },
    [finishVerification, refreshVerificationStatus, t.auth.errorGeneric, t.auth.errorNetwork, t.auth.notVerifiedYet]
  );

  // Automatically poll every 3 seconds, on window focus, and on visibilitychange
  useEffect(() => {
    const timer = window.setInterval(() => {
      void checkVerification(false);
    }, POLL_INTERVAL_MS);

    const handleFocus = () => {
      void checkVerification(false);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkVerification(false);
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [checkVerification]);

  const handleResend = async () => {
    if (cooldown > 0 || resending || settingUpShop) return;
    setResending(true);
    setError('');
    setNotice('');
    try {
      await resendVerificationEmail();
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setNotice(t.auth.linkSentNotice);
    } catch (err) {
      const code = getAuthErrorCode(err);
      if (code === 'auth/too-many-requests') {
        setCooldown(RESEND_COOLDOWN_SECONDS);
      }
      setError(mapFriendlyError(code));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="font-headline text-[22px] leading-[28px] font-bold text-light-on-surface">
          {t.auth.verifyTitle}
        </h1>
        <p className="text-[14px] text-light-on-surface-variant">{t.auth.verifyBody}</p>
        {user?.email && (
          <p dir="ltr" className="text-[14px] font-semibold text-light-on-surface text-start">
            {user.email}
          </p>
        )}
        <p className="text-[12px] text-light-on-surface-variant pt-1">{t.auth.verifySpamHint}</p>
      </div>

      {notice && (
        <p className="text-[13px] font-medium text-light-primary border border-light-outline-variant rounded-md bg-light-surface-container-low px-3 py-2">
          {notice}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="text-[13px] font-medium text-danger border border-light-outline-variant rounded-md bg-danger-container px-3 py-2"
        >
          {error}
        </p>
      )}

      <div className="flex flex-col gap-3">
        <button
          type="button"
          disabled={checking || settingUpShop}
          onClick={() => void checkVerification(true)}
          className="w-full min-h-[48px] rounded-md bg-light-primary text-light-on-primary font-label text-[15px] font-semibold disabled:opacity-60"
        >
          {settingUpShop
            ? t.auth.pendingShopCreating
            : checking
            ? t.auth.verifying
            : t.auth.verifyContinueBtn}
        </button>

        <button
          type="button"
          disabled={cooldown > 0 || resending || settingUpShop}
          onClick={() => void handleResend()}
          className="w-full min-h-[44px] rounded-md border border-light-outline-variant bg-light-surface text-light-on-surface font-label text-[14px] font-semibold disabled:opacity-60 tabular-nums"
        >
          {cooldown > 0
            ? t.auth.resendCountdown.replace('{seconds}', String(cooldown))
            : resending
            ? t.auth.resending
            : t.auth.resendBtn}
        </button>
      </div>

      <div className="border-t border-light-outline-variant pt-3">
        <button
          type="button"
          onClick={() => void logout()}
          className="text-start font-label text-[13px] font-medium text-light-on-surface-variant hover:underline min-h-[40px]"
        >
          {t.auth.changeEmailLogout}
        </button>
      </div>
    </div>
  );
};
