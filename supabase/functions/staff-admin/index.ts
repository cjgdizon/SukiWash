import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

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

    if (!authHeader.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return jsonResponse({ error: 'Invalid or expired session' }, 401);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: callerAccount, error: callerErr } = await admin
      .from('accounts')
      .select('account_id, role, is_active')
      .eq('account_id', userData.user.id)
      .single();

    if (callerErr || !callerAccount || !callerAccount.is_active || callerAccount.role !== 'owner') {
      return jsonResponse({ error: 'Owner privilege required' }, 403);
    }

    const body = await req.json();
    const action = String(body?.action ?? '');
    const reason = String(body?.reason ?? '').trim();
    if (!reason) {
      return jsonResponse({ error: 'A non-empty audit reason is required.' }, 400);
    }

    if (action === 'create_staff') {
      const email = String(body?.email ?? '').trim().toLowerCase();
      const password = String(body?.password ?? '');
      const displayName = String(body?.display_name ?? '').trim();
      const role = String(body?.role ?? '').trim();

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse({ error: 'Valid email is required.' }, 400);
      }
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
        user_metadata: { display_name: displayName, full_name: displayName },
        app_metadata: { sukiwash_staff_role: role, skip_customer_profile: 'true' },
      });

      if (createErr || !created?.user) {
        return jsonResponse({ error: createErr?.message ?? 'Failed to create staff auth user' }, 400);
      }

      await admin
        .from('accounts')
        .upsert(
          { account_id: created.user.id, display_name: displayName, role, is_active: true },
          { onConflict: 'account_id' },
        );

      await admin.from('audit_log').insert({
        actor_id: callerAccount.account_id,
        entity_table: 'accounts',
        entity_key: created.user.id,
        action: 'create',
        reason,
        changes: { email, display_name: displayName, role, is_active: true },
      });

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

      const { data: updated, error: updErr } = await admin
        .from('accounts')
        .update({ role })
        .eq('account_id', targetId)
        .select()
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 400);

      await admin.auth.admin.updateUserById(targetId, {
        app_metadata: { sukiwash_staff_role: role, skip_customer_profile: 'true' },
      });

      await admin.from('audit_log').insert({
        actor_id: callerAccount.account_id,
        entity_table: 'accounts',
        entity_key: targetId,
        action: 'update',
        reason,
        changes: { before_role: before.role, after_role: role },
      });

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

      const { data: updated, error: updErr } = await admin
        .from('accounts')
        .update({ is_active: isActive })
        .eq('account_id', targetId)
        .select()
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 400);

      await admin.from('audit_log').insert({
        actor_id: callerAccount.account_id,
        entity_table: 'accounts',
        entity_key: targetId,
        action: isActive ? 'update' : 'deactivate',
        reason,
        changes: { before_is_active: before.is_active, after_is_active: isActive },
      });

      return jsonResponse({ account: updated });
    }

    return jsonResponse({ error: 'Unsupported action' }, 400);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Internal error' }, 500);
  }
});
