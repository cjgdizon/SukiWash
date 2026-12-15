import { supabase } from '@/lib/supabase';
import type { CatalogData } from '@/lib/types';
import { validateRealEmail } from '@/lib/validation';

export function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase URL and anon key are not configured in this build.');
  }
  return supabase;
}

export async function fetchPublicCatalog(): Promise<CatalogData> {
  const client = requireSupabase();
  const [settingsRes, hoursRes, baysRes, vtRes, svcRes, pricesRes] = await Promise.all([
    client.from('shop_settings').select('*').eq('settings_id', 1).maybeSingle(),
    client.from('operating_hours').select('*').order('weekday', { ascending: true }),
    client.from('bays').select('*').order('name', { ascending: true }),
    client.from('vehicle_types').select('*').order('name', { ascending: true }),
    client.from('services').select('*').order('kind', { ascending: false }).order('name', { ascending: true }),
    client.from('service_prices').select('*'),
  ]);

  if (settingsRes.error) throw settingsRes.error;
  if (hoursRes.error) throw hoursRes.error;
  if (baysRes.error) throw baysRes.error;
  if (vtRes.error) throw vtRes.error;
  if (svcRes.error) throw svcRes.error;
  if (pricesRes.error) throw pricesRes.error;

  return {
    settings: settingsRes.data ?? null,
    hours: hoursRes.data ?? [],
    bays: baysRes.data ?? [],
    vehicleTypes: vtRes.data ?? [],
    services: svcRes.data ?? [],
    prices: pricesRes.data ?? [],
  };
}

export interface DispatchResult {
  event_id: string;
  channel: 'email' | 'sms';
  delivery_status: 'sent' | 'failed';
  error_message?: string | null;
}

/**
 * Triggers the notify-dispatch Edge Function right after a booking, status change,
 * or payment so email and SMS send in seconds instead of waiting for the next cron sweep.
 * Never throws so core workflows always complete cleanly.
 */
export async function dispatchNotificationEvent(eventId: string | null | undefined): Promise<DispatchResult[]> {
  if (!eventId || !supabase) return [];
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    const url = import.meta.env.VITE_SUPABASE_URL;
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !anonKey || !token) return [];

    const res = await fetch(`${url}/functions/v1/notify-dispatch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ event_id: eventId }),
    });
    if (!res.ok) return [];
    const json = await res.json().catch(() => ({}));
    return Array.isArray(json?.results) ? (json.results as DispatchResult[]) : [];
  } catch {
    return [];
  }
}

export interface ChatbotQueryResponse {
  reply: string;
  fallback: boolean;
  reason?: string;
  grounded_scope: 'public_catalog_only' | 'catalog_and_own_bookings';
  links: { catalog: string; bookings: string };
}

export async function queryChatbotEdge(question: string): Promise<ChatbotQueryResponse> {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return {
      reply:
        'Live shop chat is not connected right now. You can browse active packages and prices in /catalog or check your bookings in /bookings.',
      fallback: true,
      grounded_scope: 'public_catalog_only',
      links: { catalog: '/catalog', bookings: '/bookings' },
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: anonKey,
  };

  if (supabase) {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
  }

  const res = await fetch(`${url}/functions/v1/chatbot-query`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ question }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof json?.error === 'string' ? json.error : 'Could not reach the assistant.');
  }

  return json as ChatbotQueryResponse;
}

export async function callStaffAdmin(payload: Record<string, unknown>) {
  const client = requireSupabase();
  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!token || !url || !anonKey) {
    throw new Error('You must be signed in as the shop owner to manage staff.');
  }

  const res = await fetch(`${url}/functions/v1/staff-admin`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof json?.error === 'string' ? json.error : 'Staff action failed.');
  }
  return json;
}

export async function validateEmailDeliverable(
  email: string,
): Promise<{ valid: true; normalized: string } | { valid: false; error: string }> {
  const localCheck = validateRealEmail(email);
  if (!localCheck.ok) {
    return { valid: false, error: localCheck.error };
  }

  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return { valid: true, normalized: localCheck.normalized };
  }

  try {
    const res = await fetch(`${url}/functions/v1/validate-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
      },
      body: JSON.stringify({ email: localCheck.normalized }),
    });
    if (!res.ok) {
      return { valid: true, normalized: localCheck.normalized };
    }
    const json = await res.json().catch(() => null);
    if (json && json.valid === false && typeof json.error === 'string') {
      return { valid: false, error: json.error };
    }
    return { valid: true, normalized: localCheck.normalized };
  } catch {
    return { valid: true, normalized: localCheck.normalized };
  }
}

export async function logVisitorNavigation(payload: {
  path: string;
  session_id: string | null;
  referrer?: string;
}): Promise<void> {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return;

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      apikey: anonKey,
    };
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      if (data.session?.access_token) {
        headers.Authorization = `Bearer ${data.session.access_token}`;
      }
    }
    await fetch(`${url}/functions/v1/visitor-log`, {
      method: 'POST',
      headers,
      keepalive: true,
      body: JSON.stringify(payload),
    });
  } catch {
    // Silent failure: visitor logging must never block or disrupt navigation.
  }
}

/** Returns YYYY-MM-DD in Asia/Manila timezone. */
export function getManilaDateString(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(date);
}

/** Formats HH:MM:SS SQL time string into 12-hour clock (e.g. 8:00 AM). */
export function formatSqlTime(timeStr: string | null | undefined): string {
  if (!timeStr) return '--';
  const [hRaw, mRaw] = timeStr.split(':');
  const h = Number(hRaw);
  const m = Number(mRaw ?? 0);
  if (!Number.isFinite(h)) return timeStr;
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

export const WEEKDAY_NAMES = [
  '',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export function splitInclusions(inclusions: string): string[] {
  const clean = (raw: string) =>
    raw
      .trim()
      .replace(/^(and|&|plus)\s+/i, '')
      .replace(/\.+$/, '')
      .trim();

  let parts = inclusions.split(/[•;\n,]+/).map(clean).filter(Boolean);

  if (parts.length === 1 && /\s+(?:plus|and)\s+/i.test(parts[0])) {
    parts = parts[0]
      .split(/\s+(?:plus|and)\s+/i)
      .map(clean)
      .filter(Boolean);
  }

  return parts.map((s) => s.charAt(0).toUpperCase() + s.slice(1));
}
