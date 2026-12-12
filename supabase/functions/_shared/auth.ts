import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export interface ActiveAccount {
  account_id: string;
  role: 'owner' | 'cashier' | 'attendant' | 'customer';
  is_active: boolean;
}

export async function resolveUserClient(
  supabaseUrl: string,
  anonKey: string,
  authHeader: string,
): Promise<{ ok: true; userId: string; client: SupabaseClient } | { ok: false; error: string; status: 401 }> {
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, error: 'Invalid Authorization header', status: 401 };
  }
  const client = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data, error } = await client.auth.getUser();
  if (error || !data?.user) {
    return { ok: false, error: 'Invalid or expired session', status: 401 };
  }
  if (data.user.banned_until && new Date(data.user.banned_until).getTime() > Date.now()) {
    return { ok: false, error: 'Account is suspended', status: 401 };
  }
  const { data: sessionActive, error: sessionErr } = await client.rpc('is_session_active');
  if (sessionErr || sessionActive !== true) {
    return { ok: false, error: 'Session expired due to inactivity', status: 401 };
  }
  return { ok: true, userId: data.user.id, client };
}

export async function loadActiveAccount(
  admin: SupabaseClient,
  userId: string,
): Promise<ActiveAccount | null> {
  const { data, error } = await admin
    .from('accounts')
    .select('account_id, role, is_active')
    .eq('account_id', userId)
    .single();
  if (error || !data || !data.is_active) return null;
  return data as ActiveAccount;
}
