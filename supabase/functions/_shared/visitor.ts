// Visitor IP classification, GeoIP resolution, and payload-sanitization helpers
// shared by the visitor-log Edge Function and Vitest unit tests.

import { extractClientIp, parseIpv4, parseIpv6 } from './request.ts';

export { extractClientIp };

export interface VisitorGeo {
  country: string;
  city: string | null;
  region: string | null;
}

export interface SanitizedVisitorPayload {
  path: string;
  session_id: string | null;
  referrer: string | null;
  user_agent: string | null;
}

const UNKNOWN_GEO: VisitorGeo = { country: 'Unknown', city: null, region: null };
const UNKNOWN_GEO_CODES = new Set(['XX', 'T1']);
const ISO_COUNTRY_RE = /^[A-Z]{2}$/;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;
const SENSITIVE_QUERY_KEYS = new Set([
  'code',
  'token',
  'token_hash',
  'access_token',
  'refresh_token',
  'type',
]);
const DEFAULT_GEOIP_TIMEOUT_MS = 1500;
const GEO_CACHE_TTL_MS = 60 * 60 * 1000;
const GEO_CACHE_MAX_ENTRIES = 2000;

// shortcut: isolate-local GeoIP cache; move to shared KV if multi-isolate traffic exhausts ipwho.is quota
const geoCache = new Map<string, { value: VisitorGeo; expiresAt: number }>();

export function clearGeoCache(): void {
  geoCache.clear();
}

function isPublicIpv4([a, b]: [number, number, number, number]): boolean {
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a >= 224) return false;
  return true;
}

export function isPublicRoutableIp(ip: string): boolean {
  const ipv4 = parseIpv4(ip);
  if (ipv4) return isPublicIpv4(ipv4);

  const groups = parseIpv6(ip);
  if (!groups) return false;

  const isAllZero = groups.every((g) => g === 0);
  if (isAllZero) return false;

  const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
  if (isLoopback) return false;

  // IPv4-mapped IPv6 (::ffff:a.b.c.d or ::ffff:xxxx:yyyy)
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return isPublicIpv4([
      groups[6] >> 8,
      groups[6] & 0xff,
      groups[7] >> 8,
      groups[7] & 0xff,
    ]);
  }

  const first = groups[0];
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return false; // ff00::/8 multicast
  return true;
}

function stripControlChars(value: string): string {
  return value.replace(CONTROL_CHARS_RE, '').trim();
}

function normalizeGeoText(value: unknown, maxLen = 120): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = stripControlChars(value);
  return cleaned ? cleaned.slice(0, maxLen) : null;
}

function decodeHeaderGeoText(value: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    return normalizeGeoText(decodeURIComponent(trimmed), 120);
  } catch {
    return normalizeGeoText(trimmed, 120);
  }
}

export function extractGeoFromHeaders(headers: Headers): VisitorGeo | null {
  const rawCountry = headers.get('cf-ipcountry')?.trim().toUpperCase() ?? '';
  if (!ISO_COUNTRY_RE.test(rawCountry) || UNKNOWN_GEO_CODES.has(rawCountry)) {
    return null;
  }

  return {
    country: rawCountry,
    city: decodeHeaderGeoText(headers.get('cf-ipcity')),
    region: decodeHeaderGeoText(headers.get('cf-region')),
  };
}

function setGeoCache(ip: string, value: VisitorGeo, now: number): void {
  if (geoCache.size >= GEO_CACHE_MAX_ENTRIES) {
    const oldestKey = geoCache.keys().next().value;
    if (oldestKey !== undefined) geoCache.delete(oldestKey);
  }
  geoCache.set(ip, { value, expiresAt: now + GEO_CACHE_TTL_MS });
}

export async function resolveVisitorGeo(
  ip: string,
  headers: Headers,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = DEFAULT_GEOIP_TIMEOUT_MS,
): Promise<VisitorGeo> {
  const fromHeaders = extractGeoFromHeaders(headers);
  if (fromHeaders) return fromHeaders;

  if (!isPublicRoutableIp(ip)) {
    return UNKNOWN_GEO;
  }

  const now = Date.now();
  const cached = geoCache.get(ip);
  if (cached && now < cached.expiresAt) {
    return cached.value;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(
      `https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country,country_code,region,city`,
      { signal: controller.signal },
    );
    if (!res.ok) return UNKNOWN_GEO;

    const data = (await res.json()) as {
      success?: boolean;
      country?: string;
      country_code?: string;
      region?: string;
      city?: string;
    };
    if (data?.success === false) return UNKNOWN_GEO;

    const code = normalizeGeoText(data?.country_code, 8)?.toUpperCase() ?? '';
    const country =
      ISO_COUNTRY_RE.test(code) && !UNKNOWN_GEO_CODES.has(code)
        ? code
        : normalizeGeoText(data?.country, 64) ?? 'Unknown';

    const resolved: VisitorGeo = {
      country,
      city: normalizeGeoText(data?.city, 120),
      region: normalizeGeoText(data?.region, 120),
    };
    setGeoCache(ip, resolved, now);
    return resolved;
  } catch {
    return UNKNOWN_GEO;
  } finally {
    clearTimeout(timer);
  }
}

export function scrubSensitiveQueryParams(rawPath: string): string {
  const queryIndex = rawPath.indexOf('?');
  if (queryIndex === -1) return rawPath;
  const pathname = rawPath.slice(0, queryIndex);
  const params = new URLSearchParams(rawPath.slice(queryIndex + 1));
  let mutated = false;
  for (const key of Array.from(params.keys())) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      params.delete(key);
      mutated = true;
    }
  }
  if (!mutated) return rawPath;
  const cleanedSearch = params.toString();
  return cleanedSearch ? `${pathname}?${cleanedSearch}` : pathname;
}

function sanitizeReferrer(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = stripControlChars(raw);
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString().slice(0, 1000);
  } catch {
    return null;
  }
}

export function sanitizeVisitorPayload(
  body: unknown,
  headers: Headers,
): { ok: true; data: SanitizedVisitorPayload } | { ok: false; error: string } {
  const record =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const rawPath = typeof record.path === 'string' ? stripControlChars(record.path) : '';
  if (!rawPath || !rawPath.startsWith('/') || rawPath.startsWith('//')) {
    return { ok: false, error: 'A valid relative path starting with / is required.' };
  }

  const path = scrubSensitiveQueryParams(rawPath).slice(0, 500);
  const sessionId =
    typeof record.session_id === 'string'
      ? stripControlChars(record.session_id).slice(0, 100) || null
      : null;
  const userAgent = stripControlChars(headers.get('user-agent') ?? '').slice(0, 500) || null;

  return {
    ok: true,
    data: {
      path,
      session_id: sessionId,
      referrer: sanitizeReferrer(record.referrer),
      user_agent: userAgent,
    },
  };
}
