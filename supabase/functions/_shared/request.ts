// Pure HTTP request-security helpers with zero framework dependencies
// so both Deno Edge Functions and Vitest unit tests can import directly.

export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

const IPV4_OCTET_RE = /^(?:0|[1-9]\d{0,2})$/;
const IPV6_GROUP_RE = /^[0-9a-f]{1,4}$/i;

export function parseIpv4(raw: string): [number, number, number, number] | null {
  const parts = raw.trim().split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!IPV4_OCTET_RE.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    octets.push(n);
  }
  return octets as [number, number, number, number];
}

export function parseIpv6(raw: string): number[] | null {
  const value = raw.trim().toLowerCase();
  if (!value || !value.includes(':')) return null;
  const doubleColonParts = value.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSegment = (segment: string, allowIpv4Tail: boolean): number[] | null => {
    if (!segment) return [];
    const tokens = segment.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (allowIpv4Tail && i === tokens.length - 1 && token.includes('.')) {
        const ipv4 = parseIpv4(token);
        if (!ipv4) return null;
        out.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]);
      } else {
        if (!IPV6_GROUP_RE.test(token)) return null;
        out.push(parseInt(token, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegment(doubleColonParts[0], true);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSegment(doubleColonParts[0], false);
  const right = parseSegment(doubleColonParts[1], true);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isValidIp(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 45) return false;
  return parseIpv4(trimmed) !== null || parseIpv6(trimmed) !== null;
}

export function extractClientIp(headers: Headers): string {
  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp && isValidIp(cfIp)) return cfIp;

  // shortcut: assumes a single trusted edge proxy appends the client IP to XFF; switch to explicit proxy-hop config if behind multiple hops
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const hops = xff.split(',').map((part) => part.trim()).filter(Boolean);
    const candidate = hops[hops.length - 1];
    if (candidate && isValidIp(candidate)) return candidate;
  }

  return 'unknown';
}

export function resolveRateLimitKey(userId: string | null, headers: Headers): string {
  if (userId) return `user:${userId}`;
  const ip = extractClientIp(headers);
  return ip === 'unknown' ? 'ip:anonymous' : `ip:${ip}`;
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  maxBuckets: number;
  evictOldest?: boolean;
}

export function createRateLimiter({
  windowMs,
  maxRequests,
  maxBuckets,
  evictOldest = false,
}: RateLimiterOptions): (key: string, now?: number) => boolean {
  // shortcut: isolate-local Map without shared KV; move to Upstash/Postgres rate table if multi-isolate abuse occurs
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (key: string, now = Date.now()): boolean => {
    const entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      if (buckets.size >= maxBuckets) {
        for (const [k, v] of buckets) {
          if (now > v.resetAt) buckets.delete(k);
        }
        if (buckets.size >= maxBuckets) {
          if (!evictOldest) return false;
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) buckets.delete(oldestKey);
        }
      }
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (entry.count >= maxRequests) return false;
    entry.count += 1;
    return true;
  };
}
