import { useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { PublicShell } from '@/components/suki/public-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toast';
import { requireSupabase } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';

export function ProfilePage() {
  const { account, customer, user, role, refreshProfile } = useAuth();
  const { pushToast } = useToast();

  const [displayName, setDisplayName] = useState(account?.display_name ?? '');
  const [fullName, setFullName] = useState(customer?.full_name ?? account?.display_name ?? '');
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDisplayName(account?.display_name ?? '');
    setFullName(customer?.full_name ?? account?.display_name ?? '');
    setPhone(customer?.phone ?? '');
  }, [account, customer]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('update_my_profile', {
        p_display_name: displayName.trim(),
        p_full_name: role === 'customer' ? fullName.trim() : null,
        p_phone: role === 'customer' ? phone.trim() || null : null,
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
                <Label htmlFor="prof-full">Full name on receipts</Label>
                <Input
                  id="prof-full"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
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
                  value={user?.email ?? ''}
                  readOnly
                  aria-describedby="prof-email-hint"
                  className="text-ink-secondary"
                />
                <p id="prof-email-hint" className="text-[13px] text-ink-muted">
                  This is your sign-in email.
                </p>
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
