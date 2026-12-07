import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern';
import { BlurFade } from '@/components/ui/blur-fade';
import { BorderBeam } from '@/components/ui/border-beam';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ShimmerButton } from '@/components/ui/shimmer-button';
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

            <ShimmerButton type="submit" className="h-12 sm:h-11 w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" />
                  Signing in
                </>
              ) : (
                'Sign in'
              )}
            </ShimmerButton>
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
        </BlurFade>
      </main>
      </div>
    </PublicShell>
  );
}
