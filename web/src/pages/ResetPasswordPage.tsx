import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { Button } from '@/components/ui/button';
import { DotPattern } from '@/components/ui/dot-pattern';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export function ResetPasswordPage() {
  const { session, signOut } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const exchangedRef = useRef(false);

  const [verifying, setVerifying] = useState(true);
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const code = searchParams.get('code');
    if (code && supabase && !exchangedRef.current) {
      exchangedRef.current = true;
      void supabase.auth
        .exchangeCodeForSession(code)
        .then(({ error: exErr }) => {
          if (exErr) {
            setError('This password reset link is invalid or has expired. Request a new one.');
            setReady(false);
          } else {
            setReady(true);
          }
          setSearchParams({}, { replace: true });
        })
        .finally(() => setVerifying(false));
      return;
    }

    if (session) {
      setReady(true);
      setVerifying(false);
    } else if (!code) {
      setError('This password reset link is invalid or has expired. Request a new one.');
      setVerifying(false);
    }
  }, [searchParams, session, setSearchParams]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      setError('Password must be at least 8 characters and include both letters and numbers.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }

    setSubmitting(true);
    try {
      const { error: updErr } = await supabase.auth.updateUser({ password });
      if (updErr) throw updErr;
      await signOut();
      setDone(true);
    } catch (err) {
      setError(formatRpcError(err, 'Could not update your password. Please request a new reset link.'));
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
                Create new password
              </h1>
              <p className="text-[14px] text-ink-secondary">
                Choose a strong password with at least 8 characters, including letters and numbers.
              </p>
            </div>

            {verifying ? (
              <div className="flex items-center gap-2 text-[14px] text-ink-muted py-4">
                <Loader2 className="size-4 animate-spin" />
                <span>Verifying reset link</span>
              </div>
            ) : done ? (
              <div className="space-y-4">
                <div
                  role="status"
                  className="rounded-[10px] border border-positive/25 bg-positive-soft px-3.5 py-2.5 text-[13px] text-positive"
                >
                  Your password has been updated. You can now sign in with your new password.
                </div>
                <Link
                  to="/login"
                  className="inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-accent px-4 text-[14px] font-medium text-accent-foreground hover:opacity-95"
                >
                  Go to sign in
                </Link>
              </div>
            ) : !ready ? (
              <div className="space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="rounded-[10px] border border-negative/25 bg-negative-soft px-3.5 py-2.5 text-[13px] text-negative"
                  >
                    {error}
                  </div>
                )}
                <Link
                  to="/login"
                  className="inline-flex h-11 w-full items-center justify-center rounded-[10px] border border-hairline bg-page px-4 text-[14px] font-medium text-ink hover:bg-raised"
                >
                  Back to sign in
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="rounded-[10px] border border-negative/25 bg-negative-soft px-3.5 py-2.5 text-[13px] text-negative"
                  >
                    {error}
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="reset-password">New password</Label>
                  <Input
                    id="reset-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="reset-password-confirm">Confirm new password</Label>
                  <Input
                    id="reset-password-confirm"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                  />
                </div>

                <Button type="submit" variant="primary" size="lg" className="w-full" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Updating password
                    </>
                  ) : (
                    'Save new password'
                  )}
                </Button>
              </form>
            )}
          </div>
        </main>
      </div>
    </PublicShell>
  );
}
