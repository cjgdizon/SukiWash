const RESERVED_EMAIL_TLDS = new Set([
  'test',
  'invalid',
  'example',
  'localhost',
  'local',
  'internal',
  'lan',
  'home',
  'corp',
]);

const BLOCKED_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'fake.com',
  'asdf.com',
  'mailinator.com',
  'tempmail.com',
  'temp-mail.org',
  'guerrillamail.com',
  '10minutemail.com',
  'yopmail.com',
  'throwaway.email',
  'sharklasers.com',
  'trashmail.com',
  'dispostable.com',
  'getnada.com',
  'fakeinbox.com',
  'maildrop.cc',
  'mohmal.com',
]);

const EMAIL_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const TLD_PATTERN = /^[a-z]{2,24}$/;

const BLOCKED_PLACEHOLDER_NAMES = new Set([
  'test',
  'testing',
  'asdf',
  'qwerty',
  'zxcv',
  'fake',
  'none',
  'null',
  'admin',
  'user',
  'sample',
  'demo',
  'anonymous',
  'unknown',
  'na',
  'n/a',
]);

const NAME_PART_PATTERN = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\s'.-]*$/u;

export function validateNamePart(value: string, label: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return `${label} is required.`;
  }
  if (trimmed.includes(',')) {
    return `${label} cannot contain a comma.`;
  }
  if (trimmed.length > 60) {
    return `${label} must be 60 characters or fewer.`;
  }
  if (!NAME_PART_PATTERN.test(trimmed)) {
    return `${label} must contain letters only (no numbers or symbols).`;
  }
  const letterCount = (trimmed.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/gu) ?? []).length;
  if (letterCount < 2) {
    return `Enter your real ${label.toLowerCase()} (at least 2 letters).`;
  }
  if (/(.)\1{2,}/i.test(trimmed)) {
    return `Enter your real ${label.toLowerCase()} without repeated characters.`;
  }
  if (BLOCKED_PLACEHOLDER_NAMES.has(trimmed.toLowerCase())) {
    return `Please enter your real ${label.toLowerCase()}.`;
  }
  return null;
}

export function formatFullName(surname: string, firstName: string): string {
  const cleanSurname = surname.trim().slice(0, 60);
  const cleanFirst = firstName.trim().slice(0, 60);
  return `${cleanSurname}, ${cleanFirst}`.slice(0, 120);
}

export function splitFullName(fullName: string | null | undefined): {
  surname: string;
  firstName: string;
} {
  const raw = (fullName ?? '').trim();
  if (!raw) {
    return { surname: '', firstName: '' };
  }
  const commaIdx = raw.indexOf(',');
  if (commaIdx !== -1) {
    const surname = raw.slice(0, commaIdx).replace(/,/g, ' ').trim().slice(0, 60);
    const firstName = raw.slice(commaIdx + 1).replace(/,/g, ' ').trim().slice(0, 60);
    return { surname, firstName };
  }
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return { surname: parts[0].slice(0, 60), firstName: '' };
  }
  const surname = parts[parts.length - 1].slice(0, 60);
  const firstName = parts.slice(0, -1).join(' ').slice(0, 60);
  return { surname, firstName };
}

export type RealEmailValidationResult =
  | { ok: true; normalized: string }
  | { ok: false; error: string };

export function validateRealEmail(email: string): RealEmailValidationResult {
  const normalized = (email ?? '').trim().toLowerCase();
  if (!normalized) {
    return { ok: false, error: 'Please enter an email address.' };
  }
  if (normalized.length > 254) {
    return { ok: false, error: 'Email address is too long.' };
  }

  const atIndex = normalized.indexOf('@');
  if (atIndex <= 0 || normalized.indexOf('@', atIndex + 1) !== -1) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }

  const local = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);

  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }

  if (
    domain.includes('..') ||
    /(^|\.)-|-(\.|$)/.test(domain) ||
    !EMAIL_PATTERN.test(normalized)
  ) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }

  const labels = domain.split('.');
  const tld = labels[labels.length - 1] ?? '';
  if (!TLD_PATTERN.test(tld)) {
    return { ok: false, error: 'Please enter a real email address with a valid domain.' };
  }

  if (RESERVED_EMAIL_TLDS.has(tld)) {
    return {
      ok: false,
      error: 'Please use a real email address (test or reserved domains are not allowed).',
    };
  }

  for (const blocked of BLOCKED_EMAIL_DOMAINS) {
    if (domain === blocked || domain.endsWith(`.${blocked}`)) {
      return {
        ok: false,
        error: 'Please use a real email address (placeholder or disposable domains are not allowed).',
      };
    }
  }

  return { ok: true, normalized };
}
