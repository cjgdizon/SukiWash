import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6';
import { type ActiveAccount, loadActiveAccount, resolveUserClient } from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  buildIprogSmsPayload,
  buildResendEmailPayload,
  normalizePhPhoneNumber,
  shouldSendSmsForEvent,
  verifiedEmail,
} from '../_shared/providers.ts';
import { timingSafeEqual } from '../_shared/request.ts';

const PROVIDER_TIMEOUT_MS = 4000;
const STAFF_DISPATCH_ROLES = new Set(['owner', 'cashier']);

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROVIDER_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function sanitizeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? 'Unknown provider error');
  return msg.slice(0, 240);
}

async function claimChannel(
  admin: SupabaseClient,
  channel: 'email' | 'sms',
  notice: { notification_id: string; event_id: string },
  isRetry: boolean,
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  if (!isRetry) {
    const { error } = await admin.from('notification_deliveries').insert({
      notification_id: notice.notification_id,
      event_id: notice.event_id,
      channel,
      delivery_status: 'pending',
      attempted_at: nowIso,
    });
    if (error) {
      if (error.code === '23505') return false;
      throw error;
    }
    return true;
  }

  const { data, error } = await admin
    .from('notification_deliveries')
    .update({ delivery_status: 'pending', error_message: null, attempted_at: nowIso })
    .eq('event_id', notice.event_id)
    .eq('channel', channel)
    .eq('delivery_status', 'failed')
    .select('delivery_id');
  if (error) throw error;
  return Boolean(data && data.length > 0);
}

