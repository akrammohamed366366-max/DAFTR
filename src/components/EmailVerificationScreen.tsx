import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useT } from '../i18n';

interface EmailVerificationScreenProps {
  onVerified: () => void;
}

const CODE_LENGTH = 6;

export const EmailVerificationScreen: React.FC<EmailVerificationScreenProps> = ({ onVerified }) => {
  const {
    user,
    initialVerificationState,
    clearInitialVerificationState,
    sendCodeVerification,
    verifyCode,
    sendLinkVerificationFallback,
    refreshVerificationStatus,
    completePendingShopSetup,
    logout,
  } = useAuth();
  const { t } = useT();

  const [mode, setMode] = useState<'code' | 'link-fallback'>(
    initialVerificationState?.mode ?? 'code'
  );
  const [digits, setDigits] = useState<string[]>(Array(CODE_LENGTH).fill(''));
  const [cooldown, setCooldown] = useState<number>(initialVerificationState?.cooldownSeconds ?? 0);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [checkingLink, setCheckingLink] = useState(false);
  const [settingUpShop, setSettingUpShop] = useState(false);
  const [linkSent, setLinkSent] = useState<boolean>(initialVerificationState?.linkSent ?? false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(
    initialVerificationState?.autoFallbackNotice ? t.auth.fallbackAutoNotice : ''
  );

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const submittingRef = useRef(false);

  // Focus first digit box on mount when in code mode
  useEffect(() => {
    if (mode === 'code') {
      inputRefs.current[0]?.focus();
    }
  }, [mode]);

  // Countdown timer for resend button
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const finishVerification = useCallback(async () => {
    setSettingUpShop(true);
    try {
      await completePendingShopSetup();
      clearInitialVerificationState();
      onVerified();
    } catch {
      setError(t.auth.errorGeneric);
      setSettingUpShop(false);
    }
  }, [completePendingShopSetup, clearInitialVerificationState, onVerified, t.auth.errorGeneric]);

  const submitCode = useCallback(
    async (fullCode: string) => {
      if (submittingRef.current) return;
      if (!/^\d{6}$/.test(fullCode)) {
        setError(t.auth.errorInvalidFormat);
        return;
      }
      submittingRef.current = true;
      setVerifying(true);
      setError('');
      setNotice('');
      try {
        const result = await verifyCode(fullCode);
        if (result.ok) {
          await finishVerification();
          return;
        }
        if (result.reason === 'wrong-code') {
          setError(t.auth.errorWrongCode.replace('{remaining}', String(result.remainingAttempts)));
        } else if (result.reason === 'expired') {
          setError(t.auth.errorExpired);
        } else if (result.reason === 'too-many-attempts') {
          setError(t.auth.errorTooManyAttempts);
          setDigits(Array(CODE_LENGTH).fill(''));
          inputRefs.current[0]?.focus();
        } else if (result.reason === 'invalid-format') {
          setError(t.auth.errorInvalidFormat);
        } else {
          setError(t.auth.errorGeneric);
        }
      } finally {
        submittingRef.current = false;
        setVerifying(false);
      }
    },
    [finishVerification, t.auth, verifyCode]
  );

  const handleDigitChange = (index: number, rawValue: string) => {
    const clean = rawValue.replace(/\D/g, '');
    setError('');

    if (!clean) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    // Handle multi-digit input (e.g., mobile OS autofill)
    if (clean.length > 1) {
      const next = [...digits];
      let cursor = index;
      for (const ch of clean) {
        if (cursor >= CODE_LENGTH) break;
        next[cursor] = ch;
        cursor += 1;
      }
      setDigits(next);
      const focusIdx = Math.min(cursor, CODE_LENGTH - 1);
      inputRefs.current[focusIdx]?.focus();
      const joined = next.join('');
      if (joined.length === CODE_LENGTH && /^\d{6}$/.test(joined)) {
        void submitCode(joined);
      }
      return;
    }

    const next = [...digits];
    next[index] = clean;
    setDigits(next);

    if (index < CODE_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }

    const joined = next.join('');
    if (joined.length === CODE_LENGTH && /^\d{6}$/.test(joined)) {
      void submitCode(joined);
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const next = [...digits];
        next[index] = '';
        setDigits(next);
        return;
      }
      if (index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
      return;
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
      return;
    }
    if (e.key === 'ArrowRight' && index < CODE_LENGTH - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, CODE_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    const next = Array(CODE_LENGTH).fill('');
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i];
    }
    setDigits(next);
    setError('');
    const focusIdx = Math.min(pasted.length, CODE_LENGTH - 1);
    inputRefs.current[focusIdx]?.focus();
    if (pasted.length === CODE_LENGTH) {
      void submitCode(pasted);
    }
  };

  const handleResendCode = async () => {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setError('');
    setNotice('');
    try {
      const outcome = await sendCodeVerification();
      if (outcome.ok) {
        setCooldown(outcome.cooldownSeconds);
        setDigits(Array(CODE_LENGTH).fill(''));
        setNotice(t.auth.codeSentNotice);
        inputRefs.current[0]?.focus();
      } else if (outcome.reason === 'already-verified') {
        await finishVerification();
      } else if (outcome.reason === 'cooldown') {
        setCooldown(outcome.retryAfterSeconds);
        setError(t.auth.errorCooldown.replace('{seconds}', String(outcome.retryAfterSeconds)));
      } else if (outcome.reason === 'hourly-limit') {
        setCooldown(outcome.retryAfterSeconds);
        setError(t.auth.errorHourlyLimit);
      } else {
        // Automatic fallback to Firebase verification link
        try {
          await sendLinkVerificationFallback();
          setLinkSent(true);
        } catch {
          setLinkSent(false);
        }
        setMode('link-fallback');
        setCooldown(60);
        setNotice(t.auth.fallbackAutoNotice);
      }
    } finally {
      setResending(false);
    }
  };

  const handleSendLink = async () => {
    if (resending) return;
    setResending(true);
    setError('');
    setNotice('');
    try {
      await sendLinkVerificationFallback();
      setLinkSent(true);
      setCooldown(60);
      setNotice(t.auth.fallbackLinkSent);
    } catch {
      setError(t.auth.errorGeneric);
    } finally {
      setResending(false);
    }
  };

  const handleCheckLink = async () => {
    if (checkingLink) return;
    setCheckingLink(true);
    setError('');
    setNotice('');
    try {
      const verified = await refreshVerificationStatus();
      if (verified) {
        await finishVerification();
      } else {
        setError(t.auth.fallbackNotVerifiedYet);
      }
    } catch {
      setError(t.auth.errorGeneric);
    } finally {
      setCheckingLink(false);
    }
  };

  const joinedCode = digits.join('');

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="font-headline text-[22px] leading-[28px] font-bold text-light-on-surface">
          {mode === 'code' ? t.auth.verifyTitle : t.auth.fallbackTitle}
        </h1>
        <p className="text-[14px] text-light-on-surface-variant">
          {mode === 'code' ? t.auth.verifySubtitle : t.auth.fallbackBody}
        </p>
        {user?.email && (
          <p dir="ltr" className="text-[14px] font-semibold text-light-on-surface text-start">
            {user.email}
          </p>
        )}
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

      {mode === 'code' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitCode(joinedCode);
          }}
          className="flex flex-col gap-4"
        >
          <div dir="ltr" className="grid grid-cols-6 gap-2">
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(el) => {
                  inputRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={CODE_LENGTH}
                autoComplete={index === 0 ? 'one-time-code' : 'off'}
                aria-label={t.auth.verifyDigitLabel.replace('{index}', String(index + 1))}
                value={digit}
                disabled={verifying || settingUpShop}
                onChange={(e) => handleDigitChange(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                onPaste={handlePaste}
                className="w-full h-[52px] text-center font-label text-[20px] font-bold tabular-nums rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface focus:border-light-primary focus:outline-none disabled:opacity-60"
              />
            ))}
          </div>

          <button
            type="submit"
            disabled={verifying || settingUpShop || joinedCode.length !== CODE_LENGTH}
            className="w-full min-h-[48px] rounded-md bg-light-primary text-light-on-primary font-label text-[15px] font-semibold disabled:opacity-60"
          >
            {settingUpShop
              ? t.auth.pendingShopCreating
              : verifying
              ? t.auth.verifying
              : t.auth.verifyBtn}
          </button>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={cooldown > 0 || resending || settingUpShop}
              onClick={() => void handleResendCode()}
              className="font-label text-[13px] font-semibold text-light-primary hover:underline disabled:text-light-on-surface-variant disabled:no-underline min-h-[40px] tabular-nums"
            >
              {cooldown > 0
                ? t.auth.resendCountdown.replace('{seconds}', String(cooldown))
                : t.auth.resendBtn}
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('link-fallback');
                setError('');
                setNotice('');
                if (!linkSent) {
                  void handleSendLink();
                }
              }}
              className="font-label text-[12px] font-medium text-light-on-surface-variant hover:underline min-h-[40px]"
            >
              {t.auth.useLinkFallback}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            disabled={checkingLink || settingUpShop}
            onClick={() => void handleCheckLink()}
            className="w-full min-h-[48px] rounded-md bg-light-primary text-light-on-primary font-label text-[15px] font-semibold disabled:opacity-60"
          >
            {settingUpShop
              ? t.auth.pendingShopCreating
              : checkingLink
              ? t.auth.verifying
              : t.auth.fallbackCheckBtn}
          </button>

          <button
            type="button"
            disabled={cooldown > 0 || resending || settingUpShop}
            onClick={() => void handleSendLink()}
            className="w-full min-h-[44px] rounded-md border border-light-outline-variant bg-light-surface text-light-on-surface font-label text-[14px] font-semibold disabled:opacity-60 tabular-nums"
          >
            {cooldown > 0
              ? t.auth.resendCountdown.replace('{seconds}', String(cooldown))
              : t.auth.fallbackSendLink}
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('code');
              setError('');
              setNotice('');
            }}
            className="text-start font-label text-[12px] font-medium text-light-primary hover:underline min-h-[36px]"
          >
            {t.auth.backToCode}
          </button>
        </div>
      )}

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
