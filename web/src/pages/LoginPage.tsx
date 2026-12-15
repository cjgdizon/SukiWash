import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { isTurnstileConfigured, TurnstileWidget } from '@/components/suki/turnstile-widget';
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern';
import { BlurFade } from '@/components/ui/blur-fade';
import { BorderBeam } from '@/components/ui/border-beam';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { roleHomePath, useAuth } from '@/lib/auth';
import {
  consumePendingBookingRedirect,
  readPendingBookingRedirect,
} from '@/lib/booking-intent';
import { formatRpcError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as { from?: string; reason?: string } | null;
  const from = locationState?.from || readPendingBookingRedirect() || undefined;
  const timedOutForInactivity = locationState?.reason === 'inactivity';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isTurnstileConfigured && !captchaToken) {
      setError('Please complete the security check before continuing.');
      return;
    }
    setSubmitting(true);
    try {
      if (resetMode) {
        if (!supabase) throw new Error('Supabase is not configured.');
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
          email.trim().toLowerCase(),
          {
            redirectTo: `${window.location.origin}/reset-password`,
            captchaToken: captchaToken ?? undefined,
          },
        );
        if (resetErr) throw resetErr;
        setResetSent(true);
        setCaptchaResetKey((k) => k + 1);
        return;
      }

      const account = await signIn(email, password, captchaToken ?? undefined);
      const role = account?.role;
      // Staff always route to their operational screen; customers return to requested page or /bookings
      if (role && role !== 'customer') {
        consumePendingBookingRedirect();
        navigate(roleHomePath(role), { replace: true });
      } else {
        const pendingBooking = consumePendingBookingRedirect();
        const target =
          from && from.startsWith('/') ? from : pendingBooking || roleHomePath(role);
        navigate(target, { replace: true });
      }
    } catch (err) {
      setError(formatRpcError(err, 'Could not sign in. Check your email and password.'));
      setCaptchaResetKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicShell>
      <div className="relative overflow-hidden">
        <AnimatedGridPattern
          width={52}
          height={52}
          numSquares={18}
          maxOpacity={0.16}
          className="opacity-70 [mask-image:radial-gradient(500px_circle_at_center,white,transparent)]"
        />
        <main className="relative z-10 mx-auto flex max-w-[440px] flex-col justify-center px-4 py-8 sm:px-5 sm:py-20">
        <BlurFade delay={0.04}>
        <div className="relative overflow-hidden rounded-[26px] border border-border-strong bg-surface p-6 sm:p-8 shadow-[var(--shadow-ticket)] space-y-6">
          <BorderBeam
            size={120}
            duration={10}
            borderWidth={1.5}
            borderRadius={26}
            colorFrom="var(--accent-light)"
            colorTo="var(--accent)"
          />
          <div className="space-y-1.5">
            <h1 className="font-display text-[30px] font-semibold leading-tight tracking-[-0.025em]">
              {resetMode ? 'Reset your password' : 'Sign in to SukiWash'}
            </h1>
            {resetMode && (
              <p className="text-[14px] text-ink-secondary">
                Enter your account email and we will send a link to create a new password.
              </p>
            )}
            <p className="text-[12px] text-ink-muted">
              Fields marked with <span className="font-semibold text-negative">*</span> are required.
            </p>
          </div>

          {timedOutForInactivity && !error && !resetMode && (
            <div
              role="status"
              className="rounded-[10px] border border-hairline bg-raised px-3.5 py-2.5 text-[13px] text-ink-secondary"
            >
              You were signed out after 3 minutes of inactivity. Sign in again to continue.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-[10px] border border-negative/25 bg-negative-soft px-3.5 py-2.5 text-[13px] text-negative"
            >
              {error}
            </div>
          )}

          {resetSent && resetMode && (
            <div
              role="status"
              className="rounded-[10px] border border-positive/25 bg-positive-soft px-3.5 py-2.5 text-[13px] text-positive"
            >
              If an account exists for that email, a password reset link has been sent. Check your inbox or spam folder.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="login-email">
                Email address <span className="text-negative" aria-hidden="true">*</span>
                <span className="sr-only">(required)</span>
              </Label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                maxLength={100}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            {!resetMode && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="login-password">
                    Password <span className="text-negative" aria-hidden="true">*</span>
                    <span className="sr-only">(required)</span>
                  </Label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode(true);
                      setResetSent(false);
                      setError(null);
                    }}
                    className="text-[12px] font-medium text-accent hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <PasswordInput
                  id="login-password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                />
              </div>
            )}

            <TurnstileWidget onTokenChange={setCaptchaToken} resetKey={captchaResetKey} />

            <ShimmerButton type="submit" className="h-12 sm:h-11 w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" />
                  {resetMode ? 'Sending link' : 'Signing in'}
                </>
              ) : resetMode ? (
                'Send reset link'
              ) : (
                'Sign in'
              )}
            </ShimmerButton>

            {resetMode && (
              <button
                type="button"
                onClick={() => {
                  setResetMode(false);
                  setResetSent(false);
                  setError(null);
                }}
                className="w-full text-center text-[13px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
              >
                Back to sign in
              </button>
            )}
          </form>

          <div className="border-t border-hairline pt-4 text-[13px] text-ink-secondary">
            New customer?{' '}
            <Link
              to="/signup"
              state={from ? { from } : undefined}
              className="font-medium text-accent hover:underline"
            >
              Create a customer account
            </Link>
          </div>
        </div>
        </BlurFade>
      </main>
      </div>
    </PublicShell>
  );
}
