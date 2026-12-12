import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRateLimiter, isValidIp } from '../../supabase/functions/_shared/request.ts';
import {
  clearGeoCache,
  extractClientIp,
  extractGeoFromHeaders,
  isPublicRoutableIp,
  resolveVisitorGeo,
  sanitizeVisitorPayload,
  scrubSensitiveQueryParams,
} from '../../supabase/functions/_shared/visitor.ts';

describe('Visitor logging helpers', () => {
  beforeEach(() => {
    clearGeoCache();
  });

  it('extracts valid client IP from cf-connecting-ip or last XFF hop and ignores spoofed x-real-ip', () => {
    expect(
      extractClientIp(
        new Headers({
          'cf-connecting-ip': '198.51.100.9',
          'x-real-ip': '203.0.113.1',
          'x-forwarded-for': '1.1.1.1, 203.0.113.5',
        }),
      ),
    ).toBe('198.51.100.9');

    expect(
      extractClientIp(
        new Headers({
          'x-real-ip': '203.0.113.1',
          'x-forwarded-for': '1.1.1.1, 203.0.113.5',
        }),
      ),
    ).toBe('203.0.113.5');

    expect(extractClientIp(new Headers({ 'x-real-ip': '203.0.113.1' }))).toBe('unknown');
    expect(extractClientIp(new Headers({ 'cf-connecting-ip': 'not:an:ip' }))).toBe('unknown');
    expect(extractClientIp(new Headers())).toBe('unknown');
  });

  it('strictly validates IPv4 and IPv6 syntax and rejects malformed or private addresses', () => {
    expect(isValidIp('203.0.113.5')).toBe(true);
    expect(isValidIp('2606:4700:4700::1111')).toBe(true);
    expect(isValidIp('127.0.0.1:8080')).toBe(false);
    expect(isValidIp('foo:bar')).toBe(false);
    expect(isValidIp('01.2.3.4')).toBe(false);
    expect(isValidIp('1e2.0.0.1')).toBe(false);

    expect(isPublicRoutableIp('203.0.113.5')).toBe(true);
    expect(isPublicRoutableIp('2606:4700:4700::1111')).toBe(true);
    expect(isPublicRoutableIp('::ffff:203.0.113.5')).toBe(true);

    const nonPublic = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '127.0.0.1',
      '127.0.0.1:8080',
      '169.254.1.1',
      '172.16.5.1',
      '192.168.1.10',
      '224.0.0.1',
      '255.255.255.255',
      '::',
      '::0',
      '::1',
      '0:0:0:0:0:0:0:1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'febf::1',
      'ff02::1',
      'foo:bar',
      'unknown',
      '',
    ];
    for (const ip of nonPublic) {
      expect(isPublicRoutableIp(ip), `expected ${ip} to be non-public`).toBe(false);
    }
  });

  it('extracts geo only from valid Cloudflare headers and ignores spoofable x-vercel headers', () => {
    expect(
      extractGeoFromHeaders(
        new Headers({
          'cf-ipcountry': 'ph',
          'cf-ipcity': 'Manila',
          'cf-region': 'Metro%20Manila',
        }),
      ),
    ).toEqual({ country: 'PH', city: 'Manila', region: 'Metro Manila' });

    expect(extractGeoFromHeaders(new Headers({ 'x-vercel-ip-country': 'US' }))).toBeNull();
    expect(extractGeoFromHeaders(new Headers({ 'cf-ipcountry': 'XX' }))).toBeNull();
    expect(extractGeoFromHeaders(new Headers({ 'cf-ipcountry': 'T1' }))).toBeNull();
    expect(extractGeoFromHeaders(new Headers({ 'cf-ipcountry': 'INVALID' }))).toBeNull();
  });

  it('short-circuits GeoIP lookup on headers/private IPs and caches ipwho.is results', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        country_code: 'ph',
        country: 'Philippines',
        region: 'Metro Manila',
        city: 'Quezon City',
      }),
    });

    const fromHeader = await resolveVisitorGeo(
      '203.0.113.5',
      new Headers({ 'cf-ipcountry': 'PH' }),
      fetchMock,
    );
    expect(fromHeader).toEqual({ country: 'PH', city: null, region: null });
    expect(fetchMock).not.toHaveBeenCalled();

    const fromPrivate = await resolveVisitorGeo('127.0.0.1', new Headers(), fetchMock);
    expect(fromPrivate).toEqual({ country: 'Unknown', city: null, region: null });
    expect(fetchMock).not.toHaveBeenCalled();

    const first = await resolveVisitorGeo('203.0.113.5', new Headers(), fetchMock);
    const second = await resolveVisitorGeo('203.0.113.5', new Headers(), fetchMock);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ country: 'PH', city: 'Quezon City', region: 'Metro Manila' });
    expect(second).toEqual(first);
  });

  it('handles GeoIP errors, non-OK statuses, success=false, and empty country_code cleanly', async () => {
    const nonOk = vi.fn().mockResolvedValue({ ok: false });
    expect(await resolveVisitorGeo('203.0.113.10', new Headers(), nonOk)).toEqual({
      country: 'Unknown',
      city: null,
      region: null,
    });

    const apiFail = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: false }),
    });
    expect(await resolveVisitorGeo('203.0.113.11', new Headers(), apiFail)).toEqual({
      country: 'Unknown',
      city: null,
      region: null,
    });

    const emptyCode = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, country_code: '', country: 'Japan', city: 'Tokyo' }),
    });
    expect(await resolveVisitorGeo('203.0.113.12', new Headers(), emptyCode)).toEqual({
      country: 'Japan',
      city: 'Tokyo',
      region: null,
    });

    const networkErr = vi.fn().mockRejectedValue(new Error('timeout'));
    expect(await resolveVisitorGeo('203.0.113.13', new Headers(), networkErr)).toEqual({
      country: 'Unknown',
      city: null,
      region: null,
    });
  });

  it('scrubs sensitive query params, strips control bytes, and rejects unsafe paths/referrers', () => {
    expect(scrubSensitiveQueryParams('/reset-password?code=secret-pkce&tab=1')).toBe(
      '/reset-password?tab=1',
    );
    expect(scrubSensitiveQueryParams('/reset-password?token_hash=abc&type=recovery')).toBe(
      '/reset-password',
    );

    const valid = sanitizeVisitorPayload(
      {
        path: '/reset-password?code=secret\u0000&view=form',
        session_id: 'sess\u0000-123',
        referrer: 'https://google.com/search?q=sukiwash',
      },
      new Headers({ 'user-agent': 'Mozilla/5.0' }),
    );
    expect(valid).toEqual({
      ok: true,
      data: {
        path: '/reset-password?view=form',
        session_id: 'sess-123',
        referrer: 'https://google.com/search?q=sukiwash',
        user_agent: 'Mozilla/5.0',
      },
    });

    const badReferrer = sanitizeVisitorPayload(
      { path: '/catalog', referrer: 'javascript:alert(1)' },
      new Headers(),
    );
    expect(badReferrer.ok).toBe(true);
    if (badReferrer.ok) expect(badReferrer.data.referrer).toBeNull();

    expect(sanitizeVisitorPayload({ path: '//evil.com' }, new Headers()).ok).toBe(false);
    expect(sanitizeVisitorPayload({ path: 'catalog' }, new Headers()).ok).toBe(false);
    expect(sanitizeVisitorPayload(null, new Headers()).ok).toBe(false);
    expect(sanitizeVisitorPayload(['/'], new Headers()).ok).toBe(false);
  });

  it('evicts the oldest rate-limit bucket instead of locking out new visitors when evictOldest=true', () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 2,
      maxBuckets: 2,
      evictOldest: true,
    });

    expect(limiter('ip-1', 1000)).toBe(true);
    expect(limiter('ip-1', 1000)).toBe(true);
    expect(limiter('ip-1', 1000)).toBe(false);
    expect(limiter('ip-2', 1000)).toBe(true);
    expect(limiter('ip-3', 1000)).toBe(true);
  });
});
