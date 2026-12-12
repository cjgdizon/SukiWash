import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { resolveRateLimitKey } from '../_shared/request.ts';
import { validateEmailSyntaxAndDomain, verifyEmailDomainDns } from '../_shared/validation.ts';

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;
const RATE_MAX_BUCKETS = 1000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const rateKey = resolveRateLimitKey(null, req.headers);
    if (!checkRateLimit(rateKey)) {
      return jsonResponse(
        { valid: false, error: 'Too many email checks. Please wait a minute and try again.' },
        429,
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawEmail = String(body?.email ?? '');

    const syntax = validateEmailSyntaxAndDomain(rawEmail);
    if (!syntax.ok) {
      return jsonResponse({ valid: false, error: syntax.error }, 200);
    }

    const dns = await verifyEmailDomainDns(syntax.domain);
    if (!dns.ok) {
      return jsonResponse({ valid: false, error: dns.error }, 200);
    }

    return jsonResponse({ valid: true, normalized: syntax.normalized }, 200);
  } catch (err) {
    return jsonResponse(
      { valid: false, error: err instanceof Error ? err.message : 'Email validation failed.' },
      500,
    );
  }
});
