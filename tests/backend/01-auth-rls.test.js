import { describe, expect, it } from 'vitest';
import { admin, createAnonClient, CREDS, signInAs, SUPABASE_ANON_KEY, SUPABASE_URL } from './_helpers.js';

describe('TC-001, TC-002, TC-003: Auth, RBAC, RLS & staff-admin', () => {
  it('TC-001: authenticates all four protected roles and loads own account role', async () => {
    for (const [expectedRole, [email, pw]] of [
      ['owner', CREDS.owner],
      ['cashier', CREDS.cashier],
      ['attendant', CREDS.attendant1],
      ['customer', CREDS.customerA],
    ]) {
      const { client, user } = await signInAs(email, pw);
      const { data: acct, error } = await client
        .from('accounts')
        .select('account_id, role, is_active')
        .eq('account_id', user.id)
        .single();

      expect(error).toBeNull();
      expect(acct.role).toBe(expectedRole);
      expect(acct.is_active).toBe(true);
    }
  });

  it('TC-002: rejects invalid password without revealing whether email exists', async () => {
    const anon = createAnonClient();
    const { data, error } = await anon.auth.signInWithPassword({
      email: CREDS.customerA[0],
      password: 'WrongPassword!999',
    });

    expect(data.session).toBeNull();
    expect(error).not.toBeNull();
    expect(error.message.toLowerCase()).toContain('invalid');
  });

  it('TC-003: blocks direct role self-escalation and restricts staff_ratings to owner only', async () => {
    const { client: custA, user: userA } = await signInAs(...CREDS.customerA);
    const { client: custB } = await signInAs(...CREDS.customerB);
    const { client: cashier } = await signInAs(...CREDS.cashier);
    const { client: attendant } = await signInAs(...CREDS.attendant1);
    const { client: owner } = await signInAs(...CREDS.owner);

    // Customer cannot escalate own role via direct table update
    const { error: escalateErr } = await custA
      .from('accounts')
      .update({ role: 'owner' })
      .eq('account_id', userA.id);
    expect(escalateErr).not.toBeNull();

    // Non-owners cannot read staff_ratings (0 rows returned via RLS)
    for (const nonOwner of [custA, custB, cashier, attendant]) {
      const { data, error } = await nonOwner.from('staff_ratings').select('*');
      expect(error).toBeNull();
      expect(data).toEqual([]);
    }

    // Owner query on staff_ratings succeeds (even if 0 rows initially, no error)
    const { error: ownerRatingErr } = await owner.from('staff_ratings').select('rating_id');
    expect(ownerRatingErr).toBeNull();

    // Customer B cannot read Customer A's profile or vehicles
    const { data: custBVisibleCustomers } = await custB.from('customers').select('email');
    expect(custBVisibleCustomers.every((c) => c.email !== CREDS.customerA[0])).toBe(true);

    const { data: custBVisibleVehicles } = await custB.from('vehicles').select('plate_number');
    expect(custBVisibleVehicles.some((v) => v.plate_number === 'NBC 4821')).toBe(false);
  });

  it('staff-admin Edge Function blocks non-owners and lets owner create + disable staff with audit_log', async () => {
    const { session: custSession } = await signInAs(...CREDS.customerA);
    const { session: cashierSession } = await signInAs(...CREDS.cashier);
    const { session: ownerSession } = await signInAs(...CREDS.owner);

    const fnUrl = `${SUPABASE_URL}/functions/v1/staff-admin`;

    for (const s of [custSession, cashierSession]) {
      const res = await fetch(fnUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${s.access_token}`,
        },
        body: JSON.stringify({
          action: 'create_staff',
          email: 'unauthorized.staff@sukiwash.test',
          password: 'TempPassword1',
          display_name: 'Bad Actor',
          role: 'cashier',
          reason: 'Escalation test',
        }),
      });
      expect(res.status).toBe(403);
    }

    const tempEmail = `temp.staff.${Date.now()}@sukiwash.test`;
    const createRes = await fetch(fnUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${ownerSession.access_token}`,
      },
      body: JSON.stringify({
        action: 'create_staff',
        email: tempEmail,
        password: 'StaffUser2026',
        display_name: 'Temp Cashier',
        role: 'cashier',
        reason: 'Automated test staff creation',
      }),
    });
    const created = await createRes.json();
    expect(createRes.status).toBe(201);
    expect(created.role).toBe('cashier');

    // Disable the temporary staff account and verify protected RPC rejects disabled user
    const disableRes = await fetch(fnUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${ownerSession.access_token}`,
      },
      body: JSON.stringify({
        action: 'set_active',
        account_id: created.account_id,
        is_active: false,
        reason: 'Automated test cleanup disable',
      }),
    });
    expect(disableRes.status).toBe(200);

    const { client: disabledStaff } = await signInAs(tempEmail, 'StaffUser2026');
    const { error: disabledRpcErr } = await disabledStaff.rpc('get_cashier_daily_summary');
    expect(disabledRpcErr).not.toBeNull();
    expect(disabledRpcErr.message).toContain('FORBIDDEN');

    const { data: auditRows } = await admin
      .from('audit_log')
      .select('action, entity_table')
      .eq('entity_key', created.account_id);
    expect(auditRows.some((r) => r.action === 'create')).toBe(true);
    expect(auditRows.some((r) => r.action === 'deactivate')).toBe(true);
  });
});
