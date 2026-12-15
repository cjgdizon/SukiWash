import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { admin, allocateTestDate, createAnonClient, CREDS, getCatalogContext, manilaIso, signInAs } from './_helpers.js';

describe('TC-004 & TC-005: Service Catalog, Duration Rules, and Customer Vehicles', () => {
  it('TC-004: public catalog exposes vehicle-type prices/durations and hides deactivated services without altering historical snapshots', async () => {
    const anon = createAnonClient();
    const { vtByName, svcByName } = await getCatalogContext();

    const sedanId = vtByName.get('Sedan').vehicle_type_id;
    const suvId = vtByName.get('SUV').vehicle_type_id;
    const fullWashId = svcByName.get('Full Wash & Vacuum').service_id;

    const { data: sedanPrices } = await anon
      .from('service_prices')
      .select('price, duration_minutes')
      .eq('service_id', fullWashId)
      .eq('vehicle_type_id', sedanId)
      .single();
    const { data: suvPrices } = await anon
      .from('service_prices')
      .select('price, duration_minutes')
      .eq('service_id', fullWashId)
      .eq('vehicle_type_id', suvId)
      .single();

    expect(Number(sedanPrices.price)).toBe(350);
    expect(sedanPrices.duration_minutes).toBe(40);
    expect(Number(suvPrices.price)).toBe(450);
    expect(suvPrices.duration_minutes).toBe(50);

    // Owner creates a temporary package, Customer A books it, then Owner deactivates it
    const { client: owner } = await signInAs(...CREDS.owner);
    const { client: custA } = await signInAs(...CREDS.customerA);
    const { data: vios } = await custA.from('vehicles').select('vehicle_id').eq('plate_number', 'NBC 4821').single();

    const tempSvcRes = await owner.rpc('upsert_service', {
      p_name: `Seasonal Promo ${Date.now()}`,
      p_kind: 'package',
      p_inclusions: 'Temporary test wash package',
      p_is_active: true,
      p_prices: [{ vehicle_type_id: sedanId, price: 299, duration_minutes: 30 }],
      p_reason: 'TC-004 snapshot test',
    });
    expect(tempSvcRes.error).toBeNull();
    const tempSvcId = tempSvcRes.data.service.service_id;
    let booked;

    try {
      const testDate = allocateTestDate();
      const { data: bookedData, error: bookErr } = await custA.rpc('create_booking', {
        p_vehicle_id: vios.vehicle_id,
        p_service_ids: [tempSvcId],
        p_starts_at: manilaIso(testDate, '10:00'),
        p_request_key: randomUUID(),
      });
      expect(bookErr).toBeNull();
      booked = bookedData;

      // Deactivate temporary package
      const deactRes = await owner.rpc('upsert_service', {
        p_name: tempSvcRes.data.service.name,
        p_kind: 'package',
        p_inclusions: 'Temporary test wash package',
        p_is_active: false,
        p_prices: [{ vehicle_type_id: sedanId, price: 999, duration_minutes: 90 }],
        p_service_id: tempSvcId,
        p_reason: 'TC-004 deactivate service',
      });
      expect(deactRes.error).toBeNull();

      // Public catalog hides deactivated service
      const { data: publicSvcs } = await anon.from('services').select('service_id').eq('service_id', tempSvcId);
      expect(publicSvcs).toEqual([]);

      // New booking with deactivated service is rejected
      const { error: rejErr } = await custA.rpc('create_booking', {
        p_vehicle_id: vios.vehicle_id,
        p_service_ids: [tempSvcId],
        p_starts_at: manilaIso(testDate, '14:00'),
        p_request_key: randomUUID(),
      });
      expect(rejErr).not.toBeNull();
      expect(rejErr.message).toContain('INACTIVE_SERVICE');

      // Historical booking line snapshot keeps original 299 / 30 min
      const { data: histLine } = await custA
        .from('booking_lines')
        .select('price, duration_minutes')
        .eq('booking_id', booked.booking.booking_id)
        .single();
      expect(Number(histLine.price)).toBe(299);
      expect(histLine.duration_minutes).toBe(30);
    } finally {
      await owner.rpc('upsert_service', {
        p_name: tempSvcRes.data.service.name,
        p_kind: 'package',
        p_inclusions: 'Temporary test wash package',
        p_is_active: false,
        p_prices: [{ vehicle_type_id: sedanId, price: 299, duration_minutes: 30 }],
        p_service_id: tempSvcId,
        p_reason: 'TC-004 cleanup',
      });
    }

    // Release test booking bay allocation via cancel
    await custA.rpc('cancel_booking', {
      p_booking_id: booked.booking.booking_id,
      p_expected_version: booked.booking.version,
      p_reason: 'Test cleanup',
    });
  });

  it('TC-005: customer saves a vehicle, sees it in own list, and stays isolated from other customers', async () => {
    const { client: custA } = await signInAs(...CREDS.customerA);
    const { client: custB } = await signInAs(...CREDS.customerB);
    const { vtByName } = await getCatalogContext();

    const plate = `TST${Math.floor(1000 + Math.random() * 8999)}`;
    const { data: saved, error } = await custA.rpc('save_customer_vehicle', {
      p_plate_number: plate.toLowerCase(),
      p_model: 'Toyota Raize',
      p_vehicle_type_id: vtByName.get('SUV').vehicle_type_id,
    });
    expect(error).toBeNull();
    expect(saved.vehicle.plate_number).toBe(plate);

    const { data: custAVehicles } = await custA.from('vehicles').select('plate_number').eq('plate_number', plate);
    expect(custAVehicles).toHaveLength(1);

    const { data: custBVehicles } = await custB.from('vehicles').select('plate_number').eq('plate_number', plate);
    expect(custBVehicles).toEqual([]);

    // Customer cannot probe whether another customer's plate is registered
    const { data: probeSaved, error: probeErr } = await custB.rpc('save_customer_vehicle', {
      p_plate_number: plate,
      p_model: 'Probe Vehicle',
      p_vehicle_type_id: vtByName.get('SUV').vehicle_type_id,
    });
    expect(probeErr).toBeNull();
    expect(probeSaved.duplicate_plate_warning).toBe(false);
    await custB.rpc('deactivate_vehicle', {
      p_vehicle_id: probeSaved.vehicle.vehicle_id,
      p_reason: 'TC-005 probe cleanup',
    });

    // Deactivate test vehicle so Customer A stays tidy
    await custA.rpc('deactivate_vehicle', {
      p_vehicle_id: saved.vehicle.vehicle_id,
      p_reason: 'TC-005 cleanup',
    });
    await admin.from('audit_log').select('audit_id').limit(1);
  });
});
