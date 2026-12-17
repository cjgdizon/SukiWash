import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { loadActiveAccount, resolveUserClient } from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { validateEmailSyntaxAndDomain, verifyEmailDomainDns } from '../_shared/validation.ts';

const ALLOWED_STAFF_ROLES = new Set(['owner', 'cashier', 'attendant']);

function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include both letters and numbers.';
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization') ?? '';

    const auth = await resolveUserClient(supabaseUrl, anonKey, authHeader);
    if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const callerAccount = await loadActiveAccount(admin, auth.userId);
    if (!callerAccount || callerAccount.role !== 'owner') {
      return jsonResponse({ error: 'Owner privilege required' }, 403);
    }

    const body = await req.json();
    const action = String(body?.action ?? '');
    const rawReason = String(body?.reason ?? '');
    if (/[\u0000-\u001f\u007f]/.test(rawReason)) {
      return jsonResponse({ error: 'Audit reason contains invalid control characters.' }, 400);
    }
    const reason = rawReason.trim().slice(0, 300);
    if (!reason) {
      return jsonResponse({ error: 'A non-empty audit reason is required.' }, 400);
    }

    if (action === 'create_staff') {
      const rawEmail = String(body?.email ?? '');
      const password = String(body?.password ?? '');
      const displayName = String(body?.display_name ?? '').trim();
      const role = String(body?.role ?? '').trim();

      const emailCheck = validateEmailSyntaxAndDomain(rawEmail);
      if (!emailCheck.ok) {
        return jsonResponse({ error: emailCheck.error }, 400);
      }
      const dnsCheck = await verifyEmailDomainDns(emailCheck.domain);
      if (!dnsCheck.ok) {
        return jsonResponse({ error: dnsCheck.error }, 400);
      }
      const email = emailCheck.normalized;
      if (!displayName || displayName.length > 120) {
        return jsonResponse({ error: 'Display name (1-120 chars) is required.' }, 400);
      }
      if (!ALLOWED_STAFF_ROLES.has(role)) {
        return jsonResponse({ error: 'Role must be owner, cashier, or attendant.' }, 400);
      }
      const pwError = validatePassword(password);
      if (pwError) {
        return jsonResponse({ error: pwError }, 400);
      }

      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: displayName, full_name: 'Staff, Account' },
        app_metadata: { sukiwash_staff_role: role, skip_customer_profile: 'true' },
      });

      if (createErr || !created?.user) {
        return jsonResponse({ error: createErr?.message ?? 'Failed to create staff auth user' }, 400);
      }

      // Remove any customer profile created by auth.users trigger before app_metadata was merged
      await admin.from('customers').delete().eq('account_id', created.user.id);

      const { error: acctErr } = await admin
        .from('accounts')
        .upsert(
          { account_id: created.user.id, display_name: displayName, role, is_active: true },
          { onConflict: 'account_id' },
        );
      if (acctErr) {
        await admin.auth.admin.deleteUser(created.user.id);
        return jsonResponse({ error: acctErr.message }, 500);
      }

      const { error: auditErr } = await admin.from('audit_log').insert({
        actor_id: callerAccount.account_id,
        entity_table: 'accounts',
        entity_key: created.user.id,
        action: 'create',
        reason,
        changes: { email, display_name: displayName, role, is_active: true },
      });
      if (auditErr) return jsonResponse({ error: auditErr.message }, 500);

      return jsonResponse({ account_id: created.user.id, email, display_name: displayName, role, is_active: true }, 201);
    }

    if (action === 'update_role') {
      const targetId = String(body?.account_id ?? '').trim();
      const role = String(body?.role ?? '').trim();
      if (!targetId || !ALLOWED_STAFF_ROLES.has(role)) {
        return jsonResponse({ error: 'Valid account_id and staff role required.' }, 400);
      }
      if (targetId === callerAccount.account_id && role !== 'owner') {
        return jsonResponse({ error: 'Owner cannot demote self.' }, 400);
      }

      const { data: before } = await admin
        .from('accounts')
        .select('account_id, role, is_active')
        .eq('account_id', targetId)
        .single();
      if (!before) return jsonResponse({ error: 'Account not found' }, 404);

      const { error: authErr } = await admin.auth.admin.updateUserById(targetId, {
        app_metadata: { sukiwash_staff_role: role, skip_customer_profile: 'true' },
      });
      if (authErr) return jsonResponse({ error: authErr.message }, 400);

      const { data: updated, error: updErr } = await admin
        .from('accounts')
        .update({ role })
        .eq('account_id', targetId)
        .select()
        .single();
      if (updErr) {
        await admin.auth.admin.updateUserById(targetId, {
          app_metadata: { sukiwash_staff_role: before.role, skip_customer_profile: 'true' },
        });
        return jsonResponse({ error: updErr.message }, 400);
      }

      const { error: auditErr } = await admin.from('audit_log').insert({
        actor_id: callerAccount.account_id,
        entity_table: 'accounts',
        entity_key: targetId,
        action: 'update',
        reason,
        changes: { before_role: before.role, after_role: role },
      });
      if (auditErr) return jsonResponse({ error: auditErr.message }, 500);

      return jsonResponse({ account: updated });
    }

    if (action === 'set_active') {
      const targetId = String(body?.account_id ?? '').trim();
      const isActive = Boolean(body?.is_active);
      if (!targetId) return jsonResponse({ error: 'account_id required' }, 400);
      if (targetId === callerAccount.account_id && !isActive) {
        return jsonResponse({ error: 'Owner cannot disable self.' }, 400);
      }

      const { data: before } = await admin
        .from('accounts')
        .select('account_id, role, is_active')
        .eq('account_id', targetId)
        .single();
      if (!before) return jsonResponse({ error: 'Account not found' }, 404);

      const { error: authErr } = await admin.auth.admin.updateUserById(targetId, {
        ban_duration: isActive ? 'none' : '876000h',
      });
      if (authErr) return jsonResponse({ error: authErr.message }, 400);

      const { data: updated, error: updErr } = await admin
        .from('accounts')
        .update({ is_active: isActive })
        .eq('account_id', targetId)
        .select()
        .single();
      if (updErr) {
        await admin.auth.admin.updateUserById(targetId, {
          ban_duration: before.is_active ? 'none' : '876000h',
        });
        return jsonResponse({ error: updErr.message }, 400);
      }

      const { error: auditErr } = await admin.from('audit_log').insert({
        actor_id: callerAccount.account_id,
        entity_table: 'accounts',
        entity_key: targetId,
        action: isActive ? 'update' : 'deactivate',
        reason,
        changes: { before_is_active: before.is_active, after_is_active: isActive },
      });
      if (auditErr) return jsonResponse({ error: auditErr.message }, 500);

      return jsonResponse({ account: updated });
    }

    return jsonResponse({ error: 'Unsupported action' }, 400);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Internal error' }, 500);
  }
});
