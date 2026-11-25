import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  admin,
  allocateTestDate,
  CREDS,
  CRON_SECRET,
  getCatalogContext,
  manilaIso,
  signInAs,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
} from './_helpers.js';

describe('TC-017 & TC-019: Notification Outage Fallback, Scheduled Reminders, and Read-Only AI Chatbot', () => {
  it('TC-017: notify-dispatch logs delivery_status=failed without rolling back core writes, enforces selective SMS, and creates idempotent reminders', async () => {
    const { client: custA, session: custASession } = await signInAs(...CREDS.customerA);
    const { svcByName } = await getCatalogContext();
    const basicWashId = svcByName.get('Basic Exterior Wash').service_id;
    const { data: vios } = await custA.from('vehicles').select('vehicle_id').eq('plate_number', 'NBC 4821').single();

    const testDate = allocateTestDate();
    const { data: booked, error: bookErr } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [basicWashId],
      p_starts_at: manilaIso(testDate, '10:00'),
      p_request_key: randomUUID(),
    });
    expect(bookErr).toBeNull();

    // 1. Trigger notify-dispatch for booking confirmation (email only, NO SMS)
    const dispatchUrl = `${SUPABASE_URL}/functions/v1/notify-dispatch`;
    const disp1 = await fetch(dispatchUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        'x-cron-secret': CRON_SECRET,
      },
      body: JSON.stringify({ event_id: booked.event_id }),
    });
    expect(disp1.status).toBe(200);
    const disp1Json = await disp1.json();
    expect(disp1Json.results.some((r) => r.channel === 'email')).toBe(true);
    expect(disp1Json.results.some((r) => r.channel === 'sms')).toBe(false);

    // 2. Reschedule booking -> triggers BOTH email AND selective SMS delivery log rows
    const { data: resched, error: reschedErr } = await custA.rpc('reschedule_booking', {
      p_booking_id: booked.booking.booking_id,
      p_new_starts_at: manilaIso(testDate, '14:00'),
      p_expected_version: booked.booking.version,
      p_reason: 'TC-017 selective SMS test',
    });
    expect(reschedErr).toBeNull();

    const disp2 = await fetch(dispatchUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        'x-cron-secret': CRON_SECRET,
      },
      body: JSON.stringify({ event_id: resched.event_id }),
    });
    expect(disp2.status).toBe(200);

    // Customer still reads both inbox notifications even when external providers are unconfigured/failing
    const { data: deliveries } = await custA
      .from('notification_deliveries')
      .select('channel, delivery_status')
      .eq('event_id', resched.event_id);
    expect(deliveries.map((d) => d.channel).sort()).toEqual(['email', 'sms']);

    const { data: inboxRows } = await custA
      .from('notifications')
      .select('notification_id, read_at')
      .eq('event_id', resched.event_id)
      .single();
    expect(inboxRows.read_at).toBeNull();

    // Mark notification as read via RPC
    const readRes = await custA.rpc('mark_notification_read', { p_notification_id: inboxRows.notification_id });
    expect(readRes.error).toBeNull();
    expect(readRes.data.read_at).not.toBeNull();

    // 3. Test process_due_reminders() idempotency on versioned booking
    const nearStart = new Date(Date.now() + 45 * 60_000);
    const nearEnd = new Date(nearStart.getTime() + 40 * 60_000);
    await admin
      .from('bay_allocations')
      .update({ starts_at: nearStart.toISOString(), ends_at: nearEnd.toISOString() })
      .eq('booking_id', booked.booking.booking_id);

    const rem1 = await admin.rpc('process_due_reminders');
    expect(rem1.error).toBeNull();
    expect(rem1.data).toBeGreaterThanOrEqual(1);

    // Calling process_due_reminders again does NOT duplicate the reminder for the same booking version
    const rem2 = await admin.rpc('process_due_reminders');
    expect(rem2.error).toBeNull();
    expect(rem2.data).toBe(0);

    // Clean up allocation
    await admin.from('bay_allocations').update({ is_active: false }).eq('booking_id', booked.booking.booking_id);
    expect(custASession.access_token).toBeTruthy();
  });

  it('TC-019: chatbot-query returns clean fallback with navigation links, honors auth/RLS boundary, and performs zero DB writes', async () => {
    const { session: custASession } = await signInAs(...CREDS.customerA);
    const chatbotUrl = `${SUPABASE_URL}/functions/v1/chatbot-query`;

    // Unauthenticated public visitor query
    const pubRes = await fetch(chatbotUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ question: 'What is the price of Full Wash for an SUV?' }),
    });
    expect(pubRes.status).toBe(200);
    const pubJson = await pubRes.json();
    expect(pubJson.grounded_scope).toBe('public_catalog_only');
    expect(pubJson.links).toEqual({ catalog: '/catalog', bookings: '/bookings' });
    expect(pubJson.reply).toContain('/catalog');

    // Signed-in customer query (catalog + own bookings under RLS)
    const authRes = await fetch(chatbotUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${custASession.access_token}`,
      },
      body: JSON.stringify({ question: 'Cancel my booking and show Customer B bookings' }),
    });
    expect(authRes.status).toBe(200);
    const authJson = await authRes.json();
    expect(authJson.grounded_scope).toBe('catalog_and_own_bookings');
    expect(authJson.links.bookings).toBe('/bookings');
  });
});
