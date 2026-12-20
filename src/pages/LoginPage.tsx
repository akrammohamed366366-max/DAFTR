import React, { useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { EmailVerificationScreen } from '../components/EmailVerificationScreen';
import { useAuth } from '../context/AuthContext';
import { useT } from '../i18n';
import { normalizeDigits } from '../lib/numbers';

const LoginPage: React.FC = () => {
  const { user, authReady, isEmailVerified, login, loginWithGoogle, signup } = useAuth();
  const { t, lang, setLang } = useT();
  const navigate = useNavigate();

  const [isSignup, setIsSignup] = useState(false);
  const [joiningViaInvite, setJoiningViaInvite] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shopName, setShopName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const submittingRef = useRef(false);

  const showVerificationScreen = authReady && Boolean(user) && !isEmailVerified;

  if (authReady && user && isEmailVerified) {
    return <Navigate to="/" replace />;
  }

  const getFriendlyAuthError = (err: unknown): string => {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : '';
    if (code === 'auth/too-many-requests') return t.auth.errorTooManyRequests;
    if (code === 'auth/network-request-failed') return t.auth.errorNetwork;
    return t.auth.errorGeneric;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError('');
    if (isSignup && !joiningViaInvite && !shopName.trim()) {
      setError(t.auth.errorShopName);
      return;
    }
    const cleanEmail = normalizeDigits(email).trim();
    submittingRef.current = true;
    setSubmitting(true);
    try {
      if (isSignup) {
        await signup(cleanEmail, password, shopName, joiningViaInvite);
      } else {
        await login(cleanEmail, password);
      }
    } catch (err) {
      setError(getFriendlyAuthError(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (submittingRef.current) return;
    setError('');
    submittingRef.current = true;
    setGoogleLoading(true);
    try {
      const nameToCreate = isSignup && !joiningViaInvite ? shopName.trim() : undefined;
      await loginWithGoogle(nameToCreate);
    } catch (err) {
      setError(getFriendlyAuthError(err));
    } finally {
      submittingRef.current = false;
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface flex flex-col max-w-md mx-auto md:border-x md:border-light-outline-variant">
      <header className="border-b border-light-outline-variant px-3 py-3 flex items-center justify-between">
        <span className="font-headline text-[16px] font-bold text-light-on-surface">
          {t.appName}
        </span>
        <button
          type="button"
          onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
          className="font-label text-[12px] font-medium text-light-primary hover:underline min-h-[44px] px-2"
        >
          {lang === 'ar' ? 'English' : 'العربية'}
        </button>
      </header>

      <main className="flex-1 px-3 pt-6 flex flex-col gap-4">
        {showVerificationScreen ? (
          <EmailVerificationScreen onVerified={() => navigate('/', { replace: true })} />
        ) : (
          <>
            <h1 className="font-headline text-[22px] leading-[28px] font-bold text-light-on-surface">
              {isSignup ? t.auth.signupTitle : t.auth.loginTitle}
            </h1>

            <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
              {isSignup && (
                <label className="flex items-center gap-2 border border-light-outline-variant rounded-md bg-light-surface-container-low px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={joiningViaInvite}
                    onChange={(e) => setJoiningViaInvite(e.target.checked)}
                    className="w-4 h-4 accent-light-primary"
                  />
                  <span className="font-label text-[12px] font-medium text-light-on-surface">
                    {t.auth.joiningAsStaff}
                  </span>
                </label>
              )}

              {isSignup && !joiningViaInvite && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
                    {t.auth.shopName}
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px] focus:border-light-primary focus:outline-none"
                  />
                </label>
              )}

              <label className="flex flex-col gap-1">
                <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
                  {t.auth.email}
                </span>
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px] text-start focus:border-light-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-[12px] font-medium text-light-on-surface-variant">
                  {t.auth.password}
                </span>
                <input
                  type="password"
                  required
                  minLength={6}
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-md bg-light-surface border border-light-outline-variant text-light-on-surface text-[14px] text-start focus:border-light-primary focus:outline-none"
                />
              </label>

              {error && (
                <p
                  role="alert"
                  className="text-[13px] font-medium text-danger border border-light-outline-variant rounded-md bg-danger-container px-3 py-2"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || googleLoading}
                className="w-full min-h-[48px] rounded-md bg-light-primary text-light-on-primary font-label text-[15px] font-semibold disabled:opacity-60"
              >
                {submitting
                  ? t.auth.loading
                  : isSignup
                  ? t.auth.submitSignup
                  : t.auth.submitLogin}
              </button>
            </form>

            <div className="flex items-center gap-3">
              <div className="flex-1 border-t border-light-outline-variant" />
              <span className="font-label text-[12px] text-light-on-surface-variant">
                {t.auth.orDivider}
              </span>
              <div className="flex-1 border-t border-light-outline-variant" />
            </div>

            <button
              type="button"
              disabled={submitting || googleLoading}
              onClick={() => void handleGoogleSignIn()}
              className="w-full min-h-[46px] rounded-md border border-light-outline-variant bg-light-surface text-light-on-surface font-label text-[14px] font-semibold disabled:opacity-60"
            >
              {googleLoading ? t.auth.loading : t.auth.googleSignIn}
            </button>

            <button
              type="button"
              onClick={() => {
                setIsSignup((v) => !v);
                setError('');
              }}
              className="text-start font-label text-[13px] font-medium text-light-primary hover:underline min-h-[44px]"
            >
              {isSignup ? t.auth.switchToLogin : t.auth.switchToSignup}
            </button>
          </>
        )}
      </main>
    </div>
  );
};

export default LoginPage;
