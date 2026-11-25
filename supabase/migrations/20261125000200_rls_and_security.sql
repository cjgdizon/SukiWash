-- SukiWash Migration 2: Row Level Security (RLS), Role Helpers, and Direct-Write Revocation
-- Enforces Phase 3 Section 6.2 RBAC Matrix and Part 2 Section 5 access boundaries on PostgreSQL.

-- Active-role helper functions (SECURITY DEFINER with fixed search_path)
CREATE OR REPLACE FUNCTION public.current_account_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role
  FROM public.accounts
  WHERE account_id = auth.uid()
    AND is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_role(VARIADIC p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.current_account_role() = ANY(p_roles), false);
$$;

CREATE OR REPLACE FUNCTION public.current_customer_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.customer_id
  FROM public.customers c
  JOIN public.accounts a ON a.account_id = c.account_id
  WHERE c.account_id = auth.uid()
    AND a.is_active = true
    AND a.role = 'customer'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.attendant_has_job(p_job_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.assignments asn
    JOIN public.accounts a ON a.account_id = asn.attendant_id
    WHERE asn.job_id = p_job_id
      AND asn.attendant_id = auth.uid()
      AND a.is_active = true
      AND a.role = 'attendant'
  );
$$;

CREATE OR REPLACE FUNCTION public.attendant_has_vehicle(p_vehicle_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.jobs j
    JOIN public.assignments asn ON asn.job_id = j.job_id
    JOIN public.accounts a ON a.account_id = asn.attendant_id
    WHERE j.vehicle_id = p_vehicle_id
      AND asn.attendant_id = auth.uid()
      AND a.is_active = true
      AND a.role = 'attendant'
  );
$$;

REVOKE ALL ON FUNCTION public.current_account_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_active_role(text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_customer_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.attendant_has_job(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.attendant_has_vehicle(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.current_account_role() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_role(text[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_customer_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.attendant_has_job(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.attendant_has_vehicle(uuid) TO authenticated;

-- Enable RLS on every exposed application table (all 25 tables)
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operating_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bay_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;

-- Revoke all direct writes from browser roles; mutations run only through permission-checked RPCs / Edge Functions
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

-- Public catalog & shop rule reads
GRANT SELECT ON public.vehicle_types, public.services, public.service_prices, public.shop_settings, public.operating_hours, public.bays TO anon;

-- Authenticated read privileges (every row gated by RLS below)
GRANT SELECT ON
  public.accounts,
  public.customers,
  public.vehicle_types,
  public.vehicles,
  public.services,
  public.service_prices,
  public.shop_settings,
  public.operating_hours,
  public.bays,
  public.bookings,
  public.booking_lines,
  public.jobs,
  public.job_lines,
  public.bay_allocations,
  public.assignments,
  public.events,
  public.payment_methods,
  public.payments,
  public.receipts,
  public.stock_items,
  public.stock_movements,
  public.notifications,
  public.audit_log,
  public.staff_ratings,
  public.notification_deliveries
TO authenticated;

-- 1. accounts
CREATE POLICY accounts_select_own ON public.accounts
  FOR SELECT TO authenticated
  USING (account_id = auth.uid());

CREATE POLICY accounts_select_owner ON public.accounts
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner'));

CREATE POLICY accounts_select_cashier_staff ON public.accounts
  FOR SELECT TO authenticated
  USING (public.is_active_role('cashier') AND role IN ('owner', 'cashier', 'attendant'));

-- 2. customers
CREATE POLICY customers_select_staff ON public.customers
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY customers_select_own ON public.customers
  FOR SELECT TO authenticated
  USING (account_id = auth.uid() AND public.is_active_role('customer'));

-- 3. vehicle_types
CREATE POLICY vehicle_types_select_public_active ON public.vehicle_types
  FOR SELECT TO anon
  USING (is_active = true);

CREATE POLICY vehicle_types_select_auth ON public.vehicle_types
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner') OR is_active = true);

-- 4. vehicles
CREATE POLICY vehicles_select_staff ON public.vehicles
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY vehicles_select_own ON public.vehicles
  FOR SELECT TO authenticated
  USING (customer_id = public.current_customer_id());

CREATE POLICY vehicles_select_attendant ON public.vehicles
  FOR SELECT TO authenticated
  USING (public.attendant_has_vehicle(vehicle_id));

-- 5. services
CREATE POLICY services_select_public_active ON public.services
  FOR SELECT TO anon
  USING (is_active = true);

CREATE POLICY services_select_auth ON public.services
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner') OR is_active = true);

-- 6. service_prices
CREATE POLICY service_prices_select_public_active ON public.service_prices
  FOR SELECT TO anon
  USING (
    EXISTS (
      SELECT 1
      FROM public.services s
      JOIN public.vehicle_types vt ON vt.vehicle_type_id = service_prices.vehicle_type_id
      WHERE s.service_id = service_prices.service_id
        AND s.is_active = true
        AND vt.is_active = true
    )
  );

CREATE POLICY service_prices_select_auth ON public.service_prices
  FOR SELECT TO authenticated
  USING (
    public.is_active_role('owner')
    OR EXISTS (
      SELECT 1
      FROM public.services s
      JOIN public.vehicle_types vt ON vt.vehicle_type_id = service_prices.vehicle_type_id
      WHERE s.service_id = service_prices.service_id
        AND s.is_active = true
        AND vt.is_active = true
    )
  );

-- 7. shop_settings
CREATE POLICY shop_settings_select_all ON public.shop_settings
  FOR SELECT TO anon, authenticated
  USING (true);

-- 8. operating_hours
CREATE POLICY operating_hours_select_all ON public.operating_hours
  FOR SELECT TO anon, authenticated
  USING (true);

-- 9. bays
CREATE POLICY bays_select_public_active ON public.bays
  FOR SELECT TO anon
  USING (is_active = true);

CREATE POLICY bays_select_auth ON public.bays
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier', 'attendant') OR is_active = true);

-- 10. bookings
CREATE POLICY bookings_select_staff ON public.bookings
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY bookings_select_own ON public.bookings
  FOR SELECT TO authenticated
  USING (customer_id = public.current_customer_id());

-- 11. booking_lines
CREATE POLICY booking_lines_select_staff ON public.booking_lines
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY booking_lines_select_own ON public.booking_lines
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.booking_id = booking_lines.booking_id
        AND b.customer_id = public.current_customer_id()
    )
  );

-- 12. jobs
CREATE POLICY jobs_select_staff ON public.jobs
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY jobs_select_own ON public.jobs
  FOR SELECT TO authenticated
  USING (customer_id = public.current_customer_id());

CREATE POLICY jobs_select_attendant ON public.jobs
  FOR SELECT TO authenticated
  USING (public.attendant_has_job(job_id));

-- 13. job_lines
CREATE POLICY job_lines_select_staff ON public.job_lines
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY job_lines_select_own ON public.job_lines
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.jobs j
      WHERE j.job_id = job_lines.job_id
        AND j.customer_id = public.current_customer_id()
    )
  );

CREATE POLICY job_lines_select_attendant ON public.job_lines
  FOR SELECT TO authenticated
  USING (public.attendant_has_job(job_id));

-- 14. bay_allocations
CREATE POLICY bay_allocations_select_staff ON public.bay_allocations
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY bay_allocations_select_own ON public.bay_allocations
  FOR SELECT TO authenticated
  USING (
    (booking_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.booking_id = bay_allocations.booking_id
        AND b.customer_id = public.current_customer_id()
    ))
    OR
    (walkin_job_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.jobs j
      WHERE j.job_id = bay_allocations.walkin_job_id
        AND j.customer_id = public.current_customer_id()
    ))
  );

