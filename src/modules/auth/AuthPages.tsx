import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { apiFetch, ApiError } from '../../services/api';
import { getDefaultDashboardPath, validatePasswordStrength } from '../../utils/rbac';

const ROLE_PRESETS = [
  { role: 'Admin', email: 'admin.cse@studsrm.edu', scope: 'Platform & academic governance' },
  { role: 'HOD', email: 'hod.cse@studsrm.edu', scope: 'CSE overview, quality & approvals' },
  { role: 'Mentor', email: 'mentor.cse@studsrm.edu', scope: 'Batch 2024-2028 & 2023-2027 Sec A' },
  { role: 'Faculty', email: 'faculty.cse@studsrm.edu', scope: 'Assigned sections & courses' },
  { role: 'Student', email: 'ra2411003050218ist@gmail.com', scope: 'RA2411003050218 · B.Tech CSE' },
];

export function LoginPage() {
  const { login, loginWithGoogle, user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const [email, setEmail] = useState('admin.cse@studsrm.edu');
  const [password, setPassword] = useState('StudSRM@2026');
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsVerification, setNeedsVerification] = useState(false);

  useEffect(() => {
    if (user) {
      navigate(getDefaultDashboardPath(user.roles), { replace: true });
    }
  }, [user, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNeedsVerification(false);
    setSubmitting(true);
    try {
      const signedIn = await login(email.trim(), password);
      navigate(getDefaultDashboardPath(signedIn.roles), { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PENDING_VERIFICATION') {
        setNeedsVerification(true);
      }
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleSubmitting(true);
    try {
      const signedIn = await loginWithGoogle();
      navigate(getDefaultDashboardPath(signedIn.roles), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleQuickRoleSignIn = async (presetEmail: string) => {
    setEmail(presetEmail);
    setPassword('StudSRM@2026');
    setError(null);
    setNeedsVerification(false);
    setSubmitting(true);
    try {
      const signedIn = await login(presetEmail, 'StudSRM@2026');
      navigate(getDefaultDashboardPath(signedIn.roles), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quick sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <header className="h-16 px-6 lg:px-10 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
          StudSRM
        </span>
        <div className="flex items-center gap-4">
          <Link
            to="/verify-email"
            className="text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white whitespace-nowrap"
          >
            Verify Account
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <div className="flex-1 grid lg:grid-cols-12 max-w-[1440px] w-full mx-auto">
        {/* Left Institutional Overview */}
        <section className="lg:col-span-6 p-8 lg:p-14 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
          <div>
            <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
              Computer Science and Engineering · StudSRM 2.0
            </p>
            <h1 className="font-display text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 dark:text-white mt-3 max-w-xl [text-wrap:balance]">
              Departmental Student Identity &amp; Academic Data Platform
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-4 max-w-xl leading-relaxed">
              Centralized, register-number-anchored student records, class-scoped mentor workflows,
              validated Excel/CSV imports, dynamic custom fields, and full departmental auditability.
            </p>

            {/* Quick Role Access Directory for immediate verification of all 5 dashboards */}
            <div className="mt-10 pt-8 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-baseline justify-between gap-4 mb-4">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Provisioned Departmental Accounts
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  Real PostgreSQL Auth
                </span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden">
                {ROLE_PRESETS.map((preset) => (
                  <div
                    key={preset.email}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-white dark:hover:bg-slate-900 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {preset.role}
                        </span>
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 truncate">
                          {preset.scope}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-slate-600 dark:text-slate-400 truncate mt-0.5">
                        {preset.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQuickRoleSignIn(preset.email)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 transition-colors whitespace-nowrap shrink-0"
                    >
                      Sign in as {preset.role}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 mt-8">
            Independent CSE Academic Ledger · Zero external university ERP dependency
          </p>
        </section>

        {/* Right Sign-In Form */}
        <section className="lg:col-span-6 p-8 lg:p-14 flex items-center justify-center">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8">
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Sign in to StudSRM
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Use your provisioned institutional email address.
            </p>

            {error && (
              <div
                role="alert"
                className="mt-5 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-sm text-rose-800 dark:text-rose-200"
              >
                <p>{error}</p>
                {needsVerification && (
                  <Link
                    to="/verify-email"
                    className="inline-flex items-center gap-1 mt-2 text-xs font-semibold underline"
                  >
                    Go to Email Verification &amp; Password Setup
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Institutional Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="RA2411003050218ist@gmail.com"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Password
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {submitting ? 'Signing in...' : 'Sign in'}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3">
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              <span className="text-xs text-slate-400">or</span>
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
            </div>

            <button
              type="button"
              disabled={googleSubmitting}
              onClick={handleGoogleSignIn}
              className="w-full py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {googleSubmitting ? 'Connecting to Google...' : 'Continue with Institutional Google'}
            </button>

            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>Newly provisioned student?</span>
              <Link
                to="/verify-email"
                className="font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
              >
                Verify email &amp; activate
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const [token, setToken] = useState(searchParams.get('token') || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pendingItems, setPendingItems] = useState<
    Array<{ email: string; token: string; expiresAt: string }>
  >([]);
  const [loadingPending, setLoadingPending] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successEmail, setSuccessEmail] = useState<string | null>(null);

  const strength = validatePasswordStrength(password);

  useEffect(() => {
    apiFetch<{ items: Array<{ email: string; token: string; expiresAt: string }> }>(
      '/auth/dev-pending-verifications',
      { skipAuthRefresh: true }
    )
      .then((res) => setPendingItems(res.items || []))
      .catch(() => setPendingItems([]))
      .finally(() => setLoadingPending(false));
  }, [successEmail]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!strength.valid) {
      setError(strength.errors.join(' '));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ email: string }>('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: token.trim(), password }),
        skipAuthRefresh: true,
      });
      setSuccessEmail(res.email);
      setToken('');
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 p-6 sm:p-10 flex flex-col items-center justify-center">
      <div className="w-full max-w-4xl grid md:grid-cols-12 gap-6">
        <div className="md:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8">
          <div className="flex items-center justify-between">
            <Link
              to="/login"
              className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
            >
              Back to Sign in
            </Link>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Account Activation
            </span>
          </div>

          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-4">
            Verify Institutional Email
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Confirm mailbox ownership and set your account password to move from Pending
            Verification to Active.
          </p>

          {successEmail && (
            <div className="mt-5 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-900 dark:text-emerald-200">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Account Activated</span>
              </div>
              <p className="mt-1 text-xs">
                <span className="font-mono">{successEmail}</span> is now verified and active.
              </p>
              <Link
                to="/login"
                className="inline-block mt-3 text-xs font-semibold underline"
              >
                Proceed to Sign In
              </Link>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-5 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-sm text-rose-800 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="verify-token"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Verification Token
              </label>
              <input
                id="verify-token"
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste verification token"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div>
              <label
                htmlFor="verify-password"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Set Account Password
              </label>
              <input
                id="verify-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 chars, upper, lower, digit, symbol"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
              {password.length > 0 && (
                <div className="mt-2 space-y-1">
                  <div className="flex gap-1 h-1.5">
                    {[1, 2, 3, 4, 5].map((lvl) => (
                      <div
                        key={lvl}
                        className={`flex-1 rounded-full ${
                          strength.score >= lvl
                            ? strength.score >= 5
                              ? 'bg-emerald-600'
                              : 'bg-amber-500'
                            : 'bg-slate-200 dark:bg-slate-800'
                        }`}
                      />
                    ))}
                  </div>
                  {!strength.valid && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {strength.errors[0]}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="verify-confirm"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Confirm Password
              </label>
              <input
                id="verify-confirm"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {submitting ? 'Activating Account...' : 'Verify Email & Activate Account'}
            </button>
          </form>
        </div>

        {/* Dev-only verification mailbox when SMTP is unconfigured */}
        <aside className="md:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-semibold">Development Verification Mailbox</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
            When institutional SMTP is not configured in development, pending verification tokens
            appear here instead of silently activating accounts.
          </p>

          <div className="mt-4 space-y-2.5 max-h-96 overflow-y-auto">
            {loadingPending ? (
              <p className="text-xs text-slate-500">Loading pending accounts...</p>
            ) : pendingItems.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All provisioned accounts have been verified.
              </p>
            ) : (
              pendingItems.map((item) => (
                <div
                  key={item.token}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                >
                  <p className="text-xs font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                    {item.email}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-slate-500 truncate">
                      {item.token.slice(0, 14)}...
                    </span>
                    <button
                      type="button"
                      onClick={() => setToken(item.token)}
                      className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap"
                    >
                      Use token
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string; devResetToken?: string }>(
        '/auth/forgot-password',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
          skipAuthRefresh: true,
        }
      );
      setMessage(res.message);
      if (res.devResetToken) {
        setToken(res.devResetToken);
      }
      setStep('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
        skipAuthRefresh: true,
      });
      setMessage(res.message);
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 p-6 flex items-center justify-center">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8">
        <div className="flex items-center justify-between">
          <Link
            to="/login"
            className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
          >
            Back to Sign in
          </Link>
          <KeyRound className="w-4 h-4 text-slate-400" />
        </div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-4">
          Password Recovery
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {step === 'request'
            ? 'Enter your institutional email to issue a time-limited recovery token.'
            : 'Enter your recovery token and choose a new strong password.'}
        </p>

        {message && (
          <div className="mt-4 p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200">
            {message}
          </div>
        )}
        {error && (
          <div className="mt-4 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200">
            {error}
          </div>
        )}

        {step === 'request' ? (
          <form onSubmit={handleRequest} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="forgot-email"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Institutional Email
              </label>
              <input
                id="forgot-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-semibold"
            >
              {busy ? 'Issuing token...' : 'Send Recovery Token'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleReset} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="reset-token"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Recovery Token
              </label>
              <input
                id="reset-token"
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="reset-password"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                New Password
              </label>
              <input
                id="reset-password"
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-semibold"
            >
              {busy ? 'Updating password...' : 'Reset Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
