import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { resolveUserClient } from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { buildGeminiRequestBody, CHATBOT_FALLBACK_REPLY } from '../_shared/providers.ts';
import { resolveRateLimitKey } from '../_shared/request.ts';

const LLM_TIMEOUT_MS = 4200;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const RATE_MAX_BUCKETS = 1000;
const ANON_GLOBAL_MAX_REQUESTS = 40;
const CHATBOT_LINKS = { catalog: '/catalog', bookings: '/bookings' } as const;
// shortcut: isolate-local Map without shared KV; move to Upstash/Postgres rate table if multi-isolate abuse occurs
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
let anonGlobalBucket = { count: 0, resetAt: 0 };

function checkRateLimit(key: string, isAuthenticated: boolean): boolean {
  const now = Date.now();
  if (!isAuthenticated) {
    if (now > anonGlobalBucket.resetAt) {
      anonGlobalBucket = { count: 1, resetAt: now + RATE_WINDOW_MS };
    } else if (anonGlobalBucket.count >= ANON_GLOBAL_MAX_REQUESTS) {
      return false;
    } else {
      anonGlobalBucket.count += 1;
    }
  }

  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    if (rateBuckets.size >= RATE_MAX_BUCKETS) {
      for (const [k, v] of rateBuckets) {
        if (now > v.resetAt) rateBuckets.delete(k);
      }
      if (rateBuckets.size >= RATE_MAX_BUCKETS) return false;
    }
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_MAX_REQUESTS) return false;
  entry.count += 1;
  return true;
}

function groundedScopeFor(isCustomer: boolean) {
  return isCustomer ? 'catalog_and_own_bookings' : 'public_catalog_only';
}

