import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { Button } from '@/components/ui/button';
import { DotPattern } from '@/components/ui/dot-pattern';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { roleHomePath, useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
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
              Sign in to SukiWash
            </h1>
            <p className="text-[14px] text-ink-secondary">
              Use your customer or staff account. You will be routed to your view automatically.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-[10px] border border-negative/25 bg-negative-soft px-3.5 py-2.5 text-[13px] text-negative"
            >
              {error}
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

            <div className="space-y-1.5">
              <Label htmlFor="login-password">Password</Label>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
              />
            </div>

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" />
                  Signing in
                </>
              ) : (
                'Sign in'
              )}
            </Button>
          </form>

          <div className="border-t border-hairline pt-4 text-[13px] text-ink-secondary">
            New customer?{' '}
            <Link to="/signup" className="font-medium text-accent hover:underline">
              Create a customer account
            </Link>
            <p className="mt-1.5 text-[12px] text-ink-muted">
              Staff accounts for cashiers and attendants are issued by the shop owner.
            </p>
          </div>
        </div>
      </main>
      </div>
    </PublicShell>
  );
}
