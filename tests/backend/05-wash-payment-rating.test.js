import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  admin,
  allocateTestDate,
  CREDS,
  getCatalogContext,
  manilaIso,
  releaseAllActiveAssignmentsAndTestAllocations,
  signInAs,
} from './_helpers.js';

describe('TC-014, TC-015, TC-020: Wash Lifecycle, Estimated Pickup, Cashier-Only Payment/Handover, and Staff Ratings', () => {
  const attendantIds = [];

  afterAll(async () => {
    await releaseAllActiveAssignmentsAndTestAllocations(attendantIds);
  });

  it('executes full end-to-end wash -> payment -> handover -> owner-only rating lifecycle and enforces all boundaries', async () => {
    const { client: custA } = await signInAs(...CREDS.customerA);
    const { client: custB } = await signInAs(...CREDS.customerB);
    const { client: cashier } = await signInAs(...CREDS.cashier);
    const { client: owner } = await signInAs(...CREDS.owner);
    const { client: att1, user: att1User } = await signInAs(...CREDS.attendant1);
    const { client: att2, user: att2User } = await signInAs(...CREDS.attendant2);
    attendantIds.push(att1User.id, att2User.id);
    await releaseAllActiveAssignmentsAndTestAllocations(attendantIds);

    const { svcByName, methodByName } = await getCatalogContext();
    const fullWashId = svcByName.get('Full Wash & Vacuum').service_id; // 40m, 350
    const sanitizerId = svcByName.get('Interior Mist Sanitizer').service_id; // 15m, 150 -> total 55m, 500
    const cashMethodId = methodByName.get('Cash').method_id;

    const { data: vios } = await custA.from('vehicles').select('vehicle_id').eq('plate_number', 'NBC 4821').single();
    const testDate = allocateTestDate();

    const { data: booked } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [fullWashId, sanitizerId],
      p_starts_at: manilaIso(testDate, '10:00'),
      p_request_key: randomUUID(),
    });

    const { data: checkedIn } = await cashier.rpc('checkin_booking', {
      p_request_key: randomUUID(),
      p_qr_token: booked.booking.qr_token,
    });
    const jobId = checkedIn.job.job_id;

    const { error: assignErr } = await cashier.rpc('assign_job', {
      p_job_id: jobId,
      p_attendant_id: att1User.id,
    });
    expect(assignErr).toBeNull();

    // Unassigned attendant (att2) cannot advance job
    const unauthAdv = await att2.rpc('advance_job_status', { p_job_id: jobId, p_target_status: 'in_progress' });
    expect(unauthAdv.error).not.toBeNull();

    // Skipped transition (waiting -> ready_for_pickup) rejected
    const skipAdv = await att1.rpc('advance_job_status', { p_job_id: jobId, p_target_status: 'ready_for_pickup' });
    expect(skipAdv.error).not.toBeNull();

    // TC-014: Attendant starts wash -> computes Estimated Pickup = occurred_at + 55 min
    const startRes = await att1.rpc('advance_job_status', { p_job_id: jobId, p_target_status: 'in_progress' });
    expect(startRes.error).toBeNull();
    expect(startRes.data.total_duration_minutes).toBe(55);
    const diffMinutes = Math.round(
      (new Date(startRes.data.estimated_pickup_at).getTime() - new Date(startRes.data.occurred_at).getTime()) / 60_000,
    );
    expect(diffMinutes).toBe(55);

    // Customer tracker shows live In Progress & Estimated Pickup
    const { data: trackerRows } = await custA.rpc('get_my_job_tracker', { p_job_id: jobId });
    expect(trackerRows[0].status).toBe('in_progress');
    expect(trackerRows[0].estimated_pickup_at).toBe(startRes.data.estimated_pickup_at);
    expect(trackerRows[0].has_rated).toBe(false);

    // Rating while In Progress is rejected (TC-020)
    const earlyRating = await custA.rpc('submit_staff_rating', {
      p_job_id: jobId,
      p_rating: 5,
      p_comment: 'Too early',
    });
    expect(earlyRating.error).not.toBeNull();
    expect(earlyRating.error.message).toContain('JOB_NOT_COMPLETED');

    // Attendant marks Ready for Pickup -> logs inbox notification
    const readyRes = await att1.rpc('advance_job_status', { p_job_id: jobId, p_target_status: 'ready_for_pickup' });
    expect(readyRes.error).toBeNull();
    expect(readyRes.data.notification_id).toBeTruthy();

    // TC-015A: Unpaid completion blocked
    const unpaidComplete = await cashier.rpc('complete_job', { p_job_id: jobId, p_handover_confirmed: true });
    expect(unpaidComplete.error).not.toBeNull();
    expect(unpaidComplete.error.message).toContain('UNPAID_COMPLETION_BLOCKED');

    // TC-015D: Owner CANNOT record payment or complete handover (Cashier-only!)
    const ownerPay = await owner.rpc('record_payment', {
      p_job_id: jobId,
      p_method_id: cashMethodId,
      p_amount: 500,
      p_request_key: randomUUID(),
    });
    expect(ownerPay.error).not.toBeNull();
    expect(ownerPay.error.message).toContain('FORBIDDEN');

    // Mismatched amount rejected
    const badAmt = await cashier.rpc('record_payment', {
      p_job_id: jobId,
      p_method_id: cashMethodId,
      p_amount: 100,
      p_request_key: randomUUID(),
    });
    expect(badAmt.error).not.toBeNull();
    expect(badAmt.error.message).toContain('PAYMENT_AMOUNT_MISMATCH');

    // TC-015B: Cashier records PHP 500 Cash payment -> receipt issued, job stays ready_for_pickup
    const payKey = randomUUID();
    const payRes = await cashier.rpc('record_payment', {
      p_job_id: jobId,
      p_method_id: cashMethodId,
      p_amount: 500,
      p_request_key: payKey,
    });
    expect(payRes.error).toBeNull();
    expect(payRes.data.duplicate).toBe(false);
    expect(payRes.data.receipt.receipt_number).toMatch(/^RCP-\d{4}-\d{6}$/);
    expect(payRes.data.notification_id).toBeTruthy();

    // Duplicate payment returns existing receipt
    const dupPay = await cashier.rpc('record_payment', {
      p_job_id: jobId,
      p_method_id: cashMethodId,
      p_amount: 500,
      p_request_key: randomUUID(),
    });
    expect(dupPay.error).toBeNull();
    expect(dupPay.data.duplicate).toBe(true);
    expect(dupPay.data.receipt.receipt_id).toBe(payRes.data.receipt.receipt_id);

    // Job lines are immutable once paid
    const { error: lineMutErr } = await admin
      .from('job_lines')
      .update({ price: 999 })
      .eq('job_id', jobId);
    expect(lineMutErr).not.toBeNull();

    // TC-015C: Handover required + Cashier completes visit and releases assignment & bay
    const noHandover = await cashier.rpc('complete_job', { p_job_id: jobId, p_handover_confirmed: false });
    expect(noHandover.error).not.toBeNull();

    const compRes = await cashier.rpc('complete_job', { p_job_id: jobId, p_handover_confirmed: true });
    expect(compRes.error).toBeNull();
    expect(compRes.data.job.status).toBe('completed');

    // TC-020: Customer B cannot rate Customer A's visit
    const otherCustRating = await custB.rpc('submit_staff_rating', {
      p_job_id: jobId,
      p_rating: 1,
      p_comment: 'Not my car',
    });
    expect(otherCustRating.error).not.toBeNull();

    // Customer A submits 5-star rating
    const rateRes = await custA.rpc('submit_staff_rating', {
      p_job_id: jobId,
      p_rating: 5,
      p_comment: 'Thorough vacuuming and spotless glass.',
    });
    expect(rateRes.error).toBeNull();
    expect(rateRes.data.has_rated).toBe(true);

    // Duplicate rating rejected with exact message
    const dupRate = await custA.rpc('submit_staff_rating', {
      p_job_id: jobId,
      p_rating: 4,
      p_comment: 'Second try',
    });
    expect(dupRate.error).not.toBeNull();
    expect(dupRate.error.message).toContain('You have already rated this visit.');

    // Tracker shows has_rated = true, and non-owners still get 0 rows from staff_ratings
    const { data: trackerAfter } = await custA.rpc('get_my_job_tracker', { p_job_id: jobId });
    expect(trackerAfter[0].has_rated).toBe(true);

    for (const nonOwner of [custA, cashier, att1]) {
      const { data: sr } = await nonOwner.from('staff_ratings').select('*').eq('job_id', jobId);
      expect(sr).toEqual([]);
    }

    const { data: ownerRating } = await owner.from('staff_ratings').select('*').eq('job_id', jobId).single();
    expect(ownerRating.rating).toBe(5);
    expect(ownerRating.attendant_id).toBe(att1User.id);
  });
});
