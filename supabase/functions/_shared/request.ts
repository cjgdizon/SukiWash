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

export function resolveRateLimitKey(userId: string | null, headers: Headers): string {
  if (userId) return `user:${userId}`;
  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return `ip:${cfIp}`;
  // shortcut: assumes a single trusted edge proxy appends the client IP to XFF; switch to explicit proxy-hop config if behind multiple hops
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const hops = xff.split(',').map((part) => part.trim()).filter(Boolean);
    if (hops.length > 0) return `ip:${hops[hops.length - 1]}`;
  }
  return 'ip:anonymous';
}
