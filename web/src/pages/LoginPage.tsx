import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { Button } from '@/components/ui/button';
import { DotPattern } from '@/components/ui/dot-pattern';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { roleHomePath, useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (resetMode) {
        if (!supabase) throw new Error('Supabase is not configured.');
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
          email.trim().toLowerCase(),
          { redirectTo: `${window.location.origin}/reset-password` },
        );
        if (resetErr) throw resetErr;
        setResetSent(true);
        return;
      }

      const account = await signIn(email, password);
      const role = account?.role;
      // Staff always route to their operational screen; customers return to requested page or /bookings
      if (role && role !== 'customer') {
        navigate(roleHomePath(role), { replace: true });
      } else {
        navigate(from && from.startsWith('/') ? from : roleHomePath(role), { replace: true });
      }
    } catch (err) {
      setError(formatRpcError(err, 'Could not sign in. Check your email and password.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicShell>
      <div className="relative overflow-hidden">
        <DotPattern className="opacity-70 [mask-image:radial-gradient(460px_circle_at_center,white,transparent)]" />
        <main className="relative z-10 mx-auto flex max-w-[440px] flex-col justify-center px-5 py-14 sm:py-20">
        <div className="rounded-[16px] border border-hairline bg-surface p-6 sm:p-7 shadow-[var(--shadow-sm)] space-y-6">
          <div className="space-y-1.5">
            <h1 className="font-display text-[28px] font-medium leading-tight tracking-[-0.02em]">
              {resetMode ? 'Reset your password' : 'Sign in to SukiWash'}
            </h1>
            {resetMode && (
              <p className="text-[14px] text-ink-secondary">
                Enter your account email and we will send a link to create a new password.
              </p>
            )}
          </div>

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
              <Label htmlFor="login-email">Email address</Label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            {!resetMode && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="login-password">Password</Label>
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

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={submitting}>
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
            </Button>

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
            <Link to="/signup" className="font-medium text-accent hover:underline">
              Create a customer account
            </Link>
          </div>
        </div>
      </main>
      </div>
    </PublicShell>
  );
}