async function deliverChannel(
  admin: SupabaseClient,
  channel: 'email' | 'sms',
  notice: { notification_id: string; event_id: string },
  isRetry: boolean,
  send: () => Promise<string>,
) {
  const claimed = await claimChannel(admin, channel, notice, isRetry);
  if (!claimed) {
    return { event_id: notice.event_id, channel, delivery_status: 'skipped', error_message: null };
  }

  let status: 'sent' | 'failed' = 'failed';
  let providerMsgId: string | null = null;
  let errorMsg: string | null = null;

  try {
    providerMsgId = await send();
    status = 'sent';
  } catch (err) {
    errorMsg = sanitizeError(err);
  }

  await admin
    .from('notification_deliveries')
    .update({
      delivery_status: status,
      provider_message_id: providerMsgId,
      error_message: errorMsg ? errorMsg.slice(0, 240) : null,
      attempted_at: new Date().toISOString(),
    })
    .eq('event_id', notice.event_id)
    .eq('channel', channel);

  return { event_id: notice.event_id, channel, delivery_status: status, error_message: errorMsg };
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
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const cronSecret = Deno.env.get('CRON_SECRET') ?? '';

    const incomingCronSecret = req.headers.get('x-cron-secret') ?? '';
    const authHeader = req.headers.get('Authorization') ?? '';

    const admin = createClient(supabaseUrl, serviceRoleKey);

    let isSystemCaller = false;
    let callerAccount: ActiveAccount | null = null;

    if (cronSecret && incomingCronSecret && timingSafeEqual(incomingCronSecret, cronSecret)) {
      isSystemCaller = true;
    } else if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length);
      if (serviceRoleKey && token && timingSafeEqual(token, serviceRoleKey)) {
        isSystemCaller = true;
      } else {
        const auth = await resolveUserClient(supabaseUrl, anonKey, authHeader);
        if (!auth.ok) return jsonResponse({ error: 'Unauthorized dispatch trigger' }, 401);
        callerAccount = await loadActiveAccount(admin, auth.userId);
        if (!callerAccount) return jsonResponse({ error: 'Account is inactive or missing' }, 403);
      }
    }

    if (!isSystemCaller && !callerAccount) {
      return jsonResponse({ error: 'Unauthorized dispatch trigger' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const eventId = typeof body?.event_id === 'string' ? body.event_id.trim() : null;
    const sweep = Boolean(body?.sweep);

    if (!eventId && !sweep) {
      return jsonResponse({ error: 'Provide event_id or sweep: true' }, 400);
    }
    if (sweep && !isSystemCaller) {
      return jsonResponse({ error: 'Global sweep requires cron or service-role privilege' }, 403);
    }

    // Explicit allowlist: only system callers and owner/cashier may dispatch across recipients
    const canDispatchAnyRecipient = isSystemCaller || (callerAccount !== null && STAFF_DISPATCH_ROLES.has(callerAccount.role));

    interface PendingNotice {
      notice: { notification_id: string; event_id: string; recipient_id: string; type: string; message: string };
      eventType: string;
      bookingId: string | null;
      channels: Array<{ channel: 'email' | 'sms'; isRetry: boolean }>;
    }

    const pendingNotices: PendingNotice[] = [];

    if (eventId) {
      let query = admin
        .from('notifications')
        .select(`
          notification_id,
          event_id,
          recipient_id,
          type,
          message,
          events!inner (event_type, booking_id),
          notification_deliveries (channel, delivery_status)
        `)
        .eq('event_id', eventId);

      if (!canDispatchAnyRecipient && callerAccount) {
        query = query.eq('recipient_id', callerAccount.account_id);
      }

      const { data: notices, error: noticesErr } = await query;
      if (noticesErr) return jsonResponse({ error: noticesErr.message }, 500);

      for (const notice of notices ?? []) {
        const ev = Array.isArray(notice.events) ? notice.events[0] : notice.events;
        const eventType = String(ev?.event_type ?? '');
        const deliveries = Array.isArray(notice.notification_deliveries) ? notice.notification_deliveries : [];
        const channels: PendingNotice['channels'] = [];

        const emailRow = deliveries.find((d) => d.channel === 'email');
        if (!emailRow || emailRow.delivery_status === 'failed') {
          channels.push({ channel: 'email', isRetry: Boolean(emailRow) });
        }
        const smsRow = deliveries.find((d) => d.channel === 'sms');
        if (shouldSendSmsForEvent(eventType) && (!smsRow || smsRow.delivery_status === 'failed')) {
          channels.push({ channel: 'sms', isRetry: Boolean(smsRow) });
        }
        if (channels.length > 0) {
          pendingNotices.push({ notice, eventType, bookingId: ev?.booking_id ?? null, channels });
        }
      }
    } else {
      const { data: sweepRows, error: sweepErr } = await admin.rpc('get_pending_dispatch_notifications', {
        p_limit: 10,
      });
      if (sweepErr) return jsonResponse({ error: sweepErr.message }, 500);

      for (const row of (sweepRows ?? []) as Array<{
        notification_id: string;
        event_id: string;
        recipient_id: string;
        type: string;
        message: string;
        event_type: string;
        booking_id: string | null;
      }>) {
        const channels: PendingNotice['channels'] = [{ channel: 'email', isRetry: false }];
        if (shouldSendSmsForEvent(row.event_type)) {
          channels.push({ channel: 'sms', isRetry: false });
        }
        pendingNotices.push({
          notice: row,
          eventType: row.event_type,
          bookingId: row.booking_id,
          channels,
        });
      }
    }

    const recipientIds = [...new Set(pendingNotices.map((p) => p.notice.recipient_id))];
    const bookingIds = [...new Set(pendingNotices.map((p) => p.bookingId).filter((id): id is string => Boolean(id)))];

    const [customersRes, bookingsRes] = await Promise.all([
      recipientIds.length > 0
        ? admin.from('customers').select('customer_id, account_id, full_name, phone').in('account_id', recipientIds)
        : Promise.resolve({ data: [] as Array<{ account_id: string; phone: string | null }> }),
      bookingIds.length > 0
        ? admin.from('bookings').select('booking_id, booking_code').in('booking_id', bookingIds)
        : Promise.resolve({ data: [] as Array<{ booking_id: string; booking_code: string | null }> }),
    ]);

    const customerByAccount = new Map((customersRes.data ?? []).map((c) => [c.account_id, c]));
    const bookingCodeById = new Map((bookingsRes.data ?? []).map((b) => [b.booking_id, b.booking_code]));

    const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const resendFrom = Deno.env.get('RESEND_FROM_EMAIL') ?? 'SukiWash <noreply@sukiwash.local>';
    const gmailUser = Deno.env.get('GMAIL_USER') ?? '';
    const gmailAppPassword = Deno.env.get('GMAIL_APP_PASSWORD') ?? '';
    const gmailTransport =
      gmailUser && gmailAppPassword
        ? nodemailer.createTransport({
            service: 'gmail',
            auth: { user: gmailUser, pass: gmailAppPassword },
          })
        : null;
    const iprogToken = Deno.env.get('IPROG_SMS_API_TOKEN') ?? '';
    const iprogUrl = Deno.env.get('IPROG_SMS_URL') ?? 'https://sms.iprogtech.com/api/v1/sms_messages';
    const iprogProvider = Deno.env.get('IPROG_SMS_PROVIDER') ?? '';

    const results: Array<Record<string, unknown>> = [];

    for (const { notice, eventType, bookingId, channels } of pendingNotices) {
      const customer = customerByAccount.get(notice.recipient_id);
      const bookingCode = bookingId ? (bookingCodeById.get(bookingId) ?? null) : null;
      const tasks: Array<Promise<Record<string, unknown>>> = [];

      for (const { channel, isRetry } of channels) {
        if (channel === 'email') {
          tasks.push(
            deliverChannel(admin, 'email', notice, isRetry, async () => {
              const { data: authData, error: authError } = await admin.auth.admin.getUserById(notice.recipient_id);
              if (authError) throw authError;
              const to = verifiedEmail(authData.user);
              if (!to) throw new Error('Missing verified email address.');
              if (/\.(test|invalid|example|localhost)$/i.test(to)) {
                throw new Error('Skipped email delivery to reserved test domain.');
              }
              if (/@[^@\s]+\.(test|invalid|example|localhost)$/i.test(to)) {
                throw new Error('Skipped email delivery for reserved test domain.');
              }

              const payload = buildResendEmailPayload({
                from: gmailTransport ? `SukiWash <${gmailUser}>` : resendFrom,
                to,
                notificationType: notice.type,
                eventType,
                message: notice.message,
                bookingCode,
              });

              if (gmailTransport) {
                const info = await gmailTransport.sendMail({
                  from: payload.from,
                  to,
                  subject: payload.subject,
                  text: payload.text,
                  html: payload.html,
                });
                return String(info?.messageId ?? 'gmail-sent');
              }

              if (!resendApiKey) throw new Error('RESEND_API_KEY or GMAIL_USER/GMAIL_APP_PASSWORD is not configured.');
              const res = await fetchWithTimeout('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${resendApiKey}`,
                  'Content-Type': 'application/json',
                  'Idempotency-Key': notice.event_id,
                },
                body: JSON.stringify(payload),
              });
              const resJson = await res.json().catch(() => ({}));
              if (!res.ok) {
                throw new Error(`Resend HTTP ${res.status}: ${String(resJson?.message ?? 'rejected')}`);
              }
              return String(resJson?.id ?? 'resend-accepted');
            }),
          );
        } else {
          tasks.push(
            deliverChannel(admin, 'sms', notice, isRetry, async () => {
              const phone = normalizePhPhoneNumber(customer?.phone);
              if (!phone) throw new Error('Missing customer mobile number.');
              if (!iprogToken) throw new Error('IPROG_SMS_API_TOKEN is not configured.');

              const payload = buildIprogSmsPayload({
                apiToken: iprogToken,
                phoneNumber: phone,
                message: notice.message,
                smsProvider: iprogProvider || null,
              });
              const res = await fetchWithTimeout(iprogUrl, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${iprogToken}`,
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                },
                body: JSON.stringify(payload),
              });
              const resJson = await res.json().catch(() => ({}));
              if (!res.ok || resJson?.status === 500 || resJson?.error != null) {
                throw new Error(`iProg SMS HTTP ${res.status}: ${String(resJson?.message ?? resJson?.error ?? 'rejected')}`);
              }
              return String(resJson?.message_id ?? resJson?.id ?? 'iprog-queued');
            }),
          );
        }
      }

      results.push(...(await Promise.all(tasks)));
    }

    return jsonResponse({ processed: results.length, results });
  } catch (err) {
    // External delivery errors must never break callers
    return jsonResponse({ processed: 0, fallback: true, error: sanitizeError(err) }, 200);
  }
});
