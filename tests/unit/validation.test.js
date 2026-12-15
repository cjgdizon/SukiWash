import { describe, expect, it } from 'vitest';
import {
  formatFullName,
  splitFullName,
  validateEmailSyntaxAndDomain,
  validateNamePart,
  verifyEmailDomainDns,
} from '../../supabase/functions/_shared/validation.ts';

describe('Customer name formatting and validation', () => {
  it('formats "Surname, First Name" with trimming and length caps', () => {
    expect(formatFullName('  Santos ', ' Maria  ')).toBe('Santos, Maria');
    expect(formatFullName('Dela Cruz', 'Juan Carlos')).toBe('Dela Cruz, Juan Carlos');
    expect(formatFullName('A'.repeat(80), 'B'.repeat(80))).toBe(`${'A'.repeat(60)}, ${'B'.repeat(58)}`);
  });

  it('splits comma-formatted and space-separated full names cleanly', () => {
    expect(splitFullName('Santos, Maria')).toEqual({ surname: 'Santos', firstName: 'Maria' });
    expect(splitFullName('Dela Cruz, Juan Carlos')).toEqual({
      surname: 'Dela Cruz',
      firstName: 'Juan Carlos',
    });
    expect(splitFullName('Maria Santos')).toEqual({ surname: 'Santos', firstName: 'Maria' });
    expect(splitFullName('Juan Carlos Dela Cruz')).toEqual({
      surname: 'Cruz',
      firstName: 'Juan Carlos Dela',
    });
    expect(splitFullName('Cher')).toEqual({ surname: 'Cher', firstName: '' });
    expect(splitFullName('')).toEqual({ surname: '', firstName: '' });
  });

  it('validates surname and first name parts against blank, commas, and >60 chars', () => {
    expect(validateNamePart('Santos', 'Surname')).toBeNull();
    expect(validateNamePart('Dela Cruz', 'Surname')).toBeNull();
    expect(validateNamePart('   ', 'Surname')).toContain('required');
    expect(validateNamePart('Santos, Jr.', 'Surname')).toContain('comma');
    expect(validateNamePart('A'.repeat(61), 'First name')).toContain('60');
  });
});

describe('Real email syntax, domain blocklist, and DNS verification', () => {
  it('accepts real, well-formed email addresses and normalizes casing', () => {
    expect(validateEmailSyntaxAndDomain('  Maria.Santos+wash@Gmail.COM ')).toEqual({
      ok: true,
      normalized: 'maria.santos+wash@gmail.com',
      domain: 'gmail.com',
    });
    expect(validateEmailSyntaxAndDomain('owner@sukiwash.ph')).toEqual({
      ok: true,
      normalized: 'owner@sukiwash.ph',
      domain: 'sukiwash.ph',
    });
  });

  it('rejects malformed syntax, consecutive dots, leading/trailing dots, and oversized parts', () => {
    for (const bad of [
      '',
      '   ',
      'plainaddress',
      'two@@gmail.com',
      '.lead@gmail.com',
      'trail.@gmail.com',
      'consec..dots@gmail.com',
      'user@bad..domain.com',
      'user@-bad.com',
      'user@bad-.com',
      'user@domain.123',
      'user@domain.a',
      `${'a'.repeat(65)}@gmail.com`,
      `${'a'.repeat(245)}@gmail.com`,
    ]) {
      const res = validateEmailSyntaxAndDomain(bad);
      expect(res.ok, `expected "${bad}" to be rejected`).toBe(false);
    }
  });

  it('rejects reserved TLDs and placeholder/disposable domains including subdomains', () => {
    for (const fake of [
      'user@sukiwash.test',
      'user@site.invalid',
      'user@site.example',
      'user@host.localhost',
      'user@office.local',
      'user@corp.internal',
      'user@example.com',
      'user@sub.example.org',
      'user@mailinator.com',
      'user@inbox.mailinator.com',
      'user@yopmail.com',
      'user@tempmail.com',
      'user@fake.com',
      'user@guerrillamail.com',
    ]) {
      const res = validateEmailSyntaxAndDomain(fake);
      expect(res.ok, `expected "${fake}" to be rejected`).toBe(false);
    }
  });

  it('passes DNS verification when MX records exist', async () => {
    const calls = [];
    const resolver = async (domain, type) => {
      calls.push([domain, type]);
      if (type === 'MX') return [{ exchange: 'alt1.gmail-smtp-in.l.google.com', preference: 5 }];
      return [];
    };

    const res = await verifyEmailDomainDns('gmail.com', resolver);
    expect(res).toEqual({ ok: true });
    expect(calls).toEqual([['gmail.com', 'MX']]);
  });

  it('falls back to A / AAAA records when MX is absent', async () => {
    const calls = [];
    const resolver = async (domain, type) => {
      calls.push([domain, type]);
      if (type === 'MX') return [];
      if (type === 'A') return ['203.0.113.10'];
      return [];
    };

    const res = await verifyEmailDomainDns('smallshop.ph', resolver);
    expect(res).toEqual({ ok: true });
    expect(calls).toEqual([
      ['smallshop.ph', 'MX'],
      ['smallshop.ph', 'A'],
    ]);
  });

  it('rejects domains with NXDOMAIN / NotFound across MX, A, and AAAA', async () => {
    const notFoundErr = Object.assign(new Error('No records found (NXDOMAIN)'), {
      name: 'NotFound',
    });
    const resolver = async () => {
      throw notFoundErr;
    };

    const res = await verifyEmailDomainDns('definitely-not-a-real-domain-xyz.com', resolver);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('does not appear to accept mail');
    }
  });

  it('fails open on transient network/timeout errors so valid users are not blocked', async () => {
    const resolver = async () => {
      throw new Error('ECONNRESET network unreachable');
    };

    const res = await verifyEmailDomainDns('gmail.com', resolver);
    expect(res).toEqual({ ok: true });
  });
});
