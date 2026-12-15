import { useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import { requireSupabase } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  formatCustomerFullName,
  splitCustomerFullName,
  validateCustomerNameParts,
} from '@/lib/customer-name';
import { formatRpcError } from '@/lib/errors';

export function ProfilePage() {
  const { account, customer, role, refreshProfile } = useAuth();
  const { pushToast } = useToast();

  const initialParts = splitCustomerFullName(customer?.full_name ?? account?.display_name ?? '');
  const [displayName, setDisplayName] = useState(account?.display_name ?? '');
  const [firstName, setFirstName] = useState(initialParts.firstName);
  const [surname, setSurname] = useState(initialParts.surname);
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [email, setEmail] = useState(customer?.email ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const parts = splitCustomerFullName(customer?.full_name ?? account?.display_name ?? '');
    setDisplayName(account?.display_name ?? '');
    setFirstName(parts.firstName);
    setSurname(parts.surname);
    setPhone(customer?.phone ?? '');
    setEmail(customer?.email ?? '');
  }, [account, customer]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (role === 'customer') {
      const nameErr = validateCustomerNameParts(surname, firstName);
      if (nameErr) {
        pushToast({ title: 'Invalid name', description: nameErr, tone: 'negative' });
        return;
      }
    }
    setSaving(true);
    try {
      const client = requireSupabase();
      const formattedFullName =
        role === 'customer' ? formatCustomerFullName(surname, firstName) : null;
      const { error } = await client.rpc('update_my_profile', {
        p_display_name: displayName.trim(),
        p_full_name: formattedFullName,
        p_phone: role === 'customer' ? phone.trim() || null : null,
        p_email: role === 'customer' ? email.trim() || null : null,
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-first-name">First name on receipts</Label>
                  <Input
                    id="prof-first-name"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Maria"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-surname">Surname on receipts</Label>
                  <Input
                    id="prof-surname"
                    required
                    value={surname}
                    onChange={(e) => setSurname(e.target.value)}
                    placeholder="Santos"
                  />
                </div>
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
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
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
