import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  allocateTestDate,
  CREDS,
  getCatalogContext,
  manilaIso,
  releaseAllActiveAssignmentsAndTestAllocations,
  signInAs,
} from './_helpers.js';

describe('TC-010, TC-011, TC-012: QR Check-In, Walk-In Gap Guard, and Assignments', () => {
  const createdAttendantIds = [];

  afterAll(async () => {
    await releaseAllActiveAssignmentsAndTestAllocations(createdAttendantIds);
  });

  it('TC-010: blocks walk-in when duration + turnaround exceeds remaining gap before next booking, and admits feasible walk-in', async () => {
    const { client: custA } = await signInAs(...CREDS.customerA);
    const { client: cashier } = await signInAs(...CREDS.cashier);
    const { vtByName, svcByName, bays } = await getCatalogContext();

    const sedanId = vtByName.get('Sedan').vehicle_type_id;
    const basicWashId = svcByName.get('Basic Exterior Wash').service_id; // 25m + 15m turnaround = 40m
    const premiumWaxId = svcByName.get('Premium Wax & Polish').service_id; // 65m + 15m turnaround = 80m
    const { data: vios } = await custA.from('vehicles').select('vehicle_id, customer_id').eq('plate_number', 'NBC 4821').single();

    const testDate = allocateTestDate();
    // Create a booking at 10:35 on Bay 1 (first bay ordered by name)
    const { data: bookingRes, error: bookErr } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [basicWashId],
      p_starts_at: manilaIso(testDate, '10:35'),
      p_request_key: randomUUID(),
    });
    expect(bookErr).toBeNull();
    const bay1Id = bookingRes.bay_id;

    // Register a walk-in customer without an online account
    const walkinCustRes = await cashier.rpc('register_walkin_customer', {
      p_full_name: 'Dela Cruz, Juan',
      p_surname: 'Dela Cruz',
      p_first_name: 'Juan',
      p_phone: '09170000001',
    });
    expect(walkinCustRes.error).toBeNull();
    const walkinCustId = walkinCustRes.data.customer.customer_id;

    const walkinVehRes = await cashier.rpc('save_customer_vehicle', {
      p_plate_number: `WLK${Math.floor(100 + Math.random() * 899)}`,
      p_model: 'Mitsubishi Mirage',
      p_vehicle_type_id: sedanId,
      p_customer_id: walkinCustId,
    });
    expect(walkinVehRes.error).toBeNull();
    const walkinVehId = walkinVehRes.data.vehicle.vehicle_id;

    // At 10:00, Bay 1 has a 35-minute gap before the 10:35 booking.
    // Requesting 65m Premium Wax (+15m turnaround = 80m) on Bay 1 MUST fail with remaining gap 35m!
    const { data: gaps } = await cashier.rpc('get_walkin_bay_gaps', {
      p_vehicle_type_id: sedanId,
      p_service_ids: [premiumWaxId],
      p_starts_at: manilaIso(testDate, '10:00'),
    });
    const bay1Gap = gaps.find((g) => g.bay_id === bay1Id);
    expect(bay1Gap.available_gap_minutes).toBe(35);
    expect(bay1Gap.is_feasible).toBe(false);

    const { error: rejectWalkinErr } = await cashier.rpc('create_walkin_job', {
      p_customer_id: walkinCustId,
      p_vehicle_id: walkinVehId,
      p_service_ids: [premiumWaxId],
      p_request_key: randomUUID(),
      p_bay_id: bay1Id,
      p_starts_at: manilaIso(testDate, '10:00'),
    });
    expect(rejectWalkinErr).not.toBeNull();
    expect(rejectWalkinErr.message).toContain('WALKIN_GAP_INSUFFICIENT');
    expect(rejectWalkinErr.message).toContain('35 minutes');

    // Admitting on an open bay (Bay 2) succeeds
    const bay2 = bays.find((b) => b.bay_id !== bay1Id);
    const { data: walkinOk, error: walkinOkErr } = await cashier.rpc('create_walkin_job', {
      p_customer_id: walkinCustId,
      p_vehicle_id: walkinVehId,
      p_service_ids: [basicWashId],
      p_request_key: randomUUID(),
      p_bay_id: bay2.bay_id,
      p_starts_at: manilaIso(testDate, '10:00'),
    });
    expect(walkinOkErr).toBeNull();
    expect(walkinOk.job.booking_id).toBeNull();
    expect(walkinOk.job.status).toBe('waiting');
  });

  it('TC-011 & TC-012: QR check-in creates 1 job, repeated scan returns existing job, cancelled QR fails, and attendant capacity + reassignment rules hold', async () => {
    const { client: custA } = await signInAs(...CREDS.customerA);
    const { client: cashier } = await signInAs(...CREDS.cashier);
    const { client: att1, user: att1User } = await signInAs(...CREDS.attendant1);
    const { client: att2, user: att2User } = await signInAs(...CREDS.attendant2);
    createdAttendantIds.push(att1User.id, att2User.id);
    await releaseAllActiveAssignmentsAndTestAllocations(createdAttendantIds);

    const { svcByName } = await getCatalogContext();
    const basicWashId = svcByName.get('Basic Exterior Wash').service_id;
    const { data: vios } = await custA.from('vehicles').select('vehicle_id').eq('plate_number', 'NBC 4821').single();

    const testDate = allocateTestDate();
    const { data: b1 } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [basicWashId],
      p_starts_at: manilaIso(testDate, '09:00'),
      p_request_key: randomUUID(),
    });
    const { data: b2 } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [basicWashId],
      p_starts_at: manilaIso(testDate, '11:00'),
      p_request_key: randomUUID(),
    });
    const { data: bCancelled } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [basicWashId],
      p_starts_at: manilaIso(testDate, '13:00'),
      p_request_key: randomUUID(),
    });
    await custA.rpc('cancel_booking', {
      p_booking_id: bCancelled.booking.booking_id,
      p_expected_version: bCancelled.booking.version,
      p_reason: 'TC-012B cancelled QR check',
    });

    // TC-011: lookup + QR check-in
    const lookupRes = await cashier.rpc('lookup_booking_for_checkin', { p_qr_token: b1.booking.qr_token });
    expect(lookupRes.error).toBeNull();
    expect(lookupRes.data.booking.booking_code).toBe(b1.booking.booking_code);

    const ci1Key = randomUUID();
    const ci1 = await cashier.rpc('checkin_booking', {
      p_request_key: ci1Key,
      p_qr_token: b1.booking.qr_token,
    });
    expect(ci1.error).toBeNull();
    expect(ci1.data.duplicate).toBe(false);
    expect(ci1.data.job.status).toBe('waiting');

    // Reusing ci1's request_key for a different booking (b2) is rejected with IDEMPOTENCY_MISMATCH
    const ciMismatch = await cashier.rpc('checkin_booking', {
      p_request_key: ci1Key,
      p_booking_code: b2.booking.booking_code,
    });
    expect(ciMismatch.error).not.toBeNull();
    expect(ciMismatch.error.message).toContain('IDEMPOTENCY_MISMATCH');

    // TC-012A: Repeated QR scan (new request_key) returns existing job without creating duplicate
    const ciRepeat = await cashier.rpc('checkin_booking', {
      p_request_key: randomUUID(),
      p_qr_token: b1.booking.qr_token,
    });
    expect(ciRepeat.error).toBeNull();
    expect(ciRepeat.data.duplicate).toBe(true);
    expect(ciRepeat.data.job.job_id).toBe(ci1.data.job.job_id);

    // TC-012B: Cancelled QR scan is rejected
    const ciCancelled = await cashier.rpc('checkin_booking', {
      p_request_key: randomUUID(),
      p_qr_token: bCancelled.booking.qr_token,
    });
    expect(ciCancelled.error).not.toBeNull();
    expect(ciCancelled.error.message).toContain('BOOKING_NOT_ELIGIBLE');

    // Manual booking_code check-in for b2
    const ci2 = await cashier.rpc('checkin_booking', {
      p_request_key: randomUUID(),
      p_booking_code: b2.booking.booking_code,
    });
    expect(ci2.error).toBeNull();

    // Assign att1 to job 1; assigning att1 to job 2 simultaneously MUST fail (1 active job per attendant)
    const asg1 = await cashier.rpc('assign_job', {
      p_job_id: ci1.data.job.job_id,
      p_attendant_id: att1User.id,
    });
    expect(asg1.error).toBeNull();

    const asgBusy = await cashier.rpc('assign_job', {
      p_job_id: ci2.data.job.job_id,
      p_attendant_id: att1User.id,
    });
    expect(asgBusy.error).not.toBeNull();
    expect(asgBusy.error.message).toContain('ATTENDANT_BUSY');

    // Reassignment requires a reason, preserves old row, and links att2
    const asgNoReason = await cashier.rpc('assign_job', {
      p_job_id: ci1.data.job.job_id,
      p_attendant_id: att2User.id,
    });
    expect(asgNoReason.error).not.toBeNull();

    const asgReassign = await cashier.rpc('assign_job', {
      p_job_id: ci1.data.job.job_id,
      p_attendant_id: att2User.id,
      p_reason: 'Shift handoff',
    });
    expect(asgReassign.error).toBeNull();
    expect(asgReassign.data.reassigned).toBe(true);

    // Released attendant (att1) loses RLS read access to the reassigned job; active attendant (att2) sees it
    const { data: att1Jobs } = await att1.from('jobs').select('job_id').eq('job_id', ci1.data.job.job_id);
    expect(att1Jobs).toEqual([]);
    const { data: att2Jobs } = await att2.from('jobs').select('job_id').eq('job_id', ci1.data.job.job_id);
    expect(att2Jobs).toHaveLength(1);
  });
});
