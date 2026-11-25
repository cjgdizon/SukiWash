import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { buildGeminiRequestBody, CHATBOT_FALLBACK_REPLY } from '../_shared/providers.ts';

const LLM_TIMEOUT_MS = 4200;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_MAX_REQUESTS) return false;
  entry.count += 1;
  return true;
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
    const authHeader = req.headers.get('Authorization') ?? '';

    const body = await req.json().catch(() => ({}));
    const rawQuestion = String(body?.question ?? '').trim();
    if (!rawQuestion || rawQuestion.length > 500) {
      return jsonResponse({ error: 'Question must be between 1 and 500 characters.' }, 400);
    }

    const callerRateKey = authHeader || req.headers.get('x-forwarded-for') || 'anonymous';
    if (!checkRateLimit(callerRateKey)) {
      return jsonResponse({ error: 'Rate limit exceeded. Please try again in a minute.' }, 429);
    }

    // Strictly anon-key client forwarding caller JWT so PostgreSQL RLS isolates all reads; zero service-role key!
    const client = createClient(supabaseUrl, anonKey, authHeader
      ? { global: { headers: { Authorization: authHeader } } }
      : undefined);

    let signedInUserId: string | null = null;
    if (authHeader.startsWith('Bearer ')) {
      const { data: userData } = await client.auth.getUser();
      signedInUserId = userData?.user?.id ?? null;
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
    if (signedInUserId) {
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
    const geminiModel = Deno.env.get('GEMINI_MODEL') ?? 'gemini-2.5-flash';

    if (!geminiApiKey) {
      return jsonResponse({
        reply: CHATBOT_FALLBACK_REPLY,
        fallback: true,
        reason: 'GEMINI_API_KEY_UNSET',
        grounded_scope: signedInUserId ? 'catalog_and_own_bookings' : 'public_catalog_only',
        links: { catalog: '/catalog', bookings: '/bookings' },
      });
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
        return jsonResponse({
          reply: CHATBOT_FALLBACK_REPLY,
          fallback: true,
          reason: `LLM_HTTP_${llmRes.status}`,
          grounded_scope: signedInUserId ? 'catalog_and_own_bookings' : 'public_catalog_only',
          links: { catalog: '/catalog', bookings: '/bookings' },
        });
      }

      const llmJson = await llmRes.json();
      const text = llmJson?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text ?? '')
        .join('')
        .trim();

      if (!text) {
        return jsonResponse({
          reply: CHATBOT_FALLBACK_REPLY,
          fallback: true,
          reason: 'EMPTY_LLM_REPLY',
          grounded_scope: signedInUserId ? 'catalog_and_own_bookings' : 'public_catalog_only',
          links: { catalog: '/catalog', bookings: '/bookings' },
        });
      }

      return jsonResponse({
        reply: text,
        fallback: false,
        grounded_scope: signedInUserId ? 'catalog_and_own_bookings' : 'public_catalog_only',
        links: { catalog: '/catalog', bookings: '/bookings' },
      });
    } catch {
      return jsonResponse({
        reply: CHATBOT_FALLBACK_REPLY,
        fallback: true,
        reason: 'LLM_TIMEOUT_OR_NETWORK_ERROR',
        grounded_scope: signedInUserId ? 'catalog_and_own_bookings' : 'public_catalog_only',
        links: { catalog: '/catalog', bookings: '/bookings' },
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return jsonResponse({
      reply: CHATBOT_FALLBACK_REPLY,
      fallback: true,
      error: err instanceof Error ? err.message : 'Internal error',
      links: { catalog: '/catalog', bookings: '/bookings' },
    });
  }
});
