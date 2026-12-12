import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useToast } from '@/components/ui/toast';
import { callStaffAdmin, requireSupabase, validateEmailDeliverable } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatRpcError } from '@/lib/errors';
import type { AccountRow, UserRole } from '@/lib/types';
import { validateRealEmail } from '@/lib/validation';
import { OwnerLayout } from '@/pages/owner/OwnerLayout';

export function OwnerStaffPage() {
  const { account: me } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const { data: staff = [], isLoading } = useQuery({
    queryKey: ['owner-staff'],
    queryFn: async () => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('accounts')
        .select('*')
        .in('role', ['owner', 'cashier', 'attendant'])
        .order('role')
        .order('display_name');
      if (error) throw error;
      return (data ?? []) as AccountRow[];
    },
  });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<Exclude<UserRole, 'customer'>>('attendant');
  const [reason, setReason] = useState('New staff hire');
  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const emailSyntax = validateRealEmail(email);
    if (!emailSyntax.ok) {
      pushToast({ title: 'Invalid staff email', description: emailSyntax.error, tone: 'negative' });
      return;
    }

    setSubmitting(true);
    try {
      const emailDeliverable = await validateEmailDeliverable(emailSyntax.normalized);
      if (!emailDeliverable.valid) {
        pushToast({ title: 'Invalid staff email', description: emailDeliverable.error, tone: 'negative' });
        return;
      }

      await callStaffAdmin({
        action: 'create_staff',
        email: emailDeliverable.normalized,
        password,
        display_name: displayName,
        role,
        reason,
      });
      setEmail('');
      setPassword('');
      setDisplayName('');
      await queryClient.invalidateQueries({ queryKey: ['owner-staff'] });
      pushToast({ title: 'Staff account created', tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Could not create staff', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (target: AccountRow) => {
    setSubmitting(true);
    try {
      await callStaffAdmin({
        action: 'set_active',
        account_id: target.account_id,
        is_active: !target.is_active,
        reason: target.is_active ? 'Deactivated by owner' : 'Reactivated by owner',
      });
      await queryClient.invalidateQueries({ queryKey: ['owner-staff'] });
      pushToast({
        title: target.is_active ? 'Account deactivated' : 'Account reactivated',
        tone: 'default',
      });
    } catch (err) {
      pushToast({ title: 'Update failed', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (target: AccountRow, nextRole: string) => {
    setSubmitting(true);
    try {
      await callStaffAdmin({
        action: 'update_role',
        account_id: target.account_id,
        role: nextRole,
        reason: `Role changed to ${nextRole} by owner`,
      });
      await queryClient.invalidateQueries({ queryKey: ['owner-staff'] });
      pushToast({ title: 'Staff role updated', tone: 'positive' });
    } catch (err) {
      pushToast({ title: 'Role change failed', description: formatRpcError(err), tone: 'negative' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <OwnerLayout>
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="font-display text-[30px] font-medium tracking-[-0.02em]">
            Staff accounts
          </h1>
          <p className="text-[14px] text-ink-secondary">
            Create cashier and attendant logins, update roles, or disable access immediately.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Create form */}
          <form
            onSubmit={handleCreate}
            className="lg:col-span-5 rounded-[22px] border border-hairline bg-surface p-6 space-y-4 shadow-[var(--shadow-sm)]"
          >
            <h2 className="font-display text-[19px] font-semibold text-ink">Add staff member</h2>

            <div className="space-y-1.5">
              <Label htmlFor="st-name">Display name</Label>
              <Input
                id="st-name"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="R. Dela Cruz"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="st-email">Email</Label>
              <Input
                id="st-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="attendant3@sukiwash.ph"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="st-pass">Initial password (8+ chars, letters and numbers)</Label>
              <PasswordInput
                id="st-pass"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="SukiStaff2026"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="st-role">Role</Label>
                <select
                  id="st-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'owner' | 'cashier' | 'attendant')}
                  className="flex h-10 w-full rounded-[9px] border border-hairline bg-surface px-3 text-[14px]"
                >
                  <option value="attendant">Attendant</option>
                  <option value="cashier">Cashier</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-reason">Audit reason</Label>
                <Input
                  id="st-reason"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            </div>

            <Button type="submit" variant="primary" className="w-full rounded-full" disabled={submitting}>
              {submitting ? <Loader2 className="animate-spin" /> : <UserPlus />}
              Create staff account
            </Button>
          </form>

          {/* Staff list */}
          <div className="lg:col-span-7 rounded-[22px] border border-hairline bg-surface divide-y divide-hairline shadow-[var(--shadow-sm)]">
            {isLoading ? (
              <div className="p-6 text-[14px] text-ink-muted">Loading staff accounts</div>
            ) : (
              staff.map((member) => {
                const isSelf = member.account_id === me?.account_id;
                return (
                  <div
                    key={member.account_id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4"
                  >
                    <div className="min-w-0">
                      <p className={member.is_active ? 'font-medium text-ink' : 'text-ink-muted line-through'}>
                        {member.display_name}
                        {isSelf ? ' (You)' : ''}
                      </p>
                      <p className="text-[12px] text-ink-muted capitalize">
                        {member.role} · {member.is_active ? 'Active' : 'Disabled'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        disabled={isSelf || submitting}
                        value={member.role}
                        onChange={(e) => void handleRoleChange(member, e.target.value)}
                        aria-label={`Role for ${member.display_name}`}
                        className="h-8 rounded-[7px] border border-hairline bg-page px-2 text-[13px] disabled:opacity-50"
                      >
                        <option value="attendant">Attendant</option>
                        <option value="cashier">Cashier</option>
                        <option value="owner">Owner</option>
                      </select>

                      <Button
                        variant={member.is_active ? 'secondary' : 'primary'}
                        size="sm"
                        disabled={isSelf || submitting}
                        onClick={() => void handleToggleActive(member)}
                      >
                        {member.is_active ? 'Disable' : 'Enable'}
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </OwnerLayout>
  );
}
