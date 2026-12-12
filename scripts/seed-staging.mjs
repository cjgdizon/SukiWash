import { createClient } from '@supabase/supabase-js';
import { config as loadEnv } from 'dotenv';

loadEnv({ path: '.env.local' });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SEED_DEFAULT_PASSWORD = process.env.SEED_DEFAULT_PASSWORD;

if (process.env.ALLOW_STAGING_SEED !== 'true') {
  console.error('Refusing to seed: set ALLOW_STAGING_SEED=true to confirm target is a non-production staging database.');
  process.exit(1);
}

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

if (!SEED_DEFAULT_PASSWORD || SEED_DEFAULT_PASSWORD.length < 8) {
  console.error('Missing SEED_DEFAULT_PASSWORD (minimum 8 characters) in environment.');
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const STAGING_USERS = [
  {
    email: 'owner@sukiwash.test',
    password: process.env.SEED_OWNER_PASSWORD || SEED_DEFAULT_PASSWORD,
    role: 'owner',
    displayName: 'L. Villanueva',
    fullName: 'L. Villanueva',
    phone: null,
  },
  {
    email: 'cashier@sukiwash.test',
    password: process.env.SEED_CASHIER_PASSWORD || SEED_DEFAULT_PASSWORD,
    role: 'cashier',
    displayName: 'A. Reyes',
    fullName: 'A. Reyes',
    phone: null,
  },
  {
    email: 'attendant1@sukiwash.test',
    password: process.env.SEED_ATTENDANT_PASSWORD || SEED_DEFAULT_PASSWORD,
    role: 'attendant',
    displayName: 'R. Dela Cruz',
    fullName: 'R. Dela Cruz',
    phone: null,
  },
  {
    email: 'attendant2@sukiwash.test',
    password: process.env.SEED_ATTENDANT_PASSWORD || SEED_DEFAULT_PASSWORD,
    role: 'attendant',
    displayName: 'J. Mendoza',
    fullName: 'J. Mendoza',
    phone: null,
  },
  {
    email: 'customer.a@sukiwash.test',
    password: process.env.SEED_CUSTOMER_PASSWORD || SEED_DEFAULT_PASSWORD,
    role: 'customer',
    displayName: 'M. Santos',
    surname: 'Santos',
    firstName: 'Maria',
    fullName: 'Santos, Maria',
    phone: '09171234567',
  },
  {
    email: 'customer.b@sukiwash.test',
    password: process.env.SEED_CUSTOMER_PASSWORD || SEED_DEFAULT_PASSWORD,
    role: 'customer',
    displayName: 'K. Bautista',
    surname: 'Bautista',
    firstName: 'Kenji',
    fullName: 'Bautista, Kenji',
    phone: '09187654321',
  },
];

async function ensureUsers() {
  const { data: listData, error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (listErr) throw listErr;

  const existingByEmail = new Map(
    (listData?.users ?? []).map((u) => [String(u.email ?? '').toLowerCase(), u]),
  );

  const accountsByEmail = new Map();

  for (const spec of STAGING_USERS) {
    const isStaff = spec.role !== 'customer';
    const appMetadata = isStaff
      ? { sukiwash_staff_role: spec.role, skip_customer_profile: 'true' }
      : { sukiwash_staff_role: 'customer' };
    const userMetadata = {
      display_name: spec.displayName,
      full_name: spec.fullName,
      ...(spec.surname ? { surname: spec.surname } : {}),
      ...(spec.firstName ? { first_name: spec.firstName } : {}),
      ...(spec.phone ? { phone: spec.phone } : {}),
    };

    let user = existingByEmail.get(spec.email);
    if (!user) {
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email: spec.email,
        password: spec.password,
        email_confirm: true,
        user_metadata: userMetadata,
        app_metadata: appMetadata,
      });
      if (createErr) throw createErr;
      user = created.user;
    } else {
      const { error: updErr } = await admin.auth.admin.updateUserById(user.id, {
        password: spec.password,
        email_confirm: true,
        user_metadata: userMetadata,
        app_metadata: appMetadata,
      });
      if (updErr) throw updErr;
    }

    const { error: accErr } = await admin.from('accounts').upsert(
      {
        account_id: user.id,
        display_name: spec.displayName,
        role: spec.role,
        is_active: true,
      },
      { onConflict: 'account_id' },
    );
    if (accErr) throw accErr;

    if (spec.role === 'customer') {
      const { error: custErr } = await admin.from('customers').upsert(
        {
          account_id: user.id,
          surname: spec.surname,
          first_name: spec.firstName,
          full_name: spec.fullName,
          phone: spec.phone,
          email: spec.email,
        },
        { onConflict: 'account_id' },
      );
      if (custErr) throw custErr;
    }

    accountsByEmail.set(spec.email, user.id);
  }

  return accountsByEmail;
}

