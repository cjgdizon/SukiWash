import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { loadActiveAccount, resolveUserClient } from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { createRateLimiter } from '../_shared/request.ts';
import {
  extractClientIp,
  resolveVisitorGeo,
  sanitizeVisitorPayload,
} from '../_shared/visitor.ts';

const checkIpRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  maxBuckets: 2000,
  evictOldest: true,
});

const checkUnknownIpRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 300,
  maxBuckets: 1,
  evictOldest: true,
});

async function resolveOptionalActiveAccountId(
  supabaseUrl: string,
  anonKey: string,
  authHeader: string,
  admin: ReturnType<typeof createClient>,
): Promise<string | null> {
  if (!authHeader.startsWith('Bearer ')) return null;
  // Invalid or expired tokens intentionally degrade to null so stale client sessions still record visits.
  const auth = await resolveUserClient(supabaseUrl, anonKey, authHeader);
  if (!auth.ok) return null;
  const active = await loadActiveAccount(admin, auth.userId);
  return active?.account_id ?? null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const ipAddress = extractClientIp(req.headers);
    const allowed =
      ipAddress === 'unknown'
        ? checkUnknownIpRateLimit('unknown')
        : checkIpRateLimit(ipAddress);
    if (!allowed) {
      return jsonResponse({ error: 'Rate limit exceeded' }, 429);
    }

    const body = await req.json().catch(() => ({}));
    const parsed = sanitizeVisitorPayload(body, req.headers);
    if (!parsed.ok) {
      return jsonResponse({ error: parsed.error }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, serviceRoleKey);
    const authHeader = req.headers.get('Authorization') ?? '';

    const [accountId, geo] = await Promise.all([
      resolveOptionalActiveAccountId(supabaseUrl, anonKey, authHeader, admin),
      resolveVisitorGeo(ipAddress, req.headers),
    ]);

    const { error: insertErr } = await admin.from('visitor_logs').insert({
      ip_address: ipAddress,
      country: geo.country,
      city: geo.city,
      region: geo.region,
      path: parsed.data.path,
      session_id: parsed.data.session_id,
      account_id: accountId,
      user_agent: parsed.data.user_agent,
      referrer: parsed.data.referrer,
    });

    if (insertErr) {
      console.error('visitor-log insert failed:', insertErr.message);
      return jsonResponse({ error: 'Failed to record visitor log' }, 500);
    }

    return jsonResponse({ ok: true }, 201);
  } catch (err) {
    console.error('visitor-log error:', err);
    return jsonResponse({ error: 'Failed to record visitor log' }, 500);
  }
});
