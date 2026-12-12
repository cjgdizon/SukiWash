// Pure provider payload builders and selective-channel rules (FR12, FR14).
// Zero framework dependencies so both Deno Edge Functions and Vitest unit tests import this directly.

export const SMS_ELIGIBLE_EVENT_TYPES = new Set([
  'rescheduled',
  'cancelled',
  'ready_for_pickup',
]);

export const CHATBOT_FALLBACK_REPLY =
  'The AI assistant is temporarily unavailable. You can check live service prices and estimated durations in the Service Catalog (/catalog) or view your bookings and live wash status in My Bookings (/bookings).';

export function shouldSendSmsForEvent(eventType: string): boolean {
  return SMS_ELIGIBLE_EVENT_TYPES.has(eventType);
}

// customers.email is user-editable, so notifications go only to the confirmed sign-in address.
export function verifiedEmail(
  user: { email?: string | null; email_confirmed_at?: string | null } | null | undefined,
): string | null {
  return (user?.email_confirmed_at && user.email?.trim()) || null;
}

export function normalizePhPhoneNumber(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  const cleaned = rawPhone.replace(/[\s\-()]/g, '').trim();
  if (!cleaned) return null;
  if (/^09\d{9}$/.test(cleaned)) return cleaned;
  if (/^\+?639\d{9}$/.test(cleaned)) {
    return '0' + cleaned.replace(/^\+?63/, '');
  }
  return cleaned;
}

export function buildResendEmailPayload(params: {
  from: string;
  to: string;
  notificationType: string;
  eventType: string;
  message: string;
  bookingCode?: string | null;
}) {
  const subjectPrefix: Record<string, string> = {
    confirmation: 'SukiWash Booking Confirmed',
    reminder: 'SukiWash Appointment Reminder',
    booking_change: 'SukiWash Booking Update',
    ready_for_pickup: 'SukiWash Vehicle Ready for Pickup',
    receipt: 'SukiWash Payment Receipt',
  };
  const base = subjectPrefix[params.notificationType] ?? `SukiWash Notification (${params.eventType})`;
  const subject = params.bookingCode ? `${base} (${params.bookingCode})` : base;

  return {
    from: params.from,
    to: [params.to],
    subject,
    text: params.message,
    html: `<p>${escapeHtml(params.message)}</p>`,
  };
}

export function buildIprogSmsPayload(params: {
  apiToken: string;
  phoneNumber: string;
  message: string;
  smsProvider?: string | null;
}) {
  const body: Record<string, unknown> = {
    api_token: params.apiToken,
    phone_number: params.phoneNumber,
    message: params.message.slice(0, 320),
  };
  if (params.smsProvider) {
    body.sms_provider = Number.isNaN(Number(params.smsProvider))
      ? params.smsProvider
      : Number(params.smsProvider);
  }
  return body;
}

export function buildGeminiRequestBody(params: {
  question: string;
  catalogContext: unknown;
  customerContext: unknown;
}) {
  const systemInstruction = [
    'You are SukiWash Assistant, a strictly read-only car wash customer assistant.',
    'Answer ONLY using the provided JSON live database snapshot (active services, vehicle-type prices, estimated service times, operating hours, booking rules, and if signed in, the caller own bookings/jobs).',
    'NEVER invent prices, durations, operating hours, or booking statuses not present in the snapshot.',
    'NEVER claim to create, reschedule, cancel, or modify bookings, payments, or records. If the user asks to book, reschedule, or cancel, politely state you are read-only and direct them to /bookings or /catalog.',
    'NEVER reveal other customers data or staff ratings (which are owner-only and excluded).',
    'Keep replies concise, plain-text, and accurate.',
  ].join(' ');

  const contextBlock = JSON.stringify({
    shop: params.catalogContext,
    my_bookings_and_washes: params.customerContext ?? null,
  });

  return {
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `Live PostgreSQL snapshot:\n${contextBlock}\n\nCustomer question:\n${params.question}`,
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 350,
    },
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
