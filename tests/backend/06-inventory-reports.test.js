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

describe('TC-016 & TC-018: Inventory Ledger, Negative Balance Protection, and Reconciled Reports', () => {
  const attendantIds = [];

  afterAll(async () => {
    await releaseAllActiveAssignmentsAndTestAllocations(attendantIds);
  });

  it('TC-016: blocks negative balance, triggers low-stock warning at threshold, and restricts receipts/adjustments to owner', async () => {
    const { client: owner } = await signInAs(...CREDS.owner);
    const { client: cashier } = await signInAs(...CREDS.cashier);
    const { client: att1, user: att1User } = await signInAs(...CREDS.attendant1);
    const { client: custA } = await signInAs(...CREDS.customerA);
    attendantIds.push(att1User.id);
    await releaseAllActiveAssignmentsAndTestAllocations(attendantIds);

    const { svcByName, stockByName } = await getCatalogContext();
    const shampoo = stockByName.get('Carnauba Wash Shampoo');

    // Create and assign a job to att1 so att1 can log legitimate wash usage
    const basicWashId = svcByName.get('Basic Exterior Wash').service_id;
    const { data: vios } = await custA.from('vehicles').select('vehicle_id').eq('plate_number', 'NBC 4821').single();
    const testDate = allocateTestDate();
    const { data: b } = await custA.rpc('create_booking', {
      p_vehicle_id: vios.vehicle_id,
      p_service_ids: [basicWashId],
      p_starts_at: manilaIso(testDate, '10:00'),
      p_request_key: randomUUID(),
    });
    const { data: ci } = await cashier.rpc('checkin_booking', {
      p_request_key: randomUUID(),
      p_qr_token: b.booking.qr_token,
    });
    const jobId = ci.job.job_id;
    await cashier.rpc('assign_job', { p_job_id: jobId, p_attendant_id: att1User.id });

    // Attendant cannot submit receipt or adjust_in
    const attReceiptErr = await att1.rpc('record_stock_movement', {
      p_item_id: shampoo.item_id,
      p_kind: 'receipt',
      p_quantity: 1.0,
      p_request_key: randomUUID(),
    });
    expect(attReceiptErr.error).not.toBeNull();
    expect(attReceiptErr.error.message).toContain('FORBIDDEN');

    // Reset shampoo balance safely if needed so we start from known current balance
    const currentOnHand = Number(shampoo.on_hand);

    // TC-016A: Deducting more than current on_hand fails cleanly
    const overDeduct = await att1.rpc('record_stock_movement', {
      p_item_id: shampoo.item_id,
      p_kind: 'usage',
      p_quantity: currentOnHand + 0.5,
      p_request_key: randomUUID(),
      p_job_id: jobId,
    });
    expect(overDeduct.error).not.toBeNull();
    expect(overDeduct.error.message).toContain('INSUFFICIENT_STOCK');

    // TC-016B: Deduct down to reorder_level (4.0 L) -> triggers is_low_stock = true
    let ownerMovementKey = null;
    const deductToThreshold = Number((currentOnHand - 4.0).toFixed(3));
    if (deductToThreshold > 0) {
      const usageOk = await att1.rpc('record_stock_movement', {
        p_item_id: shampoo.item_id,
        p_kind: 'usage',
        p_quantity: deductToThreshold,
        p_request_key: randomUUID(),
        p_job_id: jobId,
      });
      expect(usageOk.error).toBeNull();
      expect(Number(usageOk.data.on_hand)).toBe(4.0);
      expect(usageOk.data.is_low_stock).toBe(true);

      // Owner restocks back up to 4.5 L via receipt movement so staging remains clean
      ownerMovementKey = randomUUID();
      const restockOk = await owner.rpc('record_stock_movement', {
        p_item_id: shampoo.item_id,
        p_kind: 'receipt',
        p_quantity: deductToThreshold,
        p_request_key: ownerMovementKey,
        p_reason: 'TC-016 restock after verification',
      });
      expect(restockOk.error).toBeNull();
      expect(Number(restockOk.data.on_hand)).toBe(currentOnHand);
    } else {
      ownerMovementKey = randomUUID();
      await owner.rpc('record_stock_movement', {
        p_item_id: shampoo.item_id,
        p_kind: 'receipt',
        p_quantity: 0.1,
        p_request_key: ownerMovementKey,
        p_reason: 'TC-016 owner replay key fixture',
      });
      await owner.rpc('record_stock_movement', {
        p_item_id: shampoo.item_id,
        p_kind: 'adjust_out',
        p_quantity: 0.1,
        p_request_key: randomUUID(),
        p_reason: 'TC-016 owner replay key fixture cleanup',
      });
    }

    // Attendant cannot replay an owner's stock movement request_key
    const replayOwnerKey = await att1.rpc('record_stock_movement', {
      p_item_id: shampoo.item_id,
      p_kind: 'usage',
      p_quantity: 0.1,
      p_request_key: ownerMovementKey,
      p_job_id: jobId,
    });
    expect(replayOwnerKey.error).not.toBeNull();
    expect(replayOwnerKey.error.message).toContain('FORBIDDEN');

    // Internal _attendant_has_active_job helper is not executable by client roles
    const probeOracle = await custA.rpc('_attendant_has_active_job', {
      p_job_id: jobId,
      p_attendant_id: att1User.id,
    });
    expect(probeOracle.error).not.toBeNull();

    // Release assignment and verify released attendant cannot log further usage on that job
    await releaseAllActiveAssignmentsAndTestAllocations([att1User.id]);
    const postReleaseUsage = await att1.rpc('record_stock_movement', {
      p_item_id: shampoo.item_id,
      p_kind: 'usage',
      p_quantity: 0.1,
      p_request_key: randomUUID(),
      p_job_id: jobId,
    });
    expect(postReleaseUsage.error).not.toBeNull();
    expect(postReleaseUsage.error.message).toContain('FORBIDDEN');

    // Release test bay & assignment cleanly
    await admin.from('bay_allocations').update({ is_active: false }).eq('booking_id', b.booking.booking_id);
  });

  it('TC-018: owner report reconciles paid sales, completed washes, stock ledger sums, and owner-only ratings; cashier summary omits ratings', async () => {
    const { client: owner } = await signInAs(...CREDS.owner);
    const { client: cashier } = await signInAs(...CREDS.cashier);

    const todayManila = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
    const { data: report, error: repErr } = await owner.rpc('get_owner_report', {
      p_start_date: '2026-01-01',
      p_end_date: todayManila,
    });
    expect(repErr).toBeNull();

    // Verify exact reconciliation against raw payments & events tables
    const { data: allPayments } = await admin.from('payments').select('amount');
    const expectedPaidTotal = allPayments.reduce((acc, row) => acc + Number(row.amount), 0);
    expect(Number(report.paid_sales)).toBeCloseTo(expectedPaidTotal, 2);

    const { data: compEvents } = await admin.from('events').select('job_id').eq('event_type', 'completed');
    const distinctCompletedJobs = new Set(compEvents.map((e) => e.job_id)).size;
    expect(report.completed_washes).toBe(distinctCompletedJobs);

    // Every stock item cached_on_hand MUST match its signed ledger_sum
    for (const item of report.stock_reconciliation) {
      expect(Number(item.cached_on_hand)).toBeCloseTo(Number(item.ledger_sum), 3);
    }

    // Staff ratings in report match raw staff_ratings averages
    const { data: rawRatings } = await admin.from('staff_ratings').select('attendant_id, rating');
    if (rawRatings.length > 0) {
      expect(report.staff_ratings.length).toBeGreaterThan(0);
      for (const summary of report.staff_ratings) {
        const rows = rawRatings.filter((r) => r.attendant_id === summary.attendant_id);
        const avg = rows.reduce((s, r) => s + r.rating, 0) / rows.length;
        expect(summary.rating_count).toBe(rows.length);
        expect(Number(summary.average_rating)).toBeCloseTo(avg, 2);
      }
    }

    // Cashier daily summary succeeds and never includes staff_ratings
    const { data: cashierSum, error: cashErr } = await cashier.rpc('get_cashier_daily_summary', {
      p_business_date: todayManila,
    });
    expect(cashErr).toBeNull();
    expect(cashierSum.staff_ratings).toBeUndefined();
  });
});