CREATE POLICY bay_allocations_select_attendant ON public.bay_allocations
  FOR SELECT TO authenticated
  USING (
    (walkin_job_id IS NOT NULL AND public.attendant_has_job(walkin_job_id))
    OR
    (booking_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.jobs j
      WHERE j.booking_id = bay_allocations.booking_id
        AND public.attendant_has_job(j.job_id)
    ))
  );

-- 15. assignments
CREATE POLICY assignments_select_staff ON public.assignments
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY assignments_select_attendant ON public.assignments
  FOR SELECT TO authenticated
  USING (public.is_active_role('attendant') AND attendant_id = auth.uid());

-- 16. events
CREATE POLICY events_select_staff ON public.events
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY events_select_own ON public.events
  FOR SELECT TO authenticated
  USING (
    (booking_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.booking_id = events.booking_id
        AND b.customer_id = public.current_customer_id()
    ))
    OR
    (job_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.jobs j
      WHERE j.job_id = events.job_id
        AND j.customer_id = public.current_customer_id()
    ))
  );

CREATE POLICY events_select_attendant ON public.events
  FOR SELECT TO authenticated
  USING (job_id IS NOT NULL AND public.attendant_has_job(job_id));

-- 17. payment_methods
CREATE POLICY payment_methods_select_owner ON public.payment_methods
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner'));

CREATE POLICY payment_methods_select_cashier ON public.payment_methods
  FOR SELECT TO authenticated
  USING (public.is_active_role('cashier') AND is_active = true);

-- 18. payments
CREATE POLICY payments_select_staff ON public.payments
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY payments_select_own ON public.payments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.jobs j
      WHERE j.job_id = payments.job_id
        AND j.customer_id = public.current_customer_id()
    )
  );

-- 19. receipts
CREATE POLICY receipts_select_staff ON public.receipts
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier'));

CREATE POLICY receipts_select_own ON public.receipts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.payments p
      JOIN public.jobs j ON j.job_id = p.job_id
      WHERE p.payment_id = receipts.payment_id
        AND j.customer_id = public.current_customer_id()
    )
  );

-- 20. stock_items
CREATE POLICY stock_items_select_owner ON public.stock_items
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner'));

CREATE POLICY stock_items_select_attendant ON public.stock_items
  FOR SELECT TO authenticated
  USING (public.is_active_role('attendant') AND is_active = true);

-- 21. stock_movements
CREATE POLICY stock_movements_select_owner ON public.stock_movements
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner'));

CREATE POLICY stock_movements_select_attendant ON public.stock_movements
  FOR SELECT TO authenticated
  USING (
    public.is_active_role('attendant')
    AND (
      recorded_by = auth.uid()
      OR (job_id IS NOT NULL AND public.attendant_has_job(job_id))
    )
  );

-- 22. notifications
CREATE POLICY notifications_select_owner ON public.notifications
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner'));

CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (recipient_id = auth.uid() AND public.current_account_role() IS NOT NULL);

-- 23. audit_log (owner-only)
CREATE POLICY audit_log_select_owner ON public.audit_log
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner'));

-- 24. staff_ratings (strictly owner-only!)
CREATE POLICY staff_ratings_select_owner_only ON public.staff_ratings
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner'));

-- 25. notification_deliveries
CREATE POLICY notification_deliveries_select_owner ON public.notification_deliveries
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner'));

CREATE POLICY notification_deliveries_select_own ON public.notification_deliveries
  FOR SELECT TO authenticated
  USING (
    public.is_active_role('customer')
    AND EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.notification_id = notification_deliveries.notification_id
        AND n.recipient_id = auth.uid()
    )
  );
