import { describe, expect, it } from 'vitest';
import { admin, createAnonClient, CREDS, postEdgeFunction, signInAs } from './_helpers.js';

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

    for (const s of [custSession, cashierSession]) {
      const res = await postEdgeFunction(
        'staff-admin',
        {
          action: 'create_staff',
          email: 'unauthorized.staff@sukiwash.test',
          password: 'TempPassword1',
          display_name: 'Bad Actor',
          role: 'cashier',
          reason: 'Escalation test',
        },
        { Authorization: `Bearer ${s.access_token}` },
      );
      expect(res.status).toBe(403);
    }

    for (const badEmail of ['fake@mailinator.com', 'bad@sukiwash.test']) {
      const rejectRes = await postEdgeFunction(
        'staff-admin',
        {
          action: 'create_staff',
          email: badEmail,
          password: 'StaffUser2026',
          display_name: 'Fake Email Staff',
          role: 'cashier',
          reason: 'Automated test fake email rejection',
        },
        { Authorization: `Bearer ${ownerSession.access_token}` },
      );
      expect(rejectRes.status).toBe(400);
    }

    const tempEmail = `temp.staff.${Date.now()}@gmail.com`;
    const createRes = await postEdgeFunction(
      'staff-admin',
      {
        action: 'create_staff',
        email: tempEmail,
        password: 'StaffUser2026',
        display_name: 'Temp Cashier',
        role: 'cashier',
        reason: 'Automated test staff creation',
      },
      { Authorization: `Bearer ${ownerSession.access_token}` },
    );
    const created = await createRes.json();
    expect(createRes.status).toBe(201);
    expect(created.role).toBe('cashier');

    // Sign in before disabling to verify existing JWTs are rejected by RPCs after disable
    const { client: disabledStaff } = await signInAs(tempEmail, 'StaffUser2026');

    // Disable the temporary staff account and verify protected RPC and fresh sign-in are rejected
    const disableRes = await postEdgeFunction(
      'staff-admin',
      {
        action: 'set_active',
        account_id: created.account_id,
        is_active: false,
        reason: 'Automated test cleanup disable',
      },
      { Authorization: `Bearer ${ownerSession.access_token}` },
    );
    expect(disableRes.status).toBe(200);

    const { error: disabledRpcErr } = await disabledStaff.rpc('get_cashier_daily_summary');
    expect(disabledRpcErr).not.toBeNull();
    expect(disabledRpcErr.message).toContain('FORBIDDEN');

    const bannedAnon = createAnonClient();
    const { error: bannedLoginErr } = await bannedAnon.auth.signInWithPassword({
      email: tempEmail,
      password: 'StaffUser2026',
    });
    expect(bannedLoginErr).not.toBeNull();

    const { data: auditRows } = await admin
      .from('audit_log')
      .select('action, entity_table')
      .eq('entity_key', created.account_id);
    expect(auditRows.some((r) => r.action === 'create')).toBe(true);
    expect(auditRows.some((r) => r.action === 'deactivate')).toBe(true);
  });
});
