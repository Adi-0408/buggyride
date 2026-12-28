import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export function LoginPage() {
  const { user, loading, authError, clearAuthError, signIn } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  if (!loading && user) {
    return <Navigate to="/overview" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();
    if (!email.trim() || !password) {
      setLocalError('Please enter both your staff email and password.');
      return;
    }
    setSubmitting(true);
    try {
      await signIn(email, password);
      navigate('/overview', { replace: true });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const errorBanner = localError || authError;

  return (
    <div className="grid min-h-dvh grid-cols-1 bg-canvas lg:grid-cols-2">
      {/* Left Brand Panel */}
      <section className="relative hidden flex-col justify-between bg-navy p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <img
            src="/assets/app_logo.png"
            alt="BuggyRide logo"
            className="h-12 w-12 rounded-2xl bg-brand object-cover p-1"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
          <div>
            <div className="text-2xl font-extrabold tracking-tight">
              Buggy<span className="text-brand">Ride</span>
            </div>
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
              Admin Command Center
            </p>
          </div>
        </div>

        <div className="space-y-6">
          <span className="inline-flex items-center gap-2 rounded-full border border-brand/30 bg-brand/10 px-3 py-1 text-xs font-bold text-brand">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            Live Firebase Sync • Project buggi-c7fa3
          </span>
          <h2 className="text-4xl font-extrabold leading-tight tracking-tight">
            Real-time fleet dispatch, KYC review, and 5%/95% settlement control.
          </h2>
          <p className="max-w-md text-sm leading-relaxed text-slate-300">
            Connected directly to BuggyRide Cloud Firestore via live{' '}
            <code className="rounded bg-white/10 px-1.5 py-0.5 text-brand">onSnapshot</code>{' '}
            streams. Strictly restricted to verified <strong>admin</strong> and{' '}
            <strong>support</strong> staff accounts.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-4 border-t border-white/10 pt-6 text-xs">
          <div>
            <p className="font-bold text-brand">Live GPS</p>
            <p className="mt-1 text-slate-400">Heading-rotated vehicle map with Google Routes API</p>
          </div>
          <div>
            <p className="font-bold text-brand">5% / 95%</p>
            <p className="mt-1 text-slate-400">Real-time settlement ledger &amp; payouts</p>
          </div>
          <div>
            <p className="font-bold text-brand">Spark Plan</p>
            <p className="mt-1 text-slate-400">Direct SDK reads &amp; audited writes</p>
          </div>
        </div>
      </section>

      {/* Right Sign-In Form */}
      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-8 shadow-xl">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <img
              src="/assets/app_logo.png"
              alt="BuggyRide logo"
              className="h-10 w-10 rounded-xl bg-brand object-cover p-0.5"
            />
            <div>
              <p className="text-lg font-extrabold text-ink">
                Buggy<span className="text-amber-500">Ride</span> Admin
              </p>
              <p className="text-xs text-ink-muted">Command Center</p>
            </div>
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Staff Sign In</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Sign in with your authorized Firebase Email/Password account.
          </p>

          {errorBanner && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorBanner}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="admin-email" className="mb-1.5 block text-xs font-bold text-ink">
                Staff Email
              </label>
              <input
                id="admin-email"
                name="email"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@buggyride.in"
                className="min-h-11 w-full rounded-xl border border-line-strong bg-canvas px-3.5 text-sm text-ink placeholder:text-ink-muted"
              />
            </div>

            <div>
              <label htmlFor="admin-password" className="mb-1.5 block text-xs font-bold text-ink">
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-line-strong bg-canvas pl-3.5 pr-11 text-sm text-ink"
                />
                <button
                  type="button"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || loading}
              className="mt-2 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-navy px-4 text-sm font-bold text-brand shadow-md transition hover:bg-navy-light disabled:opacity-60"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              {submitting ? 'Verifying Staff Access…' : 'Sign In to Command Center'}
            </button>
          </form>

          <p className="mt-6 text-center text-[11px] text-ink-muted">
            Verifies <code className="rounded bg-surface-muted px-1">users/&#123;uid&#125;.role</code>{' '}
            is <code className="rounded bg-surface-muted px-1">admin</code> or{' '}
            <code className="rounded bg-surface-muted px-1">support</code> (or matching custom
            claims).
          </p>
        </div>
      </main>
    </div>
  );
}