async function seedShopAndCatalog() {
  const { error: settingsErr } = await admin.from('shop_settings').upsert(
    {
      settings_id: 1,
      timezone: 'Asia/Manila',
      turnaround_minutes: 15,
      cancel_cutoff_minutes: 120,
      late_grace_minutes: 15,
      reminder_lead_minutes: 60,
    },
    { onConflict: 'settings_id' },
  );
  if (settingsErr) throw settingsErr;

  const hoursRows = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday,
    opens_at: '07:00:00',
    closes_at: '19:00:00',
    is_closed: false,
  }));
  const { error: hoursErr } = await admin.from('operating_hours').upsert(hoursRows, { onConflict: 'weekday' });
  if (hoursErr) throw hoursErr;

  for (const name of ['Bay 1', 'Bay 2', 'Bay 3']) {
    const { error } = await admin.from('bays').upsert({ name, is_active: true }, { onConflict: 'name' });
    if (error) throw error;
  }

  for (const name of ['Sedan', 'SUV', 'Van/Pickup']) {
    const { error } = await admin.from('vehicle_types').upsert({ name, is_active: true }, { onConflict: 'name' });
    if (error) throw error;
  }

  const { data: vtRows, error: vtFetchErr } = await admin.from('vehicle_types').select('vehicle_type_id, name');
  if (vtFetchErr) throw vtFetchErr;
  const vtByName = new Map(vtRows.map((r) => [r.name, r.vehicle_type_id]));

  const catalog = [
    {
      name: 'Basic Exterior Wash',
      kind: 'package',
      inclusions: 'High-pressure rinse, foam hand wash, wheel cleaning, and microfiber dry.',
      rates: { Sedan: [220, 25], SUV: [280, 30], 'Van/Pickup': [340, 35] },
    },
    {
      name: 'Full Wash & Vacuum',
      kind: 'package',
      inclusions: 'Exterior foam wash, interior vacuuming, dashboard wipe-down, and tire black.',
      rates: { Sedan: [350, 40], SUV: [450, 50], 'Van/Pickup': [550, 60] },
    },
    {
      name: 'Premium Wax & Polish',
      kind: 'package',
      inclusions: 'Full Wash & Vacuum plus hand-applied carnauba wax and glass water-repellent finish.',
      rates: { Sedan: [650, 65], SUV: [800, 75], 'Van/Pickup': [950, 85] },
    },
    {
      name: 'Engine Bay Rinse',
      kind: 'addon',
      inclusions: 'Low-pressure engine bay degrease rinse and wipe-down.',
      rates: { Sedan: [180, 15], SUV: [200, 15], 'Van/Pickup': [220, 20] },
    },
    {
      name: 'Interior Mist Sanitizer',
      kind: 'addon',
      inclusions: 'Antibacterial cabin mist sanitization.',
      rates: { Sedan: [150, 15], SUV: [150, 15], 'Van/Pickup': [180, 20] },
    },
    {
      name: 'Underchassis Wash',
      kind: 'addon',
      inclusions: 'High-pressure underchassis mud and grime flush.',
      rates: { Sedan: [200, 20], SUV: [240, 25], 'Van/Pickup': [280, 25] },
    },
  ];

  for (const item of catalog) {
    const { data: svc, error: svcErr } = await admin
      .from('services')
      .upsert(
        { name: item.name, kind: item.kind, inclusions: item.inclusions, is_active: true },
        { onConflict: 'name' },
      )
      .select()
      .single();
    if (svcErr) throw svcErr;

    const priceRows = Object.entries(item.rates).map(([vtName, [price, duration]]) => ({
      service_id: svc.service_id,
      vehicle_type_id: vtByName.get(vtName),
      price,
      duration_minutes: duration,
    }));
    const { error: spErr } = await admin
      .from('service_prices')
      .upsert(priceRows, { onConflict: 'service_id,vehicle_type_id' });
    if (spErr) throw spErr;
  }

  for (const name of ['Cash', 'QR Ph (GCash / Maya)']) {
    const { error } = await admin.from('payment_methods').upsert({ name, is_active: true }, { onConflict: 'name' });
    if (error) throw error;
  }
  await admin
    .from('payment_methods')
    .update({ is_active: false })
    .in('name', ['Bank Transfer', 'GCash']);

  return vtByName;
}

