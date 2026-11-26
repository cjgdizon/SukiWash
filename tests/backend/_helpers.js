import { createClient } from '@supabase/supabase-js';
import { config as loadEnv } from 'dotenv';

loadEnv({ path: '.env.local' });

export const SUPABASE_URL = process.env.SUPABASE_URL;
export const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
export const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
export const CRON_SECRET = process.env.CRON_SECRET;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Missing Supabase env vars in .env.local');
}

export const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

export function createAnonClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function signInAs(email, password) {
  const client = createAnonClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    throw new Error(`Sign-in failed for ${email}: ${error?.message}`);
  }
  return { client, user: data.user, session: data.session };
}

export const CREDS = {
  owner: ['owner@sukiwash.test', 'SukiOwner!2026'],
  cashier: ['cashier@sukiwash.test', 'SukiCashier!2026'],
  attendant1: ['attendant1@sukiwash.test', 'SukiAttend1!2026'],
  attendant2: ['attendant2@sukiwash.test', 'SukiAttend2!2026'],
  customerA: ['customer.a@sukiwash.test', 'SukiCustA!2026'],
  customerB: ['customer.b@sukiwash.test', 'SukiCustB!2026'],
};

// Pick a clean future date offset per test run (in Asia/Manila +08:00) and clear stale future test allocations
// so repeated runs never collide on the same bay/date window (fileParallelism is false in vitest.config.js).
const TEST_ALLOCATION_CUTOFF_ISO = new Date(Date.now() + 15 * 86_400_000).toISOString();
await admin
  .from('bay_allocations')
  .update({ is_active: false })
  .eq('is_active', true)
  .gte('starts_at', TEST_ALLOCATION_CUTOFF_ISO);

let dayCursor = 20 + Math.floor(Math.random() * 120);

export function allocateTestDate(offsetDays = 0) {
  dayCursor += 1;
  const d = new Date(Date.now() + (dayCursor + offsetDays) * 86_400_000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function manilaIso(dateStr, hhmm) {
  return `${dateStr}T${hhmm}:00+08:00`;
}

export async function getCatalogContext() {
  const [{ data: vehicleTypes }, { data: services }, { data: bays }, { data: methods }, { data: stockItems }] =
    await Promise.all([
      admin.from('vehicle_types').select('*').eq('is_active', true),
      admin.from('services').select('*').eq('is_active', true),
      admin.from('bays').select('*').eq('is_active', true).order('name'),
      admin.from('payment_methods').select('*').eq('is_active', true),
      admin.from('stock_items').select('*').eq('is_active', true),
    ]);

  return {
    vtByName: new Map(vehicleTypes.map((v) => [v.name, v])),
    svcByName: new Map(services.map((s) => [s.name, s])),
    bays,
    methodByName: new Map(methods.map((m) => [m.name, m])),
    stockByName: new Map(stockItems.map((i) => [i.name, i])),
  };
}

export function postEdgeFunction(fnName, body, headers = {}) {
  return fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

export async function releaseAllActiveAssignmentsAndTestAllocations(attendantIds = []) {
  const nowIso = new Date().toISOString();
  if (attendantIds.length > 0) {
    await admin
      .from('assignments')
      .update({ released_at: nowIso, reason: 'Test suite cleanup' })
      .in('attendant_id', attendantIds)
      .is('released_at', null);
  }
}
