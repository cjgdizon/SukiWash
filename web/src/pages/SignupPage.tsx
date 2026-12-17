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
import { validateEmailDeliverable } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  consumePendingBookingRedirect,
  readPendingBookingRedirect,
} from '@/lib/booking-intent';
import { formatRpcError } from '@/lib/errors';
import { validateNamePart, validateRealEmail } from '@/lib/validation';

export function SignupPage() {
  const { signUpCustomer } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from =
    (location.state as { from?: string } | null)?.from ||
    readPendingBookingRedirect() ||
    undefined;

  const [surname, setSurname] = useState('');
  const [firstName, setFirstName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  const markTouched = (field: string) =>
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));

  const getPhoneMistake = (raw: string): string | null => {
    const cleaned = raw.replace(/[\s\-()]/g, '');
    if (!cleaned) return 'Mobile number is required.';
    if (cleaned.startsWith('+63') || cleaned.startsWith('63')) {
      const digits = cleaned.replace(/^\+/, '');
      if (!digits.startsWith('639')) {
        return 'Philippine mobile numbers must start with +639 or 09.';
      }
      if (digits.length < 12) {
        return `Not a full mobile number yet (${digits.length}/12 digits with 63). Enter a full number like +639175550142.`;
      }
      if (digits.length > 12 || !/^639\d{9}$/.test(digits)) {
        return 'Enter a valid 12-digit +639 mobile number (e.g. +639175550142).';
      }
      return null;
    }
    if (!cleaned.startsWith('09')) {
      return 'Philippine mobile numbers must start with 09 (e.g. 09175550142).';
    }
    if (cleaned.length < 11) {
      return `Not a full mobile number yet (${cleaned.length}/11 digits). Enter all 11 digits starting with 09.`;
    }
    if (cleaned.length > 11 || !/^09\d{9}$/.test(cleaned)) {
      return 'Mobile number must be exactly 11 digits (e.g. 09175550142).';
    }
    return null;
  };

  const getPasswordMistake = (raw: string): string | null => {
    if (!raw) return 'Password is required.';
    if (raw.length < 8) return `Password is too short (${raw.length}/8 characters minimum).`;
    if (!/[a-zA-Z]/.test(raw) || !/\d/.test(raw)) {
      return 'Password must include both letters and numbers.';
    }
    return null;
  };

  const surnameMistake = touched.surname ? validateNamePart(surname, 'Surname') : null;
  const firstNameMistake = touched.firstName ? validateNamePart(firstName, 'First name') : null;
  const phoneMistake = touched.phone ? getPhoneMistake(phone) : null;
  const emailSyntaxCheck = validateRealEmail(email);
  const emailMistake = touched.email && !emailSyntaxCheck.ok ? emailSyntaxCheck.error : null;
  const passwordMistake = touched.password ? getPasswordMistake(password) : null;
  const cleanedPhoneDigits = phone.replace(/[\s\-()]/g, '');
  const phoneMaxLen = cleanedPhoneDigits.startsWith('+') ? 13 : cleanedPhoneDigits.startsWith('63') ? 12 : 11;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setTouched({ surname: true, firstName: true, phone: true, email: true, password: true });

    const surnameErr = validateNamePart(surname, 'Surname');
    if (surnameErr) {
      setError(surnameErr);
      return;
    }
    const firstNameErr = validateNamePart(firstName, 'First name');
    if (firstNameErr) {
      setError(firstNameErr);
      return;
    }

    const phoneErr = getPhoneMistake(phone);
    if (phoneErr) {
      setError(phoneErr);
      return;
    }
    const cleanedPhone = phone.replace(/[\s\-()]/g, '');

    const emailSyntax = validateRealEmail(email);
    if (!emailSyntax.ok) {
      setError(emailSyntax.error);
      return;
    }

    const pwErr = getPasswordMistake(password);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (isTurnstileConfigured && !captchaToken) {
      setError('Please complete the security check before continuing.');
      return;
    }

    setSubmitting(true);
    try {
      const emailDeliverable = await validateEmailDeliverable(emailSyntax.normalized);
      if (!emailDeliverable.valid) {
        setError(emailDeliverable.error);
        return;
      }

      await signUpCustomer({
        email: emailDeliverable.normalized,
        password,
        surname: surname.trim(),
        firstName: firstName.trim(),
        phone: cleanedPhone,
        captchaToken: captchaToken ?? undefined,
      });
      const pendingBooking = consumePendingBookingRedirect();
      const target =
        from && from.startsWith('/bookings/new')
          ? from
          : pendingBooking || '/vehicles?onboarding=1';
      navigate(target, { replace: true });
    } catch (err) {
      setError(formatRpcError(err, 'Could not create your account. Please check your details.'));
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
            <p className="text-[12px] text-ink-muted">
              Fields marked with <span className="font-semibold text-negative">*</span> are required.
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

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="signup-surname">
                  Surname <span className="text-negative" aria-hidden="true">*</span>
                </Label>
                <Input
                  id="signup-surname"
                  required
                  maxLength={60}
                  autoComplete="family-name"
                  value={surname}
                  onChange={(e) => setSurname(e.target.value)}
                  onBlur={() => markTouched('surname')}
                  aria-invalid={Boolean(surnameMistake)}
                  className={surnameMistake ? 'border-negative focus:border-negative' : undefined}
                  placeholder="Santos"
                />
                {surnameMistake && (
                  <p role="alert" className="text-[12px] text-negative">
                    {surnameMistake}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="signup-firstname">
                  First name <span className="text-negative" aria-hidden="true">*</span>
                </Label>
                <Input
                  id="signup-firstname"
                  required
                  maxLength={60}
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  onBlur={() => markTouched('firstName')}
                  aria-invalid={Boolean(firstNameMistake)}
                  className={firstNameMistake ? 'border-negative focus:border-negative' : undefined}
                  placeholder="Maria"
                />
                {firstNameMistake && (
                  <p role="alert" className="text-[12px] text-negative">
                    {firstNameMistake}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signup-phone">
                Philippine mobile number <span className="text-negative" aria-hidden="true">*</span>
              </Label>
              <Input
                id="signup-phone"
                type="tel"
                inputMode="tel"
                required
                maxLength={phoneMaxLen}
                autoComplete="tel"
                value={phone}
                onChange={(e) => {
                  const sanitized = e.target.value.replace(/[^\d+]/g, '');
                  const normalized = sanitized.startsWith('+')
                    ? '+' + sanitized.slice(1).replace(/\+/g, '')
                    : sanitized.replace(/\+/g, '');
                  setPhone(normalized);
                }}
                onBlur={() => markTouched('phone')}
                aria-invalid={Boolean(phoneMistake)}
                placeholder="09175550142"
                className={
                  phoneMistake
                    ? 'font-mono border-negative focus:border-negative'
                    : 'font-mono'
                }
              />
              {phoneMistake && (
                <p role="alert" className="text-[12px] text-negative">
                  {phoneMistake}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signup-email">
                Email address <span className="text-negative" aria-hidden="true">*</span>
              </Label>
              <Input
                id="signup-email"
                type="email"
                required
                maxLength={100}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => markTouched('email')}
                aria-invalid={Boolean(emailMistake)}
                className={emailMistake ? 'border-negative focus:border-negative' : undefined}
                placeholder="maria.santos@gmail.com"
              />
              {emailMistake && (
                <p role="alert" className="text-[12px] text-negative">
                  {emailMistake}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signup-password">
                Password <span className="text-negative" aria-hidden="true">*</span>
              </Label>
              <PasswordInput
                id="signup-password"
                required
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onBlur={() => markTouched('password')}
                aria-invalid={Boolean(passwordMistake)}
                className={passwordMistake ? 'border-negative focus:border-negative' : undefined}
                placeholder="At least 8 characters (letters + numbers)"
              />
              {passwordMistake && (
                <p role="alert" className="text-[12px] text-negative">
                  {passwordMistake}
                </p>
              )}
            </div>

            <TurnstileWidget onTokenChange={setCaptchaToken} resetKey={captchaResetKey} />

            <ShimmerButton type="submit" className="h-12 sm:h-11 w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" />
                  Creating account
                </>
              ) : (
                'Create account and add your car'
              )}
            </ShimmerButton>
          </form>

          <p className="border-t border-hairline pt-4 text-[13px] text-ink-secondary">
            Already have an account?{' '}
            <Link to="/login" className="font-medium text-accent hover:underline">
              Sign in
            </Link>
          </p>
        </div>
        </BlurFade>
      </main>
      </div>
    </PublicShell>
  );
}
