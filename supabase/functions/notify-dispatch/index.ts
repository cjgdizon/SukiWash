import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  buildIprogSmsPayload,
  buildResendEmailPayload,
  normalizePhPhoneNumber,
  shouldSendSmsForEvent,
} from '../_shared/providers.ts';

const PROVIDER_TIMEOUT_MS = 4000;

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

    let authorized = false;
    if (cronSecret && incomingCronSecret === cronSecret) {
      authorized = true;
    } else if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length);
      if (token === serviceRoleKey) {
        authorized = true;
      } else {
        const userClient = createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: authHeader } },
        });
        const { data: userData } = await userClient.auth.getUser();
        if (userData?.user) authorized = true;
      }
    }

    if (!authorized) {
      return jsonResponse({ error: 'Unauthorized dispatch trigger' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const eventId = typeof body?.event_id === 'string' ? body.event_id : null;
    const sweep = Boolean(body?.sweep);

    if (!eventId && !sweep) {
      return jsonResponse({ error: 'Provide event_id or sweep: true' }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);

    let notificationsQuery = admin
      .from('notifications')
      .select(`
        notification_id,
        event_id,
        recipient_id,
        type,
        message,
        created_at,
        events!inner (
          event_id,
          event_type,
          booking_id,
          job_id
        )
      `)
      .order('created_at', { ascending: false })
      .limit(50);

    if (eventId) {
      notificationsQuery = notificationsQuery.eq('event_id', eventId);
    }

    const { data: notices, error: noticesErr } = await notificationsQuery;
    if (noticesErr) {
      return jsonResponse({ error: noticesErr.message }, 500);
    }

    const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const resendFrom = Deno.env.get('RESEND_FROM_EMAIL') ?? 'SukiWash <noreply@sukiwash.local>';
    const iprogToken = Deno.env.get('IPROG_SMS_API_TOKEN') ?? '';
    const iprogUrl = Deno.env.get('IPROG_SMS_URL') ?? 'https://sms.iprogtech.com/api/v1/sms_messages';
    const iprogProvider = Deno.env.get('IPROG_SMS_PROVIDER') ?? '';

    const results: Array<Record<string, unknown>> = [];

    for (const notice of notices ?? []) {
      const ev = Array.isArray(notice.events) ? notice.events[0] : notice.events;
      const eventType = String(ev?.event_type ?? '');

      const { data: customer } = await admin
        .from('customers')
        .select('customer_id, full_name, email, phone')
        .eq('account_id', notice.recipient_id)
        .maybeSingle();

      const { data: existingDeliveries } = await admin
        .from('notification_deliveries')
        .select('channel, delivery_status')
        .eq('event_id', notice.event_id);

      const sentChannels = new Set(
        (existingDeliveries ?? [])
          .filter((d) => d.delivery_status === 'sent')
          .map((d) => d.channel),
      );

      let bookingCode: string | null = null;
      if (ev?.booking_id) {
        const { data: b } = await admin
          .from('bookings')
          .select('booking_code')
          .eq('booking_id', ev.booking_id)
          .maybeSingle();
        bookingCode = b?.booking_code ?? null;
      }

      // 1. Transactional Email (Resend) for ALL notification events
      if (!sentChannels.has('email')) {
        let emailStatus: 'sent' | 'failed' = 'failed';
        let providerMsgId: string | null = null;
        let errorMsg: string | null = null;

        if (!customer?.email) {
          errorMsg = 'Missing customer email address.';
        } else if (!resendApiKey) {
          errorMsg = 'RESEND_API_KEY is not configured.';
        } else {
          try {
            const payload = buildResendEmailPayload({
              from: resendFrom,
              to: customer.email,
              notificationType: notice.type,
              eventType,
              message: notice.message,
              bookingCode,
            });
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
            if (res.ok) {
              emailStatus = 'sent';
              providerMsgId = String(resJson?.id ?? 'resend-accepted');
            } else {
              errorMsg = `Resend HTTP ${res.status}: ${String(resJson?.message ?? 'rejected')}`;
            }
          } catch (err) {
            errorMsg = sanitizeError(err);
          }
        }

        await admin.from('notification_deliveries').upsert(
          {
            notification_id: notice.notification_id,
            event_id: notice.event_id,
            channel: 'email',
            delivery_status: emailStatus,
            provider_message_id: providerMsgId,
            error_message: errorMsg ? errorMsg.slice(0, 240) : null,
            attempted_at: new Date().toISOString(),
          },
          { onConflict: 'event_id,channel' },
        );

        results.push({ event_id: notice.event_id, channel: 'email', delivery_status: emailStatus, error_message: errorMsg });
      }

      // 2. Selective SMS (iProg SMS Philippines) ONLY for rescheduled, cancelled, ready_for_pickup
      if (shouldSendSmsForEvent(eventType) && !sentChannels.has('sms')) {
        let smsStatus: 'sent' | 'failed' = 'failed';
        let providerMsgId: string | null = null;
        let errorMsg: string | null = null;
        const phone = normalizePhPhoneNumber(customer?.phone);

        if (!phone) {
          errorMsg = 'Missing customer mobile number.';
        } else if (!iprogToken) {
          errorMsg = 'IPROG_SMS_API_TOKEN is not configured.';
        } else {
          try {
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
            if (res.ok && resJson?.status !== 500 && resJson?.error == null) {
              smsStatus = 'sent';
              providerMsgId = String(resJson?.message_id ?? resJson?.id ?? 'iprog-queued');
            } else {
              errorMsg = `iProg SMS HTTP ${res.status}: ${String(resJson?.message ?? resJson?.error ?? 'rejected')}`;
            }
          } catch (err) {
            errorMsg = sanitizeError(err);
          }
        }

        await admin.from('notification_deliveries').upsert(
          {
            notification_id: notice.notification_id,
            event_id: notice.event_id,
            channel: 'sms',
            delivery_status: smsStatus,
            provider_message_id: providerMsgId,
            error_message: errorMsg ? errorMsg.slice(0, 240) : null,
            attempted_at: new Date().toISOString(),
          },
          { onConflict: 'event_id,channel' },
        );

        results.push({ event_id: notice.event_id, channel: 'sms', delivery_status: smsStatus, error_message: errorMsg });
      }
    }

    return jsonResponse({ processed: results.length, results });
  } catch (err) {
    // External delivery errors must never break callers
    return jsonResponse({ processed: 0, fallback: true, error: sanitizeError(err) }, 200);
  }
});
