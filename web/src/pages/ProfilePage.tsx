import { useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import { requireSupabase, validateEmailDeliverable } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';
import {
  formatFullName,
  splitFullName,
  validateNamePart,
  validateRealEmail,
} from '@/lib/validation';

export function ProfilePage() {
  const { account, customer, role, refreshProfile } = useAuth();
  const { pushToast } = useToast();

  const initialParsed = splitFullName(customer?.full_name ?? account?.display_name ?? '');
  const [displayName, setDisplayName] = useState(account?.display_name ?? '');
  const [surname, setSurname] = useState(customer?.surname || initialParsed.surname);
  const [firstName, setFirstName] = useState(customer?.first_name || initialParsed.firstName);
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [email, setEmail] = useState(customer?.email ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const parsed = splitFullName(customer?.full_name ?? account?.display_name ?? '');
    setDisplayName(account?.display_name ?? '');
    setSurname(customer?.surname || parsed.surname);
    setFirstName(customer?.first_name || parsed.firstName);
    setPhone(customer?.phone ?? '');
    setEmail(customer?.email ?? '');
  }, [account, customer]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (role === 'customer') {
      const surnameErr = validateNamePart(surname, 'Surname');
      if (surnameErr) {
        pushToast({ title: 'Could not save profile', description: surnameErr, tone: 'negative' });
        return;
      }
      const firstNameErr = validateNamePart(firstName, 'First name');
      if (firstNameErr) {
        pushToast({ title: 'Could not save profile', description: firstNameErr, tone: 'negative' });
        return;
      }
      const emailSyntax = validateRealEmail(email);
      if (!emailSyntax.ok) {
        pushToast({ title: 'Could not save profile', description: emailSyntax.error, tone: 'negative' });
        return;
      }
    }

    setSaving(true);
    try {
      let normalizedEmail: string | null = null;
      if (role === 'customer') {
        const emailCheck = await validateEmailDeliverable(email);
        if (!emailCheck.valid) {
          pushToast({ title: 'Could not save profile', description: emailCheck.error, tone: 'negative' });
          return;
        }
        normalizedEmail = emailCheck.normalized;
      }

      const client = requireSupabase();
      const { error } = await client.rpc('update_my_profile', {
        p_display_name: displayName.trim(),
        p_full_name: role === 'customer' ? formatFullName(surname, firstName) : null,
        p_phone: role === 'customer' ? phone.trim() || null : null,
        p_email: role === 'customer' ? normalizedEmail : null,
        p_surname: role === 'customer' ? surname.trim() : null,
        p_first_name: role === 'customer' ? firstName.trim() : null,
      });
      if (error) throw error;
      await refreshProfile();
      pushToast({ title: 'Profile updated', tone: 'positive' });
    } catch (err) {
      pushToast({
        title: 'Could not save profile',
        description: formatRpcError(err),
        tone: 'negative',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <PublicShell hideChatbot={role !== 'customer'}>
      <main className="mx-auto max-w-[540px] px-4 py-7 sm:px-5 sm:py-14 space-y-6">
        <div className="space-y-1">
          <h1 className="font-display text-[30px] font-semibold tracking-[-0.025em]">Your profile</h1>
          <p className="text-[14px] text-ink-secondary">
            Role: <span className="font-medium text-ink capitalize">{role ?? 'account'}</span>
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-[22px] border border-hairline bg-surface p-5 sm:p-6 shadow-[var(--shadow-sm)] space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="prof-display">Display name</Label>
            <Input
              id="prof-display"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>

          {role === 'customer' && (
            <>
              <div className="space-y-1.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="prof-surname">Surname (on receipts)</Label>
                    <Input
                      id="prof-surname"
                      required
                      maxLength={60}
                      autoComplete="family-name"
                      value={surname}
                      onChange={(e) => setSurname(e.target.value)}
                      placeholder="Santos"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prof-firstname">First name (on receipts)</Label>
                    <Input
                      id="prof-firstname"
                      required
                      maxLength={60}
                      autoComplete="given-name"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Maria"
                    />
                  </div>
                </div>
                <p className="text-[12px] text-ink-muted">
                  Formatted as:{' '}
                  <span className="font-medium text-ink-secondary">
                    {surname.trim() && firstName.trim()
                      ? formatFullName(surname, firstName)
                      : 'Surname, First Name'}
                  </span>
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-phone">Mobile number for SMS alerts</Label>
                <Input
                  id="prof-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0917 555 0142"
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-email">Email for booking tickets and receipts</Label>
                <Input
                  id="prof-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="maria.santos@gmail.com"
                />
              </div>
            </>
          )}

          <div className="pt-2">
            <Button
              type="submit"
              variant="primary"
              className="h-12 sm:h-10 w-full sm:w-auto rounded-full px-6"
              disabled={saving}
            >
              {saving ? (
                <>
                  <Loader2 className="animate-spin" />
                  Saving changes
                </>
              ) : (
                'Save changes'
              )}
            </Button>
          </div>
        </form>
      </main>
    </PublicShell>
  );
}
