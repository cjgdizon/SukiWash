import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { Button } from '@/components/ui/button';
import { DotPattern } from '@/components/ui/dot-pattern';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';

export function SignupPage() {
  const { signUpCustomer } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedPhone = phone.replace(/[\s\-()]/g, '');
    if (!/^(09\d{9}|\+?639\d{9})$/.test(cleanedPhone)) {
      setError('Enter a valid Philippine mobile number (for example 0917 555 0142) for SMS updates.');
      return;
    }
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      setError('Password must be at least 8 characters and include both letters and numbers.');
      return;
    }

    setSubmitting(true);
    try {
      await signUpCustomer({ email, password, fullName, phone: cleanedPhone });
      navigate('/vehicles?onboarding=1', { replace: true });
    } catch (err) {
      setError(formatRpcError(err, 'Could not create your account. Please check your details.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicShell>
      <div className="relative overflow-hidden">
        <DotPattern className="opacity-70 [mask-image:radial-gradient(460px_circle_at_center,white,transparent)]" />
        <main className="relative z-10 mx-auto flex max-w-[460px] flex-col justify-center px-5 py-12 sm:py-16">
        <div className="rounded-[16px] border border-hairline bg-surface p-6 sm:p-7 shadow-[var(--shadow-sm)] space-y-6">
          <div className="space-y-1.5">
            <h1 className="font-display text-[28px] font-medium leading-tight tracking-[-0.02em]">
              Create your customer account
            </h1>
            <p className="text-[14px] text-ink-secondary">
              Add your mobile number so booking confirmations and ready-for-pickup alerts reach you
              by SMS and email.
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
              <Label htmlFor="signup-name">Full name</Label>
              <Input
                id="signup-name"
                required
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Maria Santos"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signup-phone">Philippine mobile number</Label>
              <Input
                id="signup-phone"
                type="tel"
                required
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0917 555 0142"
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signup-email">Email address</Label>
              <Input
                id="signup-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="maria@example.com"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signup-password">Password</Label>
              <PasswordInput
                id="signup-password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
            </div>

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" />
                  Creating account
                </>
              ) : (
                'Create account and add your car'
              )}
            </Button>
          </form>

          <p className="border-t border-hairline pt-4 text-[13px] text-ink-secondary">
            Already have an account?{' '}
            <Link to="/login" className="font-medium text-accent hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </main>
      </div>
    </PublicShell>
  );
}
