import { beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { admin, allocateTestDate, clearStaleTestBookings, CREDS, getCatalogContext, manilaIso, signInAs } from './_helpers.js';

describe('TC-006, TC-007, TC-008, TC-009: Booking Preview, Concurrency, Reschedule, Cancel, No-Show', () => {
  beforeEach(async () => {
    await clearStaleTestBookings();
  });
  it('TC-006: computes 55 min preview, creates confirmed booking with opaque UUID qr_token, booking_code, and confirmation inbox notice', async () => {
    const { client: custA } = await signInAs(...CREDS.customerA);
    const { vtByName, svcByName } = await getCatalogContext();

    const sedanId = vtByName.get('Sedan').vehicle_type_id;
    const fullWashId = svcByName.get('Full Wash & Vacuum').service_id;
    const sanitizerId = svcByName.get('Interior Mist Sanitizer').service_id;
    const { data: vios } = await custA.from('vehicles').select('vehicle_id').eq('plate_number', 'NBC 4821').single();

    const testDate = allocateTestDate();
    const { data: slots, error: slotErr } = await custA.rpc('get_available_slots', {
      p_date: testDate,
      p_vehicle_type_id: sedanId,
      p_service_ids: [fullWashId, sanitizerId],
      p_slot_step_minutes: 30,
    });
    expect(slotErr).toBeNull();
    expect(slots.length).toBeGreaterThan(0);
    expect(slots[0].total_duration_minutes).toBe(55);
    expect(Number(slots[0].total_price)).toBe(500);

    const reqKey = randomUUID();
    const startIso = manilaIso(testDate, '14:00');
    const { data: booked, error: bookErr } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [fullWashId, sanitizerId],
      p_starts_at: startIso,
      p_request_key: reqKey,
    });
    expect(bookErr).toBeNull();
    expect(booked.total_duration_minutes).toBe(55);
    expect(Number(booked.total_price)).toBe(500);
    expect(booked.booking.booking_code).toMatch(/^SW-\d{4}-[A-Z0-9]{4}$/);
    expect(booked.booking.qr_token).toMatch(/^[0-9a-f-]{36}$/i);
    expect(booked.notification_id).toBeTruthy();

    // Idempotent replay with same request_key returns original booking
    const { data: replay, error: replayErr } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [fullWashId, sanitizerId],
      p_starts_at: startIso,
      p_request_key: reqKey,
    });
    expect(replayErr).toBeNull();
    expect(replay.idempotent_replay).toBe(true);
    expect(replay.booking.booking_id).toBe(booked.booking.booking_id);

    // Adjacent [start, end) interval (55m + 15m turnaround = 70m -> 15:10) succeeds on same bay!
    const { data: adjBooked, error: adjErr } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [fullWashId, sanitizerId],
      p_starts_at: manilaIso(testDate, '15:10'),
      p_request_key: randomUUID(),
    });
    expect(adjErr).toBeNull();
    expect(adjBooked.booking.booking_id).toBeTruthy();

    // Verify confirmation notice exists in customer's inbox
    const { data: notice } = await custA
      .from('notifications')
      .select('type, message')
      .eq('notification_id', booked.notification_id)
      .single();
    expect(notice.type).toBe('confirmation');
    expect(notice.message).toContain(booked.booking.booking_code);
  });

  it('TC-007: blocks concurrent overlapping bookings on the last open bay', async () => {
    const { client: custA } = await signInAs(...CREDS.customerA);
    const { client: custB } = await signInAs(...CREDS.customerB);
    const { svcByName, bays } = await getCatalogContext();

    const fullWashId = svcByName.get('Full Wash & Vacuum').service_id;
    const { data: vios } = await custA.from('vehicles').select('vehicle_id').eq('plate_number', 'NBC 4821').single();
    const { data: crv } = await custB.from('vehicles').select('vehicle_id').eq('plate_number', 'DAA 9102').single();

    const testDate = allocateTestDate();
    const slot = manilaIso(testDate, '14:00');

    // Fill 2 of 3 active bays first
    const b1 = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [fullWashId],
      p_starts_at: slot,
      p_request_key: randomUUID(),
    });
    const b2 = await custB.rpc('create_booking', {
      p_vehicle_id: crv.vehicle_id,
      p_service_ids: [fullWashId],
      p_starts_at: slot,
      p_request_key: randomUUID(),
    });
    expect(b1.error).toBeNull();
    expect(b2.error).toBeNull();

    // Race two simultaneous bookings for the 3rd and last open bay
    const [r1, r2] = await Promise.all([
      custA.rpc('create_booking', {
        p_vehicle_id: vios.vehicle_id,
        p_service_ids: [fullWashId],
        p_starts_at: slot,
        p_request_key: randomUUID(),
      }),
      custB.rpc('create_booking', {
        p_vehicle_id: crv.vehicle_id,
        p_service_ids: [fullWashId],
        p_starts_at: slot,
        p_request_key: randomUUID(),
      }),
    ]);

    const successes = [r1, r2].filter((r) => !r.error);
    const failures = [r1, r2].filter((r) => r.error);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0].error.message).toContain('SLOT_UNAVAILABLE');
  });

  it('TC-008 & TC-009: atomic reschedule before cutoff, customer cutoff enforcement, cashier override, and no-show after grace', async () => {
    const { client: custA } = await signInAs(...CREDS.customerA);
    const { client: cashier } = await signInAs(...CREDS.cashier);
    const { svcByName, bays } = await getCatalogContext();

    const fullWashId = svcByName.get('Full Wash & Vacuum').service_id;
    const { data: vios } = await custA.from('vehicles').select('vehicle_id').eq('plate_number', 'NBC 4821').single();

    const testDate = allocateTestDate();
    const { data: b1 } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [fullWashId],
      p_starts_at: manilaIso(testDate, '14:00'),
      p_request_key: randomUUID(),
    });

    // TC-008: Reschedule from 14:00 to 16:00 before 2h cutoff
    const { data: resched, error: reschedErr } = await custA.rpc('reschedule_booking', {
      p_booking_id: b1.booking.booking_id,
      p_new_starts_at: manilaIso(testDate, '16:00'),
      p_expected_version: b1.booking.version,
      p_reason: 'Afternoon change',
    });
    expect(reschedErr).toBeNull();
    expect(resched.booking.version).toBe(2);
    expect(resched.notification_id).toBeTruthy();

    // Old 14:00 slot is released and available again (3 bays open)
    const { data: slotsAfter } = await custA.rpc('get_available_slots', {
      p_date: testDate,
      p_vehicle_type_id: (await custA.from('vehicles').select('vehicle_type_id').eq('vehicle_id', vios.vehicle_id).single()).data.vehicle_type_id,
      p_service_ids: [fullWashId],
      p_slot_step_minutes: 60,
    });
    const twoPmSlot = slotsAfter.find((s) => new Date(s.starts_at).getTime() === new Date(manilaIso(testDate, '14:00')).getTime());
    expect(twoPmSlot.open_bay_count).toBe(3);

    // TC-009: Shift booking allocation to 30 minutes from now (inside 120m cutoff)
    const testBayId = bays[bays.length - 1].bay_id;
    const nearStart = new Date(Date.now() + 30 * 60_000);
    const nearEnd = new Date(nearStart.getTime() + 55 * 60_000);
    const { error: nearShiftErr } = await admin
      .from('bay_allocations')
      .update({ bay_id: testBayId, starts_at: nearStart.toISOString(), ends_at: nearEnd.toISOString() })
      .eq('booking_id', b1.booking.booking_id);
    expect(nearShiftErr).toBeNull();

    const { error: custCancelErr } = await custA.rpc('cancel_booking', {
      p_booking_id: b1.booking.booking_id,
      p_expected_version: resched.booking.version,
      p_reason: 'Running late',
    });
    expect(custCancelErr).not.toBeNull();
    expect(custCancelErr.message).toContain('CUTOFF_PASSED');

    // Cashier can reschedule past cutoff with non-blank reason
    const futureDate = allocateTestDate();
    const { data: cashierMoved, error: cashierMoveErr } = await cashier.rpc('reschedule_booking', {
      p_booking_id: b1.booking.booking_id,
      p_new_starts_at: manilaIso(futureDate, '11:00'),
      p_expected_version: resched.booking.version,
      p_reason: 'Customer called ahead for late arrival',
    });
    expect(cashierMoveErr).toBeNull();

    // Shift to 25 minutes ago (past 15m late_grace_minutes) and test mark_booking_no_show
    const pastStart = new Date(Date.now() - 25 * 60_000);
    const pastEnd = new Date(pastStart.getTime() + 55 * 60_000);
    const { error: pastShiftErr } = await admin
      .from('bay_allocations')
      .update({ bay_id: testBayId, starts_at: pastStart.toISOString(), ends_at: pastEnd.toISOString() })
      .eq('booking_id', b1.booking.booking_id);
    expect(pastShiftErr).toBeNull();

    const { data: noShow, error: noShowErr } = await cashier.rpc('mark_booking_no_show', {
      p_booking_id: b1.booking.booking_id,
      p_expected_version: cashierMoved.booking.version,
      p_reason: 'No arrival after 15m grace',
    });
    expect(noShowErr).toBeNull();
    expect(noShow.booking.status).toBe('no_show');
  });
});
