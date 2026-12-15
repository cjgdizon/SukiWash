import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern';
import { BlurFade } from '@/components/ui/blur-fade';
import { BorderBeam } from '@/components/ui/border-beam';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { useAuth } from '@/lib/auth';
import {
  consumePendingBookingRedirect,
  readPendingBookingRedirect,
} from '@/lib/booking-intent';
import {
  formatCustomerFullName,
  validateCustomerNameParts,
} from '@/lib/customer-name';
import { formatRpcError } from '@/lib/errors';

export function SignupPage() {
  const { signUpCustomer } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromState = (location.state as { from?: string } | null)?.from;
  const from = fromState || readPendingBookingRedirect() || undefined;
  const hasPendingBooking = Boolean(from && from.startsWith('/bookings/new'));

  const [firstName, setFirstName] = useState('');
  const [surname, setSurname] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const nameErr = validateCustomerNameParts(surname, firstName);
    if (nameErr) {
      setError(nameErr);
      return;
    }

    const cleanedPhone = phone.replace(/[\s\-()]/g, '');
    if (!/^(09\d{9}|\+?639\d{9})$/.test(cleanedPhone)) {
      setError('Enter a valid Philippine mobile number (for example 0917 555 0142) for SMS updates.');
      return;
    }
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      setError('Password must be at least 8 characters and include both letters and numbers.');
      return;
    }

    const fullName = formatCustomerFullName(surname, firstName);

    setSubmitting(true);
    try {
      await signUpCustomer({
        email,
        password,
        fullName,
        surname: surname.trim(),
        firstName: firstName.trim(),
        phone: cleanedPhone,
      });
      const pendingBooking = consumePendingBookingRedirect();
      const target =
        from && from.startsWith('/bookings/new')
          ? from
          : pendingBooking || '/vehicles?onboarding=1';
      navigate(target, { replace: true });
    } catch (err) {
      setError(formatRpcError(err, 'Could not create your account. Please check your details.'));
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
        <main className="relative z-10 mx-auto flex max-w-[460px] flex-col justify-center px-4 py-8 sm:px-5 sm:py-16">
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
                  Create your customer account
                </h1>
                <p className="text-[14px] text-ink-secondary">
                  {hasPendingBooking
                    ? 'Your wash selection is saved. Create your account to pick your time slot and receive booking updates by SMS and email.'
                    : 'Add your mobile number so booking confirmations and ready-for-pickup alerts reach you by SMS and email.'}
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
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="signup-first-name">First name</Label>
                    <Input
                      id="signup-first-name"
                      required
                      autoComplete="given-name"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Maria"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="signup-surname">Surname</Label>
                    <Input
                      id="signup-surname"
                      required
                      autoComplete="family-name"
                      value={surname}
                      onChange={(e) => setSurname(e.target.value)}
                      placeholder="Santos"
                    />
                  </div>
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
                    placeholder="maria.santos@gmail.com"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="signup-password">Password</Label>
                  <PasswordInput
                    id="signup-password"
                    required
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min. 8 chars, letters & numbers"
                  />
                </div>

                <ShimmerButton type="submit" className="h-12 sm:h-11 w-full" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Creating account
                    </>
                  ) : hasPendingBooking ? (
                    'Create account & continue booking'
                  ) : (
                    'Create account'
                  )}
                </ShimmerButton>
              </form>

              <div className="border-t border-hairline pt-4 text-[13px] text-ink-secondary">
                Already have an account?{' '}
                <Link
                  to="/login"
                  state={from ? { from } : undefined}
                  className="font-medium text-accent hover:underline"
                >
                  Sign in
                </Link>
              </div>
            </div>
          </BlurFade>
        </main>
      </div>
    </PublicShell>
  );
}