function fallbackResponse(reason: string, isCustomer: boolean) {
  return jsonResponse({
    reply: CHATBOT_FALLBACK_REPLY,
    fallback: true,
    reason,
    grounded_scope: groundedScopeFor(isCustomer),
    links: CHATBOT_LINKS,
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let signedInUserId: string | null = null;
  let isCustomerAccount = false;
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const authHeader = req.headers.get('Authorization') ?? '';

    const body = await req.json().catch(() => ({}));
    const rawQuestion = String(body?.question ?? '').trim();
    if (!rawQuestion || rawQuestion.length > 500) {
      return jsonResponse({ error: 'Question must be between 1 and 500 characters.' }, 400);
    }

    // Strictly anon-key client forwarding caller JWT so PostgreSQL RLS isolates all reads; zero service-role key!
    let client;
    if (authHeader) {
      const auth = await resolveUserClient(supabaseUrl, anonKey, authHeader);
      if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);
      signedInUserId = auth.userId;
      client = auth.client;

      const { data: acct, error: acctErr } = await client
        .from('accounts')
        .select('role, is_active')
        .eq('account_id', signedInUserId)
        .maybeSingle();
      if (acctErr || !acct || !acct.is_active) {
        return jsonResponse({ error: 'Account is inactive or missing' }, 403);
      }
      isCustomerAccount = acct.role === 'customer';
    } else {
      client = createClient(supabaseUrl, anonKey);
    }

    const callerRateKey = resolveRateLimitKey(signedInUserId, req.headers);
    if (!checkRateLimit(callerRateKey, Boolean(signedInUserId))) {
      return jsonResponse({ error: 'Rate limit exceeded. Please try again in a minute.' }, 429);
    }

    const [settingsRes, hoursRes, baysRes, vehicleTypesRes, servicesRes, pricesRes] = await Promise.all([
      client.from('shop_settings').select('timezone, turnaround_minutes, cancel_cutoff_minutes, late_grace_minutes').eq('settings_id', 1).maybeSingle(),
      client.from('operating_hours').select('weekday, opens_at, closes_at, is_closed').order('weekday'),
      client.from('bays').select('bay_id, name').eq('is_active', true),
      client.from('vehicle_types').select('vehicle_type_id, name').eq('is_active', true),
      client.from('services').select('service_id, name, kind, inclusions').eq('is_active', true),
      client.from('service_prices').select('service_id, vehicle_type_id, price, duration_minutes'),
    ]);

    const vehicleTypeMap = new Map((vehicleTypesRes.data ?? []).map((vt) => [vt.vehicle_type_id, vt.name]));
    const bayNameMap = new Map((baysRes.data ?? []).map((b) => [b.bay_id, b.name]));
    const servicesWithRates = (servicesRes.data ?? []).map((s) => ({
      name: s.name,
      kind: s.kind,
      inclusions: s.inclusions,
      rates: (pricesRes.data ?? [])
        .filter((p) => p.service_id === s.service_id && vehicleTypeMap.has(p.vehicle_type_id))
        .map((p) => ({
          vehicle_type: vehicleTypeMap.get(p.vehicle_type_id),
          price_php: Number(p.price),
          duration_minutes: p.duration_minutes,
        })),
    }));

    const catalogContext = {
      settings: settingsRes.data ?? null,
      operating_hours: hoursRes.data ?? [],
      active_bay_count: (baysRes.data ?? []).length,
      services: servicesWithRates,
    };

    let customerContext: unknown = null;
    if (isCustomerAccount) {
      // Flat RLS-scoped queries avoid PostgREST PGRST201 ambiguity on composite foreign keys
      const [bookingsRes, vehiclesRes, allocsRes, jobsRes] = await Promise.all([
        client
          .from('bookings')
          .select('booking_id, booking_code, status, vehicle_id, created_at')
          .order('created_at', { ascending: false })
          .limit(5),
        client
          .from('vehicles')
          .select('vehicle_id, plate_number, model')
          .eq('is_active', true),
        client
          .from('bay_allocations')
          .select('booking_id, bay_id, starts_at, ends_at, is_active')
          .eq('is_active', true),
        client.rpc('get_my_job_tracker'),
      ]);

      const vehicleMap = new Map((vehiclesRes.data ?? []).map((v) => [v.vehicle_id, v]));
      const allocByBookingMap = new Map(
        (allocsRes.data ?? [])
          .filter((a) => a.booking_id)
          .map((a) => [a.booking_id, a]),
      );

      const bookings = (bookingsRes.data ?? []).map((b) => {
        const veh = vehicleMap.get(b.vehicle_id);
        const alloc = allocByBookingMap.get(b.booking_id);
        return {
          booking_code: b.booking_code,
          status: b.status,
          vehicle: veh ? { plate_number: veh.plate_number, model: veh.model } : null,
          slot: alloc
            ? {
                bay: bayNameMap.get(alloc.bay_id) ?? null,
                starts_at: alloc.starts_at,
                ends_at: alloc.ends_at,
              }
            : null,
        };
      });

      customerContext = {
        bookings,
        active_and_recent_jobs: jobsRes.data ?? [],
      };
    }

    const geminiApiKey = Deno.env.get('GEMINI_API_KEY') ?? '';
    const geminiModel = Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';

    if (!geminiApiKey) {
      return fallbackResponse('GEMINI_API_KEY_UNSET', isCustomerAccount);
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LLM_TIMEOUT_MS);

    try {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`;
      const geminiBody = buildGeminiRequestBody({
        question: rawQuestion,
        catalogContext,
        customerContext,
      });

      const llmRes = await fetch(geminiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiApiKey,
        },
        body: JSON.stringify(geminiBody),
        signal: ctrl.signal,
      });

      if (!llmRes.ok) {
        return fallbackResponse(`LLM_HTTP_${llmRes.status}`, isCustomerAccount);
      }

      const llmJson = await llmRes.json();
      const text = llmJson?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text ?? '')
        .join('')
        .trim();

      if (!text) {
        return fallbackResponse('EMPTY_LLM_REPLY', isCustomerAccount);
      }

      return jsonResponse({
        reply: text,
        fallback: false,
        grounded_scope: groundedScopeFor(isCustomerAccount),
        links: CHATBOT_LINKS,
      });
    } catch {
      return fallbackResponse('LLM_TIMEOUT_OR_NETWORK_ERROR', isCustomerAccount);
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return fallbackResponse(err instanceof Error ? err.message : 'Internal error', isCustomerAccount);
  }
});