async function seedCustomerVehicles(accountsByEmail, vtByName) {
  const vehiclesSpec = [
    {
      email: 'customer.a@sukiwash.test',
      plate_number: 'NBC 4821',
      model: 'Toyota Vios',
      vehicleType: 'Sedan',
    },
    {
      email: 'customer.b@sukiwash.test',
      plate_number: 'DAA 9102',
      model: 'Honda CR-V',
      vehicleType: 'SUV',
    },
  ];

  for (const v of vehiclesSpec) {
    const accountId = accountsByEmail.get(v.email);
    const { data: cust, error: custErr } = await admin
      .from('customers')
      .select('customer_id')
      .eq('account_id', accountId)
      .single();
    if (custErr) throw custErr;

    const { error: vehErr } = await admin.from('vehicles').upsert(
      {
        customer_id: cust.customer_id,
        vehicle_type_id: vtByName.get(v.vehicleType),
        plate_number: v.plate_number,
        model: v.model,
        is_active: true,
      },
      { onConflict: 'customer_id,plate_number' },
    );
    if (vehErr) throw vehErr;
  }
}

async function seedStockLedger(ownerId) {
  const items = [
    {
      name: 'Carnauba Wash Shampoo',
      unit: 'Liters',
      reorder_level: 4.0,
      openingQty: 12.0,
      requestKey: '11111111-1111-4111-8111-111111111101',
    },
    {
      name: 'Snow Foam Pre-Wash',
      unit: 'Liters',
      reorder_level: 2.5,
      openingQty: 10.0,
      requestKey: '11111111-1111-4111-8111-111111111105',
    },
    {
      name: 'Wheel & Rim Degreaser',
      unit: 'Liters',
      reorder_level: 1.5,
      openingQty: 6.0,
      requestKey: '11111111-1111-4111-8111-111111111106',
    },
    {
      name: 'Engine Bay Degreaser',
      unit: 'Liters',
      reorder_level: 1.5,
      openingQty: 5.0,
      requestKey: '11111111-1111-4111-8111-111111111107',
    },
    {
      name: 'Tire Black Gel',
      unit: 'Liters',
      reorder_level: 2.0,
      openingQty: 5.0,
      requestKey: '11111111-1111-4111-8111-111111111102',
    },
    {
      name: 'Carnauba Spray Wax',
      unit: 'Liters',
      reorder_level: 1.5,
      openingQty: 6.0,
      requestKey: '11111111-1111-4111-8111-111111111108',
    },
    {
      name: 'Glass Cleaner & Water Repellent',
      unit: 'Liters',
      reorder_level: 1.5,
      openingQty: 5.0,
      requestKey: '11111111-1111-4111-8111-111111111109',
    },
    {
      name: 'Interior Sanitizer',
      unit: 'Liters',
      reorder_level: 2.0,
      openingQty: 6.5,
      requestKey: '11111111-1111-4111-8111-111111111103',
    },
    {
      name: 'Dashboard & Trim Protectant',
      unit: 'Liters',
      reorder_level: 1.5,
      openingQty: 5.0,
      requestKey: '11111111-1111-4111-8111-111111111110',
    },
    {
      name: 'Microfiber Towels',
      unit: 'pcs',
      reorder_level: 10,
      openingQty: 30,
      requestKey: '11111111-1111-4111-8111-111111111104',
    },
  ];

  for (const spec of items) {
    const { data: existingItem } = await admin
      .from('stock_items')
      .select('item_id, on_hand')
      .eq('name', spec.name)
      .maybeSingle();

    let itemId = existingItem?.item_id;
    if (!itemId) {
      const { data: created, error: createErr } = await admin
        .from('stock_items')
        .insert({
          name: spec.name,
          unit: spec.unit,
          reorder_level: spec.reorder_level,
          on_hand: 0,
          is_active: true,
        })
        .select('item_id')
        .single();
      if (createErr) throw createErr;
      itemId = created.item_id;
    }

    const { data: existingMovement } = await admin
      .from('stock_movements')
      .select('movement_id')
      .eq('request_key', spec.requestKey)
      .maybeSingle();

    if (!existingMovement) {
      const { data: curItem, error: curErr } = await admin
        .from('stock_items')
        .select('on_hand')
        .eq('item_id', itemId)
        .single();
      if (curErr) throw curErr;

      const { error: movErr } = await admin.from('stock_movements').insert({
        item_id: itemId,
        job_id: null,
        kind: 'receipt',
        quantity: spec.openingQty,
        reason: 'Initial staging stock receipt',
        request_key: spec.requestKey,
        recorded_by: ownerId,
      });
      if (movErr) throw movErr;

      const { error: updErr } = await admin
        .from('stock_items')
        .update({ on_hand: Number(curItem.on_hand) + spec.openingQty })
        .eq('item_id', itemId);
      if (updErr) throw updErr;
    }
  }
}

async function main() {
  const accountsByEmail = await ensureUsers();
  const vtByName = await seedShopAndCatalog();
  await seedCustomerVehicles(accountsByEmail, vtByName);
  await seedStockLedger(accountsByEmail.get('owner@sukiwash.test'));

  console.log('Staging seed complete (idempotent). Seeded 6 accounts, shop rules, catalog, vehicles, and 4 stock items.');
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
