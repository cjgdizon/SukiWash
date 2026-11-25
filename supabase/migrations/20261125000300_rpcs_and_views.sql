-- SukiWash Migration 3: Permission-Checked Atomic PL/pgSQL RPC Functions
-- All functions use SECURITY DEFINER, fixed search_path, active-role checks, and explicit EXECUTE grants.

-- ============================================================================
-- Internal Helpers (never granted to client roles)
-- ============================================================================

CREATE OR REPLACE FUNCTION public._require_actor(VARIADIC p_roles text[])
RETURNS public.accounts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_account public.accounts;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required';
  END IF;

  SELECT * INTO v_account
  FROM public.accounts
  WHERE account_id = v_uid;

  IF NOT FOUND OR NOT v_account.is_active THEN
    RAISE EXCEPTION 'FORBIDDEN: account is disabled or missing';
  END IF;

  IF array_length(p_roles, 1) IS NOT NULL AND NOT (v_account.role = ANY(p_roles)) THEN
    RAISE EXCEPTION 'FORBIDDEN: role % is not permitted for this operation', v_account.role;
  END IF;

  RETURN v_account;
END;
$$;

CREATE OR REPLACE FUNCTION public._assert_nonblank(p_val text, p_code text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_trimmed text;
BEGIN
  v_trimmed := btrim(COALESCE(p_val, ''));
  IF v_trimmed = '' THEN
    RAISE EXCEPTION '%', p_code;
  END IF;
  RETURN v_trimmed;
END;
$$;

CREATE OR REPLACE FUNCTION public._generate_booking_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_year text := to_char(now() AT TIME ZONE 'Asia/Manila', 'YYYY');
  v_candidate text;
  v_attempt int;
BEGIN
  FOR v_attempt IN 1..15 LOOP
    v_candidate := 'SW-' || v_year || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
    IF NOT EXISTS (SELECT 1 FROM public.bookings WHERE booking_code = v_candidate) THEN
      RETURN v_candidate;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'BOOKING_CODE_GENERATION_FAILED';
END;
$$;

CREATE OR REPLACE FUNCTION public._resolve_services(
  p_vehicle_type_id uuid,
  p_service_ids uuid[],
  OUT total_duration integer,
  OUT total_price numeric(12,2),
  OUT resolved_lines jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_distinct_ids uuid[];
  v_package_count integer;
  v_service_count integer;
  v_priced_count integer;
BEGIN
  IF p_service_ids IS NULL OR array_length(p_service_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'INVALID_SERVICES: at least one wash package must be selected';
  END IF;

  SELECT ARRAY(SELECT DISTINCT x FROM unnest(p_service_ids) AS x) INTO v_distinct_ids;
  IF array_length(v_distinct_ids, 1) <> array_length(p_service_ids, 1) THEN
    RAISE EXCEPTION 'INVALID_SERVICES: duplicate service selected';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.vehicle_types
    WHERE vehicle_type_id = p_vehicle_type_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'INVALID_VEHICLE_TYPE: selected vehicle type is inactive or missing';
  END IF;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE s.kind = 'package')
  INTO v_service_count, v_package_count
  FROM public.services s
  WHERE s.service_id = ANY(v_distinct_ids)
    AND s.is_active = true;

  IF v_service_count <> array_length(v_distinct_ids, 1) THEN
    RAISE EXCEPTION 'INACTIVE_SERVICE: one or more selected services are inactive or missing';
  END IF;

  IF v_package_count <> 1 THEN
    RAISE EXCEPTION 'INVALID_SERVICE_COMBINATION: selection must include exactly one active wash package';
  END IF;

  SELECT
    COUNT(*),
    COALESCE(SUM(sp.duration_minutes), 0),
    COALESCE(SUM(sp.price), 0.00),
    jsonb_agg(
      jsonb_build_object(
        'service_id', s.service_id,
        'service_name', s.name,
        'kind', s.kind,
        'price', sp.price,
        'duration_minutes', sp.duration_minutes
      )
      ORDER BY CASE WHEN s.kind = 'package' THEN 0 ELSE 1 END, s.name
    )
  INTO v_priced_count, total_duration, total_price, resolved_lines
  FROM public.services s
  JOIN public.service_prices sp
    ON sp.service_id = s.service_id
   AND sp.vehicle_type_id = p_vehicle_type_id
  WHERE s.service_id = ANY(v_distinct_ids)
    AND s.is_active = true;

  IF v_priced_count <> array_length(v_distinct_ids, 1) THEN
    RAISE EXCEPTION 'UNSUPPORTED_VEHICLE_SERVICE: selected service has no pricing for this vehicle type';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public._insert_audit(
  p_actor_id uuid,
  p_entity_table text,
  p_entity_key text,
  p_action text,
  p_reason text,
  p_changes jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.audit_log (actor_id, entity_table, entity_key, action, reason, changes)
  VALUES (
    p_actor_id,
    p_entity_table,
    p_entity_key,
    p_action,
    public._assert_nonblank(p_reason, 'REASON_REQUIRED'),
    COALESCE(p_changes, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public._require_actor(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._assert_nonblank(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._generate_booking_code() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._resolve_services(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._insert_audit(uuid, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 1. Accounts, Profiles & Vehicles (FR01, FR03)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_my_profile(
  p_display_name text,
  p_full_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_display text;
  v_full text;
  v_phone text;
  v_email text;
BEGIN
  v_actor := public._require_actor('customer', 'owner', 'cashier', 'attendant');
  v_display := left(public._assert_nonblank(p_display_name, 'INVALID_DISPLAY_NAME'), 120);

  UPDATE public.accounts
  SET display_name = v_display
  WHERE account_id = v_actor.account_id;

  IF v_actor.role = 'customer' THEN
    v_full := left(COALESCE(NULLIF(btrim(p_full_name), ''), v_display), 120);
    v_phone := NULLIF(btrim(COALESCE(p_phone, '')), '');
    v_email := NULLIF(btrim(COALESCE(p_email, '')), '');
    IF v_phone IS NOT NULL AND char_length(v_phone) > 30 THEN
      RAISE EXCEPTION 'INVALID_PHONE: phone exceeds 30 characters';
    END IF;
    IF v_email IS NOT NULL AND (char_length(v_email) > 254 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
      RAISE EXCEPTION 'INVALID_EMAIL: invalid email format';
    END IF;

    UPDATE public.customers
    SET
      full_name = v_full,
      phone = CASE WHEN p_phone IS NULL THEN phone ELSE v_phone END,
      email = CASE WHEN p_email IS NULL THEN email ELSE v_email END
    WHERE account_id = v_actor.account_id;
  END IF;

  RETURN jsonb_build_object(
    'account_id', v_actor.account_id,
    'display_name', v_display,
    'role', v_actor.role
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.save_customer_vehicle(
  p_plate_number text,
  p_model text,
  p_vehicle_type_id uuid,
  p_customer_id uuid DEFAULT NULL,
  p_vehicle_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_target_customer_id uuid;
  v_plate text;
  v_model text;
  v_vehicle public.vehicles;
  v_dup_warning boolean := false;
BEGIN
  v_actor := public._require_actor('customer', 'cashier', 'owner');
  v_plate := left(upper(public._assert_nonblank(p_plate_number, 'INVALID_PLATE_NUMBER')), 20);
  v_model := left(public._assert_nonblank(p_model, 'INVALID_VEHICLE_MODEL'), 100);

  IF NOT EXISTS (
    SELECT 1 FROM public.vehicle_types
    WHERE vehicle_type_id = p_vehicle_type_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'INVALID_VEHICLE_TYPE';
  END IF;

  IF v_actor.role = 'customer' THEN
    v_target_customer_id := public.current_customer_id();
    IF v_target_customer_id IS NULL THEN
      RAISE EXCEPTION 'CUSTOMER_PROFILE_NOT_FOUND';
    END IF;
    IF p_customer_id IS NOT NULL AND p_customer_id <> v_target_customer_id THEN
      RAISE EXCEPTION 'FORBIDDEN: cannot manage another customer vehicle';
    END IF;
  ELSE
    IF p_customer_id IS NULL AND p_vehicle_id IS NULL THEN
      RAISE EXCEPTION 'CUSTOMER_ID_REQUIRED';
    END IF;
    v_target_customer_id := p_customer_id;
  END IF;

  IF p_vehicle_id IS NOT NULL THEN
    SELECT * INTO v_vehicle FROM public.vehicles WHERE vehicle_id = p_vehicle_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'VEHICLE_NOT_FOUND';
    END IF;
    IF v_actor.role = 'customer' AND v_vehicle.customer_id <> v_target_customer_id THEN
      RAISE EXCEPTION 'FORBIDDEN: vehicle belongs to another customer';
    END IF;
    IF v_target_customer_id IS NOT NULL AND v_vehicle.customer_id <> v_target_customer_id THEN
      RAISE EXCEPTION 'VEHICLE_TRANSFER_FORBIDDEN: create a new vehicle record instead of transferring ownership';
    END IF;

    UPDATE public.vehicles
    SET
      plate_number = v_plate,
      model = v_model,
      vehicle_type_id = p_vehicle_type_id
    WHERE vehicle_id = p_vehicle_id
    RETURNING * INTO v_vehicle;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.customers WHERE customer_id = v_target_customer_id) THEN
      RAISE EXCEPTION 'CUSTOMER_NOT_FOUND';
    END IF;

    INSERT INTO public.vehicles (customer_id, vehicle_type_id, plate_number, model, is_active)
    VALUES (v_target_customer_id, p_vehicle_type_id, v_plate, v_model, true)
    RETURNING * INTO v_vehicle;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.vehicles
    WHERE plate_number = v_plate
      AND customer_id <> v_vehicle.customer_id
      AND is_active = true
  ) INTO v_dup_warning;

  RETURN jsonb_build_object(
    'vehicle', to_jsonb(v_vehicle),
    'duplicate_plate_warning', v_dup_warning
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.deactivate_vehicle(
  p_vehicle_id uuid,
  p_reason text DEFAULT 'Customer or staff deactivation'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_vehicle public.vehicles;
BEGIN
  v_actor := public._require_actor('customer', 'cashier', 'owner');
  SELECT * INTO v_vehicle FROM public.vehicles WHERE vehicle_id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'VEHICLE_NOT_FOUND';
  END IF;

  IF v_actor.role = 'customer' AND v_vehicle.customer_id <> public.current_customer_id() THEN
    RAISE EXCEPTION 'FORBIDDEN: cannot deactivate another customer vehicle';
  END IF;

  UPDATE public.vehicles SET is_active = false WHERE vehicle_id = p_vehicle_id RETURNING * INTO v_vehicle;
  PERFORM public._insert_audit(
    v_actor.account_id, 'vehicles', p_vehicle_id::text, 'deactivate', p_reason,
    jsonb_build_object('plate_number', v_vehicle.plate_number, 'is_active', false)
  );
  RETURN to_jsonb(v_vehicle);
END;
$$;

CREATE OR REPLACE FUNCTION public.register_walkin_customer(
  p_full_name text,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_name text;
  v_phone text;
  v_email text;
  v_customer public.customers;
  v_possible_dups jsonb;
BEGIN
  v_actor := public._require_actor('cashier', 'owner');
  v_name := left(public._assert_nonblank(p_full_name, 'INVALID_FULL_NAME'), 120);
  v_phone := NULLIF(btrim(COALESCE(p_phone, '')), '');
  v_email := NULLIF(btrim(COALESCE(p_email, '')), '');

  IF v_email IS NOT NULL AND (char_length(v_email) > 254 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
    RAISE EXCEPTION 'INVALID_EMAIL';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('customer_id', customer_id, 'full_name', full_name, 'phone', phone)), '[]'::jsonb)
  INTO v_possible_dups
  FROM public.customers
  WHERE (v_phone IS NOT NULL AND phone = v_phone)
     OR (v_email IS NOT NULL AND lower(email) = lower(v_email));

  INSERT INTO public.customers (account_id, full_name, phone, email)
  VALUES (NULL, v_name, left(v_phone, 30), v_email)
  RETURNING * INTO v_customer;

  RETURN jsonb_build_object(
    'customer', to_jsonb(v_customer),
    'possible_duplicates', v_possible_dups
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.link_customer_account(
  p_customer_id uuid,
  p_account_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_customer public.customers;
BEGIN
  v_actor := public._require_actor('cashier', 'owner');
  PERFORM public._assert_nonblank(p_reason, 'REASON_REQUIRED');

  SELECT * INTO v_customer FROM public.customers WHERE customer_id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_NOT_FOUND';
  END IF;
  IF v_customer.account_id IS NOT NULL THEN
    RAISE EXCEPTION 'CUSTOMER_ALREADY_LINKED';
  END IF;

  UPDATE public.customers
  SET account_id = p_account_id
  WHERE customer_id = p_customer_id
  RETURNING * INTO v_customer;

  PERFORM public._insert_audit(
    v_actor.account_id, 'customers', p_customer_id::text, 'link_account', p_reason,
    jsonb_build_object('account_id', p_account_id)
  );

  RETURN to_jsonb(v_customer);
END;
$$;

-- ============================================================================
-- 2. Owner Shop Rules & Catalog Configuration (FR02)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.upsert_shop_settings(
  p_timezone text,
  p_turnaround_minutes integer,
  p_cancel_cutoff_minutes integer,
  p_late_grace_minutes integer,
  p_reminder_lead_minutes integer,
  p_reason text DEFAULT 'Update shop settings'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_row public.shop_settings;
  v_action text;
BEGIN
  v_actor := public._require_actor('owner');
  v_action := CASE WHEN EXISTS (SELECT 1 FROM public.shop_settings WHERE settings_id = 1) THEN 'update' ELSE 'create' END;

  INSERT INTO public.shop_settings (
    settings_id, timezone, turnaround_minutes, cancel_cutoff_minutes, late_grace_minutes, reminder_lead_minutes
  )
  VALUES (
    1,
    public._assert_nonblank(p_timezone, 'INVALID_TIMEZONE'),
    p_turnaround_minutes, p_cancel_cutoff_minutes, p_late_grace_minutes, p_reminder_lead_minutes
  )
  ON CONFLICT (settings_id) DO UPDATE SET
    timezone = EXCLUDED.timezone,
    turnaround_minutes = EXCLUDED.turnaround_minutes,
    cancel_cutoff_minutes = EXCLUDED.cancel_cutoff_minutes,
    late_grace_minutes = EXCLUDED.late_grace_minutes,
    reminder_lead_minutes = EXCLUDED.reminder_lead_minutes
  RETURNING * INTO v_row;

  PERFORM public._insert_audit(v_actor.account_id, 'shop_settings', '1', v_action, p_reason, to_jsonb(v_row));
  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_operating_hours(
  p_hours jsonb,
  p_reason text DEFAULT 'Update operating hours'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_item jsonb;
  v_weekday smallint;
  v_closed boolean;
  v_opens time;
  v_closes time;
BEGIN
  v_actor := public._require_actor('owner');
  IF jsonb_typeof(p_hours) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_HOURS_PAYLOAD';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_hours) LOOP
    v_weekday := (v_item->>'weekday')::smallint;
    v_closed := COALESCE((v_item->>'is_closed')::boolean, false);
    v_opens := CASE WHEN v_closed THEN NULL ELSE (v_item->>'opens_at')::time END;
    v_closes := CASE WHEN v_closed THEN NULL ELSE (v_item->>'closes_at')::time END;

    INSERT INTO public.operating_hours (weekday, opens_at, closes_at, is_closed)
    VALUES (v_weekday, v_opens, v_closes, v_closed)
    ON CONFLICT (weekday) DO UPDATE SET
      opens_at = EXCLUDED.opens_at,
      closes_at = EXCLUDED.closes_at,
      is_closed = EXCLUDED.is_closed;
  END LOOP;

  PERFORM public._insert_audit(v_actor.account_id, 'operating_hours', '1..7', 'update', p_reason, p_hours);
  RETURN (SELECT jsonb_agg(to_jsonb(oh) ORDER BY oh.weekday) FROM public.operating_hours oh);
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_bay(
  p_name text,
  p_is_active boolean DEFAULT true,
  p_bay_id uuid DEFAULT NULL,
  p_reason text DEFAULT 'Update bay'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_row public.bays;
  v_name text := left(public._assert_nonblank(p_name, 'INVALID_BAY_NAME'), 40);
BEGIN
  v_actor := public._require_actor('owner');

  IF p_bay_id IS NOT NULL THEN
    UPDATE public.bays
    SET name = v_name, is_active = p_is_active
    WHERE bay_id = p_bay_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'BAY_NOT_FOUND'; END IF;
    PERFORM public._insert_audit(v_actor.account_id, 'bays', p_bay_id::text, CASE WHEN p_is_active THEN 'update' ELSE 'deactivate' END, p_reason, to_jsonb(v_row));
  ELSE
    INSERT INTO public.bays (name, is_active) VALUES (v_name, p_is_active) RETURNING * INTO v_row;
    PERFORM public._insert_audit(v_actor.account_id, 'bays', v_row.bay_id::text, 'create', p_reason, to_jsonb(v_row));
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_vehicle_type(
  p_name text,
  p_is_active boolean DEFAULT true,
  p_vehicle_type_id uuid DEFAULT NULL,
  p_reason text DEFAULT 'Update vehicle type'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_row public.vehicle_types;
  v_name text := left(public._assert_nonblank(p_name, 'INVALID_VEHICLE_TYPE_NAME'), 60);
BEGIN
  v_actor := public._require_actor('owner');

  IF p_vehicle_type_id IS NOT NULL THEN
    UPDATE public.vehicle_types
    SET name = v_name, is_active = p_is_active
    WHERE vehicle_type_id = p_vehicle_type_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'VEHICLE_TYPE_NOT_FOUND'; END IF;
    PERFORM public._insert_audit(v_actor.account_id, 'vehicle_types', p_vehicle_type_id::text, CASE WHEN p_is_active THEN 'update' ELSE 'deactivate' END, p_reason, to_jsonb(v_row));
  ELSE
    INSERT INTO public.vehicle_types (name, is_active) VALUES (v_name, p_is_active) RETURNING * INTO v_row;
    PERFORM public._insert_audit(v_actor.account_id, 'vehicle_types', v_row.vehicle_type_id::text, 'create', p_reason, to_jsonb(v_row));
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_service(
  p_name text,
  p_kind text,
  p_inclusions text,
  p_is_active boolean DEFAULT true,
  p_prices jsonb DEFAULT '[]'::jsonb,
  p_service_id uuid DEFAULT NULL,
  p_reason text DEFAULT 'Update service catalog'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_row public.services;
  v_price_item jsonb;
  v_name text := left(public._assert_nonblank(p_name, 'INVALID_SERVICE_NAME'), 100);
  v_inclusions text := public._assert_nonblank(p_inclusions, 'INVALID_SERVICE_INCLUSIONS');
  v_action text;
BEGIN
  v_actor := public._require_actor('owner');
  IF p_kind NOT IN ('package', 'addon') THEN
    RAISE EXCEPTION 'INVALID_SERVICE_KIND';
  END IF;

  IF p_service_id IS NOT NULL THEN
    UPDATE public.services
    SET name = v_name, kind = p_kind, inclusions = v_inclusions, is_active = p_is_active
    WHERE service_id = p_service_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_NOT_FOUND'; END IF;
    v_action := CASE WHEN p_is_active THEN 'update' ELSE 'deactivate' END;
  ELSE
    INSERT INTO public.services (name, kind, inclusions, is_active)
    VALUES (v_name, p_kind, v_inclusions, p_is_active)
    RETURNING * INTO v_row;
    v_action := 'create';
  END IF;

  IF p_prices IS NOT NULL AND jsonb_typeof(p_prices) = 'array' THEN
    FOR v_price_item IN SELECT * FROM jsonb_array_elements(p_prices) LOOP
      INSERT INTO public.service_prices (service_id, vehicle_type_id, price, duration_minutes)
      VALUES (
        v_row.service_id,
        (v_price_item->>'vehicle_type_id')::uuid,
        (v_price_item->>'price')::numeric(12,2),
        (v_price_item->>'duration_minutes')::integer
      )
      ON CONFLICT (service_id, vehicle_type_id) DO UPDATE SET
        price = EXCLUDED.price,
        duration_minutes = EXCLUDED.duration_minutes;
    END LOOP;
  END IF;

  PERFORM public._insert_audit(
    v_actor.account_id, 'services', v_row.service_id::text, v_action, p_reason,
    jsonb_build_object('service', to_jsonb(v_row), 'prices', COALESCE(p_prices, '[]'::jsonb))
  );

  RETURN jsonb_build_object(
    'service', to_jsonb(v_row),
    'prices', (SELECT COALESCE(jsonb_agg(to_jsonb(sp)), '[]'::jsonb) FROM public.service_prices sp WHERE sp.service_id = v_row.service_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_payment_method(
  p_name text,
  p_is_active boolean DEFAULT true,
  p_method_id uuid DEFAULT NULL,
  p_reason text DEFAULT 'Update payment method'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_row public.payment_methods;
  v_name text := left(public._assert_nonblank(p_name, 'INVALID_METHOD_NAME'), 40);
BEGIN
  v_actor := public._require_actor('owner');

  IF p_method_id IS NOT NULL THEN
    UPDATE public.payment_methods SET name = v_name, is_active = p_is_active WHERE method_id = p_method_id RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_METHOD_NOT_FOUND'; END IF;
    PERFORM public._insert_audit(v_actor.account_id, 'payment_methods', p_method_id::text, CASE WHEN p_is_active THEN 'update' ELSE 'deactivate' END, p_reason, to_jsonb(v_row));
  ELSE
    INSERT INTO public.payment_methods (name, is_active) VALUES (v_name, p_is_active) RETURNING * INTO v_row;
    PERFORM public._insert_audit(v_actor.account_id, 'payment_methods', v_row.method_id::text, 'create', p_reason, to_jsonb(v_row));
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

-- ============================================================================
-- 3. Scheduling, Availability & Atomic Bookings (FR04, FR05)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_available_slots(
  p_date date,
  p_vehicle_type_id uuid,
  p_service_ids uuid[],
  p_slot_step_minutes integer DEFAULT 30
)
RETURNS TABLE (
  starts_at timestamptz,
  ends_at timestamptz,
  service_ends_at timestamptz,
  open_bay_count integer,
  total_duration_minutes integer,
  total_price numeric(12,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_settings public.shop_settings;
  v_hours public.operating_hours;
  v_weekday smallint;
  v_duration integer;
  v_price numeric(12,2);
  v_lines jsonb;
  v_block_minutes integer;
  v_open_ts timestamptz;
  v_close_ts timestamptz;
  v_cursor timestamptz;
  v_step interval;
  v_open_bays integer;
BEGIN
  IF p_slot_step_minutes IS NULL OR p_slot_step_minutes <= 0 THEN
    RAISE EXCEPTION 'INVALID_SLOT_STEP';
  END IF;

  SELECT * INTO v_settings FROM public.shop_settings WHERE settings_id = 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SHOP_NOT_CONFIGURED: shop_settings missing';
  END IF;

  v_weekday := EXTRACT(ISODOW FROM p_date)::smallint;
  SELECT * INTO v_hours FROM public.operating_hours WHERE weekday = v_weekday;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SHOP_NOT_CONFIGURED: operating_hours missing for weekday %', v_weekday;
  END IF;

  SELECT r.total_duration, r.total_price, r.resolved_lines
  INTO v_duration, v_price, v_lines
  FROM public._resolve_services(p_vehicle_type_id, p_service_ids) AS r;

  IF v_hours.is_closed THEN
    RETURN;
  END IF;

  v_block_minutes := v_duration + v_settings.turnaround_minutes;
  v_open_ts := (p_date::timestamp + v_hours.opens_at) AT TIME ZONE v_settings.timezone;
  v_close_ts := (p_date::timestamp + v_hours.closes_at) AT TIME ZONE v_settings.timezone;
  v_step := make_interval(mins => p_slot_step_minutes);
  v_cursor := v_open_ts;

  WHILE v_cursor + make_interval(mins => v_block_minutes) <= v_close_ts LOOP
    IF v_cursor > now() THEN
      SELECT COUNT(*)::integer INTO v_open_bays
      FROM public.bays b
      WHERE b.is_active = true
        AND NOT EXISTS (
          SELECT 1 FROM public.bay_allocations ba
          WHERE ba.bay_id = b.bay_id
            AND ba.is_active = true
            AND tstzrange(ba.starts_at, ba.ends_at, '[)') && tstzrange(v_cursor, v_cursor + make_interval(mins => v_block_minutes), '[)')
        );

      IF v_open_bays > 0 THEN
        starts_at := v_cursor;
        ends_at := v_cursor + make_interval(mins => v_block_minutes);
        service_ends_at := v_cursor + make_interval(mins => v_duration);
        open_bay_count := v_open_bays;
        total_duration_minutes := v_duration;
        total_price := v_price;
        RETURN NEXT;
      END IF;
    END IF;
    v_cursor := v_cursor + v_step;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_booking(
  p_vehicle_id uuid,
  p_service_ids uuid[],
  p_starts_at timestamptz,
  p_request_key uuid,
  p_customer_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_settings public.shop_settings;
  v_hours public.operating_hours;
  v_existing public.bookings;
  v_existing_alloc public.bay_allocations;
  v_existing_services uuid[];
  v_sorted_req_services uuid[];
  v_vehicle public.vehicles;
  v_customer public.customers;
  v_duration integer;
  v_price numeric(12,2);
  v_lines jsonb;
  v_ends_at timestamptz;
  v_local_start timestamp;
  v_local_end timestamp;
  v_weekday smallint;
  v_booking public.bookings;
  v_booking_code text;
  v_bay record;
  v_reserved_bay_id uuid := NULL;
  v_event_id uuid;
  v_notification_id uuid := NULL;
BEGIN
  v_actor := public._require_actor('customer', 'cashier');
  IF p_request_key IS NULL THEN
    RAISE EXCEPTION 'REQUEST_KEY_REQUIRED';
  END IF;

  -- Idempotency check
  SELECT * INTO v_existing FROM public.bookings WHERE request_key = p_request_key;
  IF FOUND THEN
    SELECT ARRAY(SELECT service_id FROM public.booking_lines WHERE booking_id = v_existing.booking_id ORDER BY service_id)
    INTO v_existing_services;
    SELECT ARRAY(SELECT DISTINCT x FROM unnest(p_service_ids) AS x ORDER BY x)
    INTO v_sorted_req_services;
    SELECT * INTO v_existing_alloc FROM public.bay_allocations WHERE booking_id = v_existing.booking_id;

    IF v_existing.vehicle_id <> p_vehicle_id
       OR v_existing_alloc.starts_at <> p_starts_at
       OR v_existing_services <> v_sorted_req_services THEN
      RAISE EXCEPTION 'IDEMPOTENCY_MISMATCH: request_key already used with a different booking payload';
    END IF;

    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'booking', to_jsonb(v_existing),
      'allocation', to_jsonb(v_existing_alloc)
    );
  END IF;

  SELECT * INTO v_settings FROM public.shop_settings WHERE settings_id = 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SHOP_NOT_CONFIGURED: shop_settings missing';
  END IF;
  IF (SELECT COUNT(*) FROM public.operating_hours) <> 7 THEN
    RAISE EXCEPTION 'SHOP_NOT_CONFIGURED: all 7 operating_hours rows required';
  END IF;

  SELECT * INTO v_vehicle FROM public.vehicles WHERE vehicle_id = p_vehicle_id;
  IF NOT FOUND OR NOT v_vehicle.is_active THEN
    RAISE EXCEPTION 'INVALID_VEHICLE: vehicle is missing or inactive';
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE customer_id = v_vehicle.customer_id;

  IF v_actor.role = 'customer' THEN
    IF v_customer.account_id IS DISTINCT FROM v_actor.account_id THEN
      RAISE EXCEPTION 'FORBIDDEN: vehicle does not belong to caller';
    END IF;
  ELSIF p_customer_id IS NOT NULL AND p_customer_id <> v_vehicle.customer_id THEN
    RAISE EXCEPTION 'VEHICLE_CUSTOMER_MISMATCH';
  END IF;

  IF p_starts_at IS NULL OR p_starts_at <= now() THEN
    RAISE EXCEPTION 'INVALID_SLOT_TIME: booking start time must be in the future';
  END IF;

  SELECT r.total_duration, r.total_price, r.resolved_lines
  INTO v_duration, v_price, v_lines
  FROM public._resolve_services(v_vehicle.vehicle_type_id, p_service_ids) AS r;

  v_ends_at := p_starts_at + make_interval(mins => v_duration + v_settings.turnaround_minutes);
  v_local_start := p_starts_at AT TIME ZONE v_settings.timezone;
  v_local_end := v_ends_at AT TIME ZONE v_settings.timezone;

  IF v_local_end::date <> v_local_start::date THEN
    RAISE EXCEPTION 'OUTSIDE_OPERATING_HOURS: booking extends past local midnight';
  END IF;

  v_weekday := EXTRACT(ISODOW FROM v_local_start::date)::smallint;
  SELECT * INTO v_hours FROM public.operating_hours WHERE weekday = v_weekday;
  IF v_hours.is_closed OR v_local_start::time < v_hours.opens_at OR v_local_end::time > v_hours.closes_at THEN
    RAISE EXCEPTION 'OUTSIDE_OPERATING_HOURS: selected window falls outside shop hours';
  END IF;

  v_booking_code := public._generate_booking_code();

  INSERT INTO public.bookings (
    customer_id, vehicle_id, booking_code, status, request_key, version, created_by
  )
  VALUES (
    v_vehicle.customer_id, v_vehicle.vehicle_id, v_booking_code, 'confirmed', p_request_key, 1, v_actor.account_id
  )
  RETURNING * INTO v_booking;

  INSERT INTO public.booking_lines (booking_id, service_id, service_name, price, duration_minutes)
  SELECT
    v_booking.booking_id,
    (line->>'service_id')::uuid,
    line->>'service_name',
    (line->>'price')::numeric(12,2),
    (line->>'duration_minutes')::integer
  FROM jsonb_array_elements(v_lines) AS line;

  -- Try active bays atomically; PostgreSQL GiST exclusion constraint blocks concurrent overlaps
  FOR v_bay IN
    SELECT bay_id FROM public.bays WHERE is_active = true ORDER BY name
  LOOP
    BEGIN
      INSERT INTO public.bay_allocations (bay_id, booking_id, starts_at, ends_at, is_active)
      VALUES (v_bay.bay_id, v_booking.booking_id, p_starts_at, v_ends_at, true);
      v_reserved_bay_id := v_bay.bay_id;
      EXIT;
    EXCEPTION WHEN exclusion_violation THEN
      CONTINUE;
    END;
  END LOOP;

  IF v_reserved_bay_id IS NULL THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: no open bay available for the requested slot';
  END IF;

  INSERT INTO public.events (booking_id, event_type, actor_id, event_key, details)
  VALUES (
    v_booking.booking_id,
    'confirmed',
    v_actor.account_id,
    'confirmed:' || v_booking.booking_id::text,
    jsonb_build_object(
      'bay_id', v_reserved_bay_id,
      'starts_at', p_starts_at,
      'ends_at', v_ends_at,
      'total_duration_minutes', v_duration,
      'total_price', v_price
    )
  )
  RETURNING event_id INTO v_event_id;

  IF v_customer.account_id IS NOT NULL THEN
    INSERT INTO public.notifications (event_id, recipient_id, type, message)
    VALUES (
      v_event_id,
      v_customer.account_id,
      'confirmation',
      format(
        'Booking %s confirmed for %s (%s). Estimated service time: %s min.',
        v_booking.booking_code,
        to_char(v_local_start, 'Mon DD, YYYY HH12:MI AM'),
        v_vehicle.plate_number,
        v_duration
      )
    )
    RETURNING notification_id INTO v_notification_id;
  END IF;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'booking', to_jsonb(v_booking),
    'bay_id', v_reserved_bay_id,
    'starts_at', p_starts_at,
    'ends_at', v_ends_at,
    'total_duration_minutes', v_duration,
    'total_price', v_price,
    'event_id', v_event_id,
    'notification_id', v_notification_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reschedule_booking(
  p_booking_id uuid,
  p_new_starts_at timestamptz,
  p_expected_version integer,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_booking public.bookings;
  v_alloc public.bay_allocations;
  v_customer public.customers;
  v_vehicle public.vehicles;
  v_settings public.shop_settings;
  v_hours public.operating_hours;
  v_duration integer;
  v_new_ends_at timestamptz;
  v_local_start timestamp;
  v_local_end timestamp;
  v_weekday smallint;
  v_new_bay_id uuid := NULL;
  v_cand record;
  v_event_id uuid;
  v_notification_id uuid := NULL;
  v_reason text;
BEGIN
  v_actor := public._require_actor('customer', 'cashier');

  SELECT * INTO v_booking FROM public.bookings WHERE booking_id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BOOKING_NOT_FOUND'; END IF;

  SELECT * INTO v_customer FROM public.customers WHERE customer_id = v_booking.customer_id;
  SELECT * INTO v_vehicle FROM public.vehicles WHERE vehicle_id = v_booking.vehicle_id;

  IF v_actor.role = 'customer' AND v_customer.account_id IS DISTINCT FROM v_actor.account_id THEN
    RAISE EXCEPTION 'FORBIDDEN: booking belongs to another customer';
  END IF;
  IF v_booking.status <> 'confirmed' THEN
    RAISE EXCEPTION 'INVALID_BOOKING_STATE: only confirmed bookings can be rescheduled';
  END IF;
  IF v_booking.version <> p_expected_version THEN
    RAISE EXCEPTION 'CONCURRENT_MODIFICATION: booking was updated by another request';
  END IF;

  SELECT * INTO v_alloc FROM public.bay_allocations WHERE booking_id = v_booking.booking_id AND is_active = true FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ALLOCATION_NOT_FOUND';
  END IF;

  SELECT * INTO v_settings FROM public.shop_settings WHERE settings_id = 1;

  IF v_actor.role = 'customer' THEN
    IF now() > v_alloc.starts_at - make_interval(mins => v_settings.cancel_cutoff_minutes) THEN
      RAISE EXCEPTION 'CUTOFF_PASSED: reschedule cutoff (% minutes before slot) has passed', v_settings.cancel_cutoff_minutes;
    END IF;
    v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
  ELSE
    -- Cashier override past cutoff requires non-blank reason
    IF now() > v_alloc.starts_at - make_interval(mins => v_settings.cancel_cutoff_minutes) THEN
      v_reason := public._assert_nonblank(p_reason, 'REASON_REQUIRED_PAST_CUTOFF');
    ELSE
      v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
    END IF;
  END IF;

  IF p_new_starts_at IS NULL OR p_new_starts_at <= now() THEN
    RAISE EXCEPTION 'INVALID_SLOT_TIME: replacement slot must be in the future';
  END IF;

  SELECT COALESCE(SUM(duration_minutes), 0) INTO v_duration
  FROM public.booking_lines WHERE booking_id = v_booking.booking_id;

  v_new_ends_at := p_new_starts_at + make_interval(mins => v_duration + v_settings.turnaround_minutes);
  v_local_start := p_new_starts_at AT TIME ZONE v_settings.timezone;
  v_local_end := v_new_ends_at AT TIME ZONE v_settings.timezone;

  IF v_local_end::date <> v_local_start::date THEN
    RAISE EXCEPTION 'OUTSIDE_OPERATING_HOURS';
  END IF;

  v_weekday := EXTRACT(ISODOW FROM v_local_start::date)::smallint;
  SELECT * INTO v_hours FROM public.operating_hours WHERE weekday = v_weekday;
  IF v_hours.is_closed OR v_local_start::time < v_hours.opens_at OR v_local_end::time > v_hours.closes_at THEN
    RAISE EXCEPTION 'OUTSIDE_OPERATING_HOURS';
  END IF;

  -- Try current bay first, then other active bays
  FOR v_cand IN
    SELECT bay_id FROM public.bays
    WHERE is_active = true
    ORDER BY CASE WHEN bay_id = v_alloc.bay_id THEN 0 ELSE 1 END, name
  LOOP
    BEGIN
      UPDATE public.bay_allocations
      SET bay_id = v_cand.bay_id, starts_at = p_new_starts_at, ends_at = v_new_ends_at
      WHERE allocation_id = v_alloc.allocation_id;
      v_new_bay_id := v_cand.bay_id;
      EXIT;
    EXCEPTION WHEN exclusion_violation THEN
      CONTINUE;
    END;
  END LOOP;

  IF v_new_bay_id IS NULL THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: replacement slot has no open bay';
  END IF;

  UPDATE public.bookings
  SET version = version + 1
  WHERE booking_id = v_booking.booking_id
  RETURNING * INTO v_booking;

  INSERT INTO public.events (booking_id, event_type, actor_id, event_key, reason, details)
  VALUES (
    v_booking.booking_id,
    'rescheduled',
    v_actor.account_id,
    'rescheduled:' || v_booking.booking_id::text || ':v' || v_booking.version::text,
    v_reason,
    jsonb_build_object(
      'old_bay_id', v_alloc.bay_id,
      'old_starts_at', v_alloc.starts_at,
      'old_ends_at', v_alloc.ends_at,
      'new_bay_id', v_new_bay_id,
      'new_starts_at', p_new_starts_at,
      'new_ends_at', v_new_ends_at
    )
  )
  RETURNING event_id INTO v_event_id;

  IF v_customer.account_id IS NOT NULL THEN
    INSERT INTO public.notifications (event_id, recipient_id, type, message)
    VALUES (
      v_event_id,
      v_customer.account_id,
      'booking_change',
      format(
        'Booking %s rescheduled to %s (%s).',
        v_booking.booking_code,
        to_char(v_local_start, 'Mon DD, YYYY HH12:MI AM'),
        v_vehicle.plate_number
      )
    )
    RETURNING notification_id INTO v_notification_id;
  END IF;

  RETURN jsonb_build_object(
    'booking', to_jsonb(v_booking),
    'bay_id', v_new_bay_id,
    'starts_at', p_new_starts_at,
    'ends_at', v_new_ends_at,
    'event_id', v_event_id,
    'notification_id', v_notification_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_booking(
  p_booking_id uuid,
  p_expected_version integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_booking public.bookings;
  v_alloc public.bay_allocations;
  v_customer public.customers;
  v_settings public.shop_settings;
  v_reason text;
  v_event_id uuid;
  v_notification_id uuid := NULL;
BEGIN
  v_actor := public._require_actor('customer', 'cashier');
  v_reason := public._assert_nonblank(p_reason, 'REASON_REQUIRED');

  SELECT * INTO v_booking FROM public.bookings WHERE booking_id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BOOKING_NOT_FOUND'; END IF;

  SELECT * INTO v_customer FROM public.customers WHERE customer_id = v_booking.customer_id;
  IF v_actor.role = 'customer' AND v_customer.account_id IS DISTINCT FROM v_actor.account_id THEN
    RAISE EXCEPTION 'FORBIDDEN: booking belongs to another customer';
  END IF;
  IF v_booking.status <> 'confirmed' THEN
    RAISE EXCEPTION 'INVALID_BOOKING_STATE: only confirmed bookings can be cancelled';
  END IF;
  IF v_booking.version <> p_expected_version THEN
    RAISE EXCEPTION 'CONCURRENT_MODIFICATION';
  END IF;

  SELECT * INTO v_alloc FROM public.bay_allocations WHERE booking_id = v_booking.booking_id AND is_active = true FOR UPDATE;
  SELECT * INTO v_settings FROM public.shop_settings WHERE settings_id = 1;

  IF v_actor.role = 'customer' AND v_alloc.starts_at IS NOT NULL THEN
    IF now() > v_alloc.starts_at - make_interval(mins => v_settings.cancel_cutoff_minutes) THEN
      RAISE EXCEPTION 'CUTOFF_PASSED: cancellation cutoff (% minutes before slot) has passed', v_settings.cancel_cutoff_minutes;
    END IF;
  END IF;

  UPDATE public.bay_allocations
  SET is_active = false
  WHERE booking_id = v_booking.booking_id;

  UPDATE public.bookings
  SET status = 'cancelled', version = version + 1
  WHERE booking_id = v_booking.booking_id
  RETURNING * INTO v_booking;

  INSERT INTO public.events (booking_id, event_type, actor_id, event_key, reason, details)
  VALUES (
    v_booking.booking_id,
    'cancelled',
    v_actor.account_id,
    'cancelled:' || v_booking.booking_id::text || ':v' || v_booking.version::text,
    v_reason,
    jsonb_build_object('released_starts_at', v_alloc.starts_at, 'released_ends_at', v_alloc.ends_at)
  )
  RETURNING event_id INTO v_event_id;

  IF v_customer.account_id IS NOT NULL THEN
    INSERT INTO public.notifications (event_id, recipient_id, type, message)
    VALUES (
      v_event_id,
      v_customer.account_id,
      'booking_change',
      format('Booking %s has been cancelled. Reason: %s', v_booking.booking_code, v_reason)
    )
    RETURNING notification_id INTO v_notification_id;
  END IF;

  RETURN jsonb_build_object(
    'booking', to_jsonb(v_booking),
    'event_id', v_event_id,
    'notification_id', v_notification_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_booking_no_show(
  p_booking_id uuid,
  p_expected_version integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_booking public.bookings;
  v_alloc public.bay_allocations;
  v_customer public.customers;
  v_settings public.shop_settings;
  v_reason text;
  v_event_id uuid;
  v_notification_id uuid := NULL;
BEGIN
  v_actor := public._require_actor('cashier');
  v_reason := public._assert_nonblank(p_reason, 'REASON_REQUIRED');

  SELECT * INTO v_booking FROM public.bookings WHERE booking_id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BOOKING_NOT_FOUND'; END IF;
  IF v_booking.status <> 'confirmed' THEN
    RAISE EXCEPTION 'INVALID_BOOKING_STATE';
  END IF;
  IF v_booking.version <> p_expected_version THEN
    RAISE EXCEPTION 'CONCURRENT_MODIFICATION';
  END IF;

  SELECT * INTO v_alloc FROM public.bay_allocations WHERE booking_id = v_booking.booking_id AND is_active = true FOR UPDATE;
  SELECT * INTO v_settings FROM public.shop_settings WHERE settings_id = 1;

  IF now() < v_alloc.starts_at + make_interval(mins => v_settings.late_grace_minutes) THEN
    RAISE EXCEPTION 'GRACE_PERIOD_ACTIVE: cannot mark no-show before % minutes after slot start', v_settings.late_grace_minutes;
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE customer_id = v_booking.customer_id;

  UPDATE public.bay_allocations SET is_active = false WHERE booking_id = v_booking.booking_id;
  UPDATE public.bookings SET status = 'no_show', version = version + 1 WHERE booking_id = v_booking.booking_id RETURNING * INTO v_booking;

  INSERT INTO public.events (booking_id, event_type, actor_id, event_key, reason, details)
  VALUES (
    v_booking.booking_id,
    'no_show',
    v_actor.account_id,
    'no_show:' || v_booking.booking_id::text || ':v' || v_booking.version::text,
    v_reason,
    jsonb_build_object('slot_starts_at', v_alloc.starts_at)
  )
  RETURNING event_id INTO v_event_id;

  IF v_customer.account_id IS NOT NULL THEN
    INSERT INTO public.notifications (event_id, recipient_id, type, message)
    VALUES (
      v_event_id,
      v_customer.account_id,
      'booking_change',
      format('Booking %s was marked as no-show after the grace period.', v_booking.booking_code)
    )
    RETURNING notification_id INTO v_notification_id;
  END IF;

  RETURN jsonb_build_object(
    'booking', to_jsonb(v_booking),
    'event_id', v_event_id,
    'notification_id', v_notification_id
  );
END;
$$;

-- ============================================================================
-- 4. QR Check-In, Walk-In Queue & Staff/Bay Assignments (FR06, FR07, FR09)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.lookup_booking_for_checkin(
  p_qr_token uuid DEFAULT NULL,
  p_booking_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_booking public.bookings;
  v_customer public.customers;
  v_vehicle public.vehicles;
  v_alloc public.bay_allocations;
  v_job public.jobs;
  v_lines jsonb;
BEGIN
  v_actor := public._require_actor('cashier', 'owner');

  IF p_qr_token IS NOT NULL THEN
    SELECT * INTO v_booking FROM public.bookings WHERE qr_token = p_qr_token;
  ELSIF NULLIF(btrim(COALESCE(p_booking_code, '')), '') IS NOT NULL THEN
    SELECT * INTO v_booking FROM public.bookings WHERE booking_code = upper(btrim(p_booking_code));
  ELSE
    RAISE EXCEPTION 'LOOKUP_TOKEN_OR_CODE_REQUIRED';
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND';
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE customer_id = v_booking.customer_id;
  SELECT * INTO v_vehicle FROM public.vehicles WHERE vehicle_id = v_booking.vehicle_id;
  SELECT * INTO v_alloc FROM public.bay_allocations WHERE booking_id = v_booking.booking_id;
  SELECT * INTO v_job FROM public.jobs WHERE booking_id = v_booking.booking_id;
  SELECT COALESCE(jsonb_agg(to_jsonb(bl)), '[]'::jsonb) INTO v_lines FROM public.booking_lines bl WHERE bl.booking_id = v_booking.booking_id;

  RETURN jsonb_build_object(
    'booking', to_jsonb(v_booking),
    'customer', to_jsonb(v_customer),
    'vehicle', to_jsonb(v_vehicle),
    'allocation', to_jsonb(v_alloc),
    'lines', v_lines,
    'existing_job', CASE WHEN v_job.job_id IS NOT NULL THEN to_jsonb(v_job) ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.checkin_booking(
  p_request_key uuid,
  p_qr_token uuid DEFAULT NULL,
  p_booking_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_booking public.bookings;
  v_existing_job public.jobs;
  v_alloc public.bay_allocations;
  v_job public.jobs;
  v_event_id uuid;
BEGIN
  v_actor := public._require_actor('cashier');
  IF p_request_key IS NULL THEN
    RAISE EXCEPTION 'REQUEST_KEY_REQUIRED';
  END IF;

  SELECT * INTO v_existing_job FROM public.jobs WHERE request_key = p_request_key;
  IF FOUND THEN
    RETURN jsonb_build_object('duplicate', true, 'job', to_jsonb(v_existing_job));
  END IF;

  IF p_qr_token IS NOT NULL THEN
    SELECT * INTO v_booking FROM public.bookings WHERE qr_token = p_qr_token FOR UPDATE;
  ELSIF NULLIF(btrim(COALESCE(p_booking_code, '')), '') IS NOT NULL THEN
    SELECT * INTO v_booking FROM public.bookings WHERE booking_code = upper(btrim(p_booking_code)) FOR UPDATE;
  ELSE
    RAISE EXCEPTION 'CHECKIN_TOKEN_OR_CODE_REQUIRED';
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_QR_OR_CODE: booking not found';
  END IF;

  IF v_booking.status = 'checked_in' THEN
    SELECT * INTO v_existing_job FROM public.jobs WHERE booking_id = v_booking.booking_id;
    RETURN jsonb_build_object('duplicate', true, 'job', to_jsonb(v_existing_job));
  END IF;

  IF v_booking.status <> 'confirmed' THEN
    RAISE EXCEPTION 'BOOKING_NOT_ELIGIBLE: booking is % and cannot be checked in', v_booking.status;
  END IF;

  SELECT * INTO v_alloc FROM public.bay_allocations WHERE booking_id = v_booking.booking_id AND is_active = true FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ALLOCATION_MISSING';
  END IF;

  INSERT INTO public.jobs (booking_id, customer_id, vehicle_id, status, request_key, created_by)
  VALUES (v_booking.booking_id, v_booking.customer_id, v_booking.vehicle_id, 'waiting', p_request_key, v_actor.account_id)
  RETURNING * INTO v_job;

  INSERT INTO public.job_lines (job_id, service_id, service_name, price, duration_minutes)
  SELECT v_job.job_id, service_id, service_name, price, duration_minutes
  FROM public.booking_lines
  WHERE booking_id = v_booking.booking_id;

  UPDATE public.bookings
  SET status = 'checked_in', version = version + 1
  WHERE booking_id = v_booking.booking_id;

  INSERT INTO public.events (job_id, event_type, actor_id, event_key, details)
  VALUES (
    v_job.job_id,
    'checked_in',
    v_actor.account_id,
    'checked_in:' || v_job.job_id::text,
    jsonb_build_object('booking_id', v_booking.booking_id, 'bay_id', v_alloc.bay_id)
  )
  RETURNING event_id INTO v_event_id;

  RETURN jsonb_build_object(
    'duplicate', false,
    'job', to_jsonb(v_job),
    'allocation', to_jsonb(v_alloc),
    'event_id', v_event_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_walkin_bay_gaps(
  p_vehicle_type_id uuid,
  p_service_ids uuid[],
  p_starts_at timestamptz DEFAULT now()
)
RETURNS TABLE (
  bay_id uuid,
  bay_name varchar(40),
  required_minutes integer,
  available_gap_minutes integer,
  next_reservation_at timestamptz,
  is_occupied_now boolean,
  is_feasible boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_settings public.shop_settings;
  v_hours public.operating_hours;
  v_duration integer;
  v_price numeric(12,2);
  v_lines jsonb;
  v_needed integer;
  v_local_start timestamp;
  v_close_ts timestamptz;
  v_bay record;
  v_occupied boolean;
  v_next_start timestamptz;
  v_limit_ts timestamptz;
  v_gap integer;
BEGIN
  v_actor := public._require_actor('cashier', 'owner');
  SELECT * INTO v_settings FROM public.shop_settings WHERE settings_id = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'SHOP_NOT_CONFIGURED'; END IF;

  SELECT r.total_duration, r.total_price, r.resolved_lines
  INTO v_duration, v_price, v_lines
  FROM public._resolve_services(p_vehicle_type_id, p_service_ids) AS r;

  v_needed := v_duration + v_settings.turnaround_minutes;
  v_local_start := p_starts_at AT TIME ZONE v_settings.timezone;
  SELECT * INTO v_hours FROM public.operating_hours WHERE weekday = EXTRACT(ISODOW FROM v_local_start::date)::smallint;
  IF NOT FOUND OR v_hours.is_closed OR v_local_start::time < v_hours.opens_at OR v_local_start::time >= v_hours.closes_at THEN
    RETURN;
  END IF;
  v_close_ts := (v_local_start::date::timestamp + v_hours.closes_at) AT TIME ZONE v_settings.timezone;

  FOR v_bay IN SELECT b.bay_id, b.name FROM public.bays b WHERE b.is_active = true ORDER BY b.name LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.bay_allocations ba
      WHERE ba.bay_id = v_bay.bay_id
        AND ba.is_active = true
        AND ba.starts_at <= p_starts_at
        AND ba.ends_at > p_starts_at
    ) INTO v_occupied;

    SELECT MIN(ba.starts_at) INTO v_next_start
    FROM public.bay_allocations ba
    WHERE ba.bay_id = v_bay.bay_id
      AND ba.is_active = true
      AND ba.starts_at > p_starts_at;

    v_limit_ts := LEAST(COALESCE(v_next_start, v_close_ts), v_close_ts);
    IF v_occupied THEN
      v_gap := 0;
    ELSE
      v_gap := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_limit_ts - p_starts_at)) / 60.0)::integer);
    END IF;

    bay_id := v_bay.bay_id;
    bay_name := v_bay.name;
    required_minutes := v_needed;
    available_gap_minutes := v_gap;
    next_reservation_at := v_next_start;
    is_occupied_now := v_occupied;
    is_feasible := (NOT v_occupied) AND (v_gap >= v_needed);
    RETURN NEXT;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_walkin_job(
  p_customer_id uuid,
  p_vehicle_id uuid,
  p_service_ids uuid[],
  p_request_key uuid,
  p_bay_id uuid DEFAULT NULL,
  p_starts_at timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_existing public.jobs;
  v_existing_alloc public.bay_allocations;
  v_settings public.shop_settings;
  v_hours public.operating_hours;
  v_vehicle public.vehicles;
  v_duration integer;
  v_price numeric(12,2);
  v_lines jsonb;
  v_needed integer;
  v_ends_at timestamptz;
  v_local_start timestamp;
  v_local_end timestamp;
  v_close_ts timestamptz;
  v_job public.jobs;
  v_chosen_bay_id uuid := NULL;
  v_gap integer;
  v_best_gap integer := 0;
  v_cand record;
  v_next_start timestamptz;
  v_occupied boolean;
  v_event_id uuid;
BEGIN
  v_actor := public._require_actor('cashier');
  IF p_request_key IS NULL THEN RAISE EXCEPTION 'REQUEST_KEY_REQUIRED'; END IF;

  SELECT * INTO v_existing FROM public.jobs WHERE request_key = p_request_key;
  IF FOUND THEN
    SELECT * INTO v_existing_alloc FROM public.bay_allocations WHERE walkin_job_id = v_existing.job_id;
    RETURN jsonb_build_object('idempotent_replay', true, 'job', to_jsonb(v_existing), 'allocation', to_jsonb(v_existing_alloc));
  END IF;

  SELECT * INTO v_settings FROM public.shop_settings WHERE settings_id = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'SHOP_NOT_CONFIGURED'; END IF;

  SELECT * INTO v_vehicle FROM public.vehicles WHERE vehicle_id = p_vehicle_id AND customer_id = p_customer_id;
  IF NOT FOUND OR NOT v_vehicle.is_active THEN
    RAISE EXCEPTION 'INVALID_VEHICLE_OR_CUSTOMER';
  END IF;

  SELECT r.total_duration, r.total_price, r.resolved_lines
  INTO v_duration, v_price, v_lines
  FROM public._resolve_services(v_vehicle.vehicle_type_id, p_service_ids) AS r;

  v_needed := v_duration + v_settings.turnaround_minutes;
  v_ends_at := p_starts_at + make_interval(mins => v_needed);
  v_local_start := p_starts_at AT TIME ZONE v_settings.timezone;
  v_local_end := v_ends_at AT TIME ZONE v_settings.timezone;

  IF v_local_end::date <> v_local_start::date THEN
    RAISE EXCEPTION 'OUTSIDE_OPERATING_HOURS';
  END IF;

  SELECT * INTO v_hours FROM public.operating_hours WHERE weekday = EXTRACT(ISODOW FROM v_local_start::date)::smallint;
  IF NOT FOUND OR v_hours.is_closed OR v_local_start::time < v_hours.opens_at OR v_local_end::time > v_hours.closes_at THEN
    RAISE EXCEPTION 'OUTSIDE_OPERATING_HOURS';
  END IF;
  v_close_ts := (v_local_start::date::timestamp + v_hours.closes_at) AT TIME ZONE v_settings.timezone;

  INSERT INTO public.jobs (booking_id, customer_id, vehicle_id, status, arrived_at, request_key, created_by)
  VALUES (NULL, p_customer_id, p_vehicle_id, 'waiting', p_starts_at, p_request_key, v_actor.account_id)
  RETURNING * INTO v_job;

  INSERT INTO public.job_lines (job_id, service_id, service_name, price, duration_minutes)
  SELECT
    v_job.job_id,
    (line->>'service_id')::uuid,
    line->>'service_name',
    (line->>'price')::numeric(12,2),
    (line->>'duration_minutes')::integer
  FROM jsonb_array_elements(v_lines) AS line;

  FOR v_cand IN
    SELECT bay_id FROM public.bays
    WHERE is_active = true
      AND (p_bay_id IS NULL OR bay_id = p_bay_id)
    ORDER BY name
  LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.bay_allocations ba
      WHERE ba.bay_id = v_cand.bay_id AND ba.is_active = true
        AND ba.starts_at <= p_starts_at AND ba.ends_at > p_starts_at
    ) INTO v_occupied;

    SELECT MIN(ba.starts_at) INTO v_next_start
    FROM public.bay_allocations ba
    WHERE ba.bay_id = v_cand.bay_id AND ba.is_active = true AND ba.starts_at > p_starts_at;

    v_gap := CASE WHEN v_occupied THEN 0
      ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (LEAST(COALESCE(v_next_start, v_close_ts), v_close_ts) - p_starts_at)) / 60.0)::integer)
    END;
    v_best_gap := GREATEST(v_best_gap, v_gap);

    IF NOT v_occupied AND v_gap >= v_needed THEN
      BEGIN
        INSERT INTO public.bay_allocations (bay_id, walkin_job_id, starts_at, ends_at, is_active)
        VALUES (v_cand.bay_id, v_job.job_id, p_starts_at, v_ends_at, true);
        v_chosen_bay_id := v_cand.bay_id;
        EXIT;
      EXCEPTION WHEN exclusion_violation THEN
        CONTINUE;
      END;
    END IF;
  END LOOP;

  IF v_chosen_bay_id IS NULL THEN
    RAISE EXCEPTION 'WALKIN_GAP_INSUFFICIENT: remaining open gap is % minutes, need % minutes', v_best_gap, v_needed;
  END IF;

  INSERT INTO public.events (job_id, event_type, actor_id, event_key, details)
  VALUES (
    v_job.job_id,
    'checked_in',
    v_actor.account_id,
    'checked_in:' || v_job.job_id::text,
    jsonb_build_object('walkin', true, 'bay_id', v_chosen_bay_id, 'starts_at', p_starts_at, 'ends_at', v_ends_at)
  )
  RETURNING event_id INTO v_event_id;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'job', to_jsonb(v_job),
    'bay_id', v_chosen_bay_id,
    'starts_at', p_starts_at,
    'ends_at', v_ends_at,
    'total_duration_minutes', v_duration,
    'total_price', v_price,
    'event_id', v_event_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_job(
  p_job_id uuid,
  p_attendant_id uuid,
  p_bay_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_job public.jobs;
  v_attendant public.accounts;
  v_alloc public.bay_allocations;
  v_prev_assign public.assignments;
  v_new_assign public.assignments;
  v_reason text;
BEGIN
  v_actor := public._require_actor('cashier', 'owner');

  SELECT * INTO v_job FROM public.jobs WHERE job_id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JOB_NOT_FOUND'; END IF;
  IF v_job.status IN ('ready_for_pickup', 'completed') THEN
    RAISE EXCEPTION 'INVALID_JOB_STATE: cannot assign a job in status %', v_job.status;
  END IF;

  SELECT * INTO v_attendant FROM public.accounts WHERE account_id = p_attendant_id;
  IF NOT FOUND OR NOT v_attendant.is_active OR v_attendant.role <> 'attendant' THEN
    RAISE EXCEPTION 'INVALID_ATTENDANT: target account must be an active attendant';
  END IF;

  IF v_job.booking_id IS NOT NULL THEN
    SELECT * INTO v_alloc FROM public.bay_allocations WHERE booking_id = v_job.booking_id AND is_active = true FOR UPDATE;
  ELSE
    SELECT * INTO v_alloc FROM public.bay_allocations WHERE walkin_job_id = v_job.job_id AND is_active = true FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'ALLOCATION_NOT_FOUND'; END IF;

  IF p_bay_id IS NOT NULL AND p_bay_id <> v_alloc.bay_id THEN
    IF v_job.status <> 'waiting' THEN
      RAISE EXCEPTION 'CANNOT_MOVE_ACTIVE_WASH: bay can only be changed while status is waiting';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bays WHERE bay_id = p_bay_id AND is_active = true) THEN
      RAISE EXCEPTION 'INVALID_BAY';
    END IF;
    BEGIN
      UPDATE public.bay_allocations SET bay_id = p_bay_id WHERE allocation_id = v_alloc.allocation_id RETURNING * INTO v_alloc;
    EXCEPTION WHEN exclusion_violation THEN
      RAISE EXCEPTION 'BAY_UNAVAILABLE: target bay already has an overlapping reservation';
    END;
  END IF;

  SELECT * INTO v_prev_assign FROM public.assignments WHERE job_id = p_job_id AND released_at IS NULL FOR UPDATE;
  IF FOUND THEN
    IF v_prev_assign.attendant_id = p_attendant_id THEN
      RETURN jsonb_build_object('assignment', to_jsonb(v_prev_assign), 'allocation', to_jsonb(v_alloc), 'reassigned', false);
    END IF;

    v_reason := public._assert_nonblank(p_reason, 'REASSIGNMENT_REASON_REQUIRED');
    UPDATE public.assignments
    SET released_at = now(), reason = v_reason
    WHERE assignment_id = v_prev_assign.assignment_id;
  END IF;

  BEGIN
    INSERT INTO public.assignments (job_id, attendant_id, assigned_by, reason)
    VALUES (p_job_id, p_attendant_id, v_actor.account_id, v_reason)
    RETURNING * INTO v_new_assign;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'ATTENDANT_BUSY: attendant already has an active wash assignment';
  END;

  IF v_prev_assign.assignment_id IS NOT NULL THEN
    INSERT INTO public.events (job_id, event_type, actor_id, event_key, reason, details)
    VALUES (
      p_job_id,
      'reassigned',
      v_actor.account_id,
      'reassigned:' || v_new_assign.assignment_id::text,
      v_reason,
      jsonb_build_object('old_attendant_id', v_prev_assign.attendant_id, 'new_attendant_id', p_attendant_id, 'bay_id', v_alloc.bay_id)
    );
  END IF;

  RETURN jsonb_build_object(
    'assignment', to_jsonb(v_new_assign),
    'allocation', to_jsonb(v_alloc),
    'reassigned', (v_prev_assign.assignment_id IS NOT NULL)
  );
END;
$$;

-- ============================================================================
-- 5. Wash Progression, Payment, Handover & Staff Ratings (FR08, FR10, FR15)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.advance_job_status(
  p_job_id uuid,
  p_target_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_job public.jobs;
  v_assign public.assignments;
  v_customer public.customers;
  v_vehicle public.vehicles;
  v_event public.events;
  v_total_minutes integer;
  v_est_pickup timestamptz := NULL;
  v_notification_id uuid := NULL;
BEGIN
  v_actor := public._require_actor('attendant');
  IF p_target_status NOT IN ('in_progress', 'ready_for_pickup') THEN
    RAISE EXCEPTION 'INVALID_TARGET_STATUS: attendants can only transition to in_progress or ready_for_pickup';
  END IF;

  SELECT * INTO v_job FROM public.jobs WHERE job_id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JOB_NOT_FOUND'; END IF;

  SELECT * INTO v_assign FROM public.assignments
  WHERE job_id = p_job_id AND attendant_id = v_actor.account_id AND released_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FORBIDDEN: you are not actively assigned to this job';
  END IF;

  IF (v_job.status = 'waiting' AND p_target_status <> 'in_progress')
     OR (v_job.status = 'in_progress' AND p_target_status <> 'ready_for_pickup')
     OR v_job.status IN ('ready_for_pickup', 'completed') THEN
    RAISE EXCEPTION 'INVALID_STATUS_TRANSITION: cannot move from % to %', v_job.status, p_target_status;
  END IF;

  UPDATE public.jobs SET status = p_target_status WHERE job_id = p_job_id RETURNING * INTO v_job;

  SELECT COALESCE(SUM(duration_minutes), 0) INTO v_total_minutes FROM public.job_lines WHERE job_id = p_job_id;

  INSERT INTO public.events (job_id, event_type, actor_id, event_key, details)
  VALUES (
    p_job_id,
    p_target_status,
    v_actor.account_id,
    p_target_status || ':' || p_job_id::text,
    jsonb_build_object('total_duration_minutes', v_total_minutes)
  )
  RETURNING * INTO v_event;

  IF p_target_status = 'in_progress' THEN
    v_est_pickup := v_event.occurred_at + make_interval(mins => v_total_minutes);
  ELSIF p_target_status = 'ready_for_pickup' THEN
    SELECT * INTO v_customer FROM public.customers WHERE customer_id = v_job.customer_id;
    SELECT * INTO v_vehicle FROM public.vehicles WHERE vehicle_id = v_job.vehicle_id;
    IF v_customer.account_id IS NOT NULL THEN
      INSERT INTO public.notifications (event_id, recipient_id, type, message)
      VALUES (
        v_event.event_id,
        v_customer.account_id,
        'ready_for_pickup',
        format('Your vehicle %s (%s) is Ready for Pickup.', v_vehicle.model, v_vehicle.plate_number)
      )
      RETURNING notification_id INTO v_notification_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'job', to_jsonb(v_job),
    'event_id', v_event.event_id,
    'occurred_at', v_event.occurred_at,
    'total_duration_minutes', v_total_minutes,
    'estimated_pickup_at', v_est_pickup,
    'notification_id', v_notification_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_payment(
  p_job_id uuid,
  p_method_id uuid,
  p_amount numeric,
  p_request_key uuid,
  p_external_reference text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_job public.jobs;
  v_existing_payment public.payments;
  v_existing_receipt public.receipts;
  v_method public.payment_methods;
  v_expected_total numeric(12,2);
  v_payment public.payments;
  v_receipt public.receipts;
  v_receipt_number text;
  v_event_id uuid;
  v_notification_id uuid := NULL;
  v_customer public.customers;
  v_ext_ref text;
BEGIN
  -- Strictly Cashier-only (Owner is View & Audit only per Phase 3 Sec 6.2)
  v_actor := public._require_actor('cashier');
  IF p_request_key IS NULL THEN RAISE EXCEPTION 'REQUEST_KEY_REQUIRED'; END IF;

  SELECT * INTO v_existing_payment FROM public.payments WHERE request_key = p_request_key;
  IF FOUND THEN
    SELECT * INTO v_existing_receipt FROM public.receipts WHERE payment_id = v_existing_payment.payment_id;
    RETURN jsonb_build_object('duplicate', true, 'payment', to_jsonb(v_existing_payment), 'receipt', to_jsonb(v_existing_receipt));
  END IF;

  SELECT * INTO v_job FROM public.jobs WHERE job_id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JOB_NOT_FOUND'; END IF;

  SELECT * INTO v_existing_payment FROM public.payments WHERE job_id = p_job_id;
  IF FOUND THEN
    SELECT * INTO v_existing_receipt FROM public.receipts WHERE payment_id = v_existing_payment.payment_id;
    RETURN jsonb_build_object('duplicate', true, 'payment', to_jsonb(v_existing_payment), 'receipt', to_jsonb(v_existing_receipt));
  END IF;

  IF v_job.status = 'completed' THEN
    RAISE EXCEPTION 'JOB_ALREADY_COMPLETED';
  END IF;

  SELECT * INTO v_method FROM public.payment_methods WHERE method_id = p_method_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PAYMENT_METHOD'; END IF;

  SELECT COALESCE(SUM(price), 0.00) INTO v_expected_total FROM public.job_lines WHERE job_id = p_job_id;
  IF p_amount IS NULL OR p_amount <> v_expected_total THEN
    RAISE EXCEPTION 'PAYMENT_AMOUNT_MISMATCH: expected %, received %', v_expected_total, p_amount;
  END IF;

  v_ext_ref := NULLIF(btrim(COALESCE(p_external_reference, '')), '');

  INSERT INTO public.payments (job_id, method_id, amount, external_reference, request_key, recorded_by)
  VALUES (p_job_id, p_method_id, v_expected_total, left(v_ext_ref, 100), p_request_key, v_actor.account_id)
  RETURNING * INTO v_payment;

  v_receipt_number := 'RCP-' || to_char(now() AT TIME ZONE 'Asia/Manila', 'YYYY') || '-' || lpad(nextval('public.receipt_number_seq')::text, 6, '0');

  INSERT INTO public.receipts (payment_id, receipt_number)
  VALUES (v_payment.payment_id, v_receipt_number)
  RETURNING * INTO v_receipt;

  INSERT INTO public.events (job_id, event_type, actor_id, event_key, details)
  VALUES (
    p_job_id,
    'payment_recorded',
    v_actor.account_id,
    'payment_recorded:' || p_job_id::text,
    jsonb_build_object('payment_id', v_payment.payment_id, 'receipt_number', v_receipt.receipt_number, 'amount', v_payment.amount, 'method', v_method.name)
  )
  RETURNING event_id INTO v_event_id;

  SELECT * INTO v_customer FROM public.customers WHERE customer_id = v_job.customer_id;
  IF v_customer.account_id IS NOT NULL THEN
    INSERT INTO public.notifications (event_id, recipient_id, type, message)
    VALUES (
      v_event_id,
      v_customer.account_id,
      'receipt',
      format('Receipt %s issued for PHP %s (%s).', v_receipt.receipt_number, to_char(v_payment.amount, 'FM999,999,990.00'), v_method.name)
    )
    RETURNING notification_id INTO v_notification_id;
  END IF;

  RETURN jsonb_build_object(
    'duplicate', false,
    'payment', to_jsonb(v_payment),
    'receipt', to_jsonb(v_receipt),
    'event_id', v_event_id,
    'notification_id', v_notification_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_job(
  p_job_id uuid,
  p_handover_confirmed boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_job public.jobs;
  v_event_id uuid;
  v_now timestamptz := now();
BEGIN
  v_actor := public._require_actor('cashier');
  IF COALESCE(p_handover_confirmed, false) <> true THEN
    RAISE EXCEPTION 'HANDOVER_CONFIRMATION_REQUIRED';
  END IF;

  SELECT * INTO v_job FROM public.jobs WHERE job_id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JOB_NOT_FOUND'; END IF;

  IF v_job.status <> 'ready_for_pickup' THEN
    RAISE EXCEPTION 'INVALID_STATUS_FOR_COMPLETION: job must be ready_for_pickup (current: %)', v_job.status;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE job_id = p_job_id) THEN
    RAISE EXCEPTION 'UNPAID_COMPLETION_BLOCKED: payment must be recorded before completing handover';
  END IF;

  UPDATE public.jobs
  SET status = 'completed', handed_over_at = v_now, handed_over_by = v_actor.account_id
  WHERE job_id = p_job_id
  RETURNING * INTO v_job;

  UPDATE public.assignments
  SET released_at = v_now
  WHERE job_id = p_job_id AND released_at IS NULL;

  UPDATE public.bay_allocations
  SET is_active = false
  WHERE (booking_id = v_job.booking_id AND v_job.booking_id IS NOT NULL)
     OR walkin_job_id = v_job.job_id;

  INSERT INTO public.events (job_id, event_type, actor_id, occurred_at, event_key, details)
  VALUES (
    p_job_id,
    'completed',
    v_actor.account_id,
    v_now,
    'completed:' || p_job_id::text,
    jsonb_build_object('handed_over_by', v_actor.account_id)
  )
  RETURNING event_id INTO v_event_id;

  RETURN jsonb_build_object('job', to_jsonb(v_job), 'event_id', v_event_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_staff_rating(
  p_job_id uuid,
  p_rating smallint,
  p_comment text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_customer_id uuid;
  v_job public.jobs;
  v_attendant_id uuid;
  v_comment text;
  v_rating_id uuid;
BEGIN
  v_actor := public._require_actor('customer');
  v_customer_id := public.current_customer_id();
  IF v_customer_id IS NULL THEN RAISE EXCEPTION 'CUSTOMER_PROFILE_NOT_FOUND'; END IF;

  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'INVALID_RATING_SCORE: rating must be between 1 and 5';
  END IF;

  v_comment := NULLIF(btrim(COALESCE(p_comment, '')), '');
  IF v_comment IS NOT NULL AND char_length(v_comment) > 500 THEN
    RAISE EXCEPTION 'RATING_COMMENT_TOO_LONG: comment must be 500 characters or less';
  END IF;

  SELECT * INTO v_job FROM public.jobs WHERE job_id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'JOB_NOT_FOUND'; END IF;
  IF v_job.customer_id <> v_customer_id THEN
    RAISE EXCEPTION 'FORBIDDEN: you can only rate your own completed visits';
  END IF;
  IF v_job.status <> 'completed' THEN
    RAISE EXCEPTION 'JOB_NOT_COMPLETED: staff ratings are allowed only after visit completion';
  END IF;

  SELECT attendant_id INTO v_attendant_id
  FROM public.assignments
  WHERE job_id = p_job_id
  ORDER BY assigned_at DESC
  LIMIT 1;

  IF v_attendant_id IS NULL THEN
    RAISE EXCEPTION 'NO_ASSIGNED_ATTENDANT: job has no attendant to attribute rating';
  END IF;

  BEGIN
    INSERT INTO public.staff_ratings (job_id, attendant_id, customer_id, rating, comment)
    VALUES (p_job_id, v_attendant_id, v_customer_id, p_rating, v_comment)
    RETURNING rating_id INTO v_rating_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'You have already rated this visit.';
  END;

  RETURN jsonb_build_object('rating_id', v_rating_id, 'job_id', p_job_id, 'has_rated', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_job_tracker(p_job_id uuid DEFAULT NULL)
RETURNS TABLE (
  job_id uuid,
  booking_id uuid,
  status varchar(18),
  arrived_at timestamptz,
  in_progress_at timestamptz,
  total_duration_minutes integer,
  estimated_pickup_at timestamptz,
  last_updated_at timestamptz,
  attendant_display_name varchar(120),
  is_paid boolean,
  receipt_number varchar(30),
  has_rated boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_customer_id uuid;
BEGIN
  v_actor := public._require_actor('customer');
  v_customer_id := public.current_customer_id();

  RETURN QUERY
  SELECT
    j.job_id,
    j.booking_id,
    j.status,
    j.arrived_at,
    ev_start.occurred_at AS in_progress_at,
    COALESCE(dur.total_mins, 0)::integer AS total_duration_minutes,
    CASE
      WHEN ev_start.occurred_at IS NOT NULL
      THEN ev_start.occurred_at + make_interval(mins => COALESCE(dur.total_mins, 0))
      ELSE NULL
    END AS estimated_pickup_at,
    COALESCE(ev_last.last_at, j.arrived_at) AS last_updated_at,
    att.display_name AS attendant_display_name,
    (pay.payment_id IS NOT NULL) AS is_paid,
    rcp.receipt_number,
    EXISTS (SELECT 1 FROM public.staff_ratings sr WHERE sr.job_id = j.job_id) AS has_rated
  FROM public.jobs j
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(jl.duration_minutes), 0)::integer AS total_mins
    FROM public.job_lines jl WHERE jl.job_id = j.job_id
  ) dur ON true
  LEFT JOIN LATERAL (
    SELECT e.occurred_at FROM public.events e
    WHERE e.job_id = j.job_id AND e.event_type = 'in_progress'
    ORDER BY e.occurred_at DESC LIMIT 1
  ) ev_start ON true
  LEFT JOIN LATERAL (
    SELECT MAX(e.occurred_at) AS last_at FROM public.events e WHERE e.job_id = j.job_id
  ) ev_last ON true
  LEFT JOIN LATERAL (
    SELECT a.display_name FROM public.assignments asn
    JOIN public.accounts a ON a.account_id = asn.attendant_id
    WHERE asn.job_id = j.job_id
    ORDER BY asn.assigned_at DESC LIMIT 1
  ) att ON true
  LEFT JOIN public.payments pay ON pay.job_id = j.job_id
  LEFT JOIN public.receipts rcp ON rcp.payment_id = pay.payment_id
  WHERE j.customer_id = v_customer_id
    AND (p_job_id IS NULL OR j.job_id = p_job_id)
  ORDER BY j.arrived_at DESC;
END;
$$;

-- ============================================================================
-- 6. Inventory Ledger (FR11)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.upsert_stock_item(
  p_name text,
  p_unit text,
  p_reorder_level numeric,
  p_is_active boolean DEFAULT true,
  p_item_id uuid DEFAULT NULL,
  p_reason text DEFAULT 'Update stock item'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_row public.stock_items;
  v_name text := left(public._assert_nonblank(p_name, 'INVALID_STOCK_NAME'), 100);
  v_unit text := left(public._assert_nonblank(p_unit, 'INVALID_STOCK_UNIT'), 20);
BEGIN
  v_actor := public._require_actor('owner');

  IF p_item_id IS NOT NULL THEN
    UPDATE public.stock_items
    SET name = v_name, unit = v_unit, reorder_level = p_reorder_level, is_active = p_is_active
    WHERE item_id = p_item_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'STOCK_ITEM_NOT_FOUND'; END IF;
    PERFORM public._insert_audit(v_actor.account_id, 'stock_items', p_item_id::text, CASE WHEN p_is_active THEN 'update' ELSE 'deactivate' END, p_reason, to_jsonb(v_row));
  ELSE
    INSERT INTO public.stock_items (name, unit, reorder_level, on_hand, is_active)
    VALUES (v_name, v_unit, p_reorder_level, 0, p_is_active)
    RETURNING * INTO v_row;
    PERFORM public._insert_audit(v_actor.account_id, 'stock_items', v_row.item_id::text, 'create', p_reason, to_jsonb(v_row));
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_stock_movement(
  p_item_id uuid,
  p_kind text,
  p_quantity numeric,
  p_request_key uuid,
  p_job_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_existing public.stock_movements;
  v_item public.stock_items;
  v_delta numeric(12,3);
  v_new_balance numeric(12,3);
  v_movement public.stock_movements;
  v_reason text;
BEGIN
  v_actor := public._require_actor('owner', 'attendant');
  IF p_request_key IS NULL THEN RAISE EXCEPTION 'REQUEST_KEY_REQUIRED'; END IF;

  SELECT * INTO v_existing FROM public.stock_movements WHERE request_key = p_request_key;
  IF FOUND THEN
    SELECT * INTO v_item FROM public.stock_items WHERE item_id = v_existing.item_id;
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'movement', to_jsonb(v_existing),
      'on_hand', v_item.on_hand,
      'is_low_stock', (v_item.on_hand <= v_item.reorder_level)
    );
  END IF;

  IF p_kind NOT IN ('receipt', 'usage', 'adjust_in', 'adjust_out') THEN
    RAISE EXCEPTION 'INVALID_MOVEMENT_KIND';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'INVALID_QUANTITY: quantity must be positive';
  END IF;

  IF v_actor.role = 'attendant' THEN
    IF p_kind <> 'usage' THEN
      RAISE EXCEPTION 'FORBIDDEN: attendants can only record wash usage movements';
    END IF;
    IF p_job_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.assignments
      WHERE job_id = p_job_id AND attendant_id = v_actor.account_id
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: usage must link to a job assigned to you';
    END IF;
  END IF;

  IF p_kind = 'usage' AND p_job_id IS NULL THEN
    RAISE EXCEPTION 'JOB_ID_REQUIRED_FOR_USAGE';
  END IF;
  IF p_kind <> 'usage' AND p_job_id IS NOT NULL THEN
    RAISE EXCEPTION 'JOB_ID_ONLY_FOR_USAGE';
  END IF;

  v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
  IF p_kind IN ('adjust_in', 'adjust_out') AND v_reason IS NULL THEN
    RAISE EXCEPTION 'REASON_REQUIRED_FOR_ADJUSTMENT';
  END IF;

  SELECT * INTO v_item FROM public.stock_items WHERE item_id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STOCK_ITEM_NOT_FOUND'; END IF;
  IF p_kind = 'usage' AND NOT v_item.is_active THEN
    RAISE EXCEPTION 'STOCK_ITEM_INACTIVE';
  END IF;

  v_delta := CASE WHEN p_kind IN ('receipt', 'adjust_in') THEN p_quantity ELSE -p_quantity END;
  v_new_balance := v_item.on_hand + v_delta;

  IF v_new_balance < 0 THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: available balance is % %', v_item.on_hand, v_item.unit;
  END IF;

  INSERT INTO public.stock_movements (item_id, job_id, kind, quantity, reason, request_key, recorded_by)
  VALUES (p_item_id, p_job_id, p_kind, p_quantity, v_reason, p_request_key, v_actor.account_id)
  RETURNING * INTO v_movement;

  UPDATE public.stock_items SET on_hand = v_new_balance WHERE item_id = p_item_id RETURNING * INTO v_item;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'movement', to_jsonb(v_movement),
    'on_hand', v_item.on_hand,
    'reorder_level', v_item.reorder_level,
    'is_low_stock', (v_item.on_hand <= v_item.reorder_level)
  );
END;
$$;

-- ============================================================================
-- 7. Notifications, Reminders & Reconciled Reports (FR12, FR13)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.mark_notification_read(p_notification_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_row public.notifications;
BEGIN
  v_actor := public._require_actor('customer', 'owner', 'cashier', 'attendant');

  UPDATE public.notifications
  SET read_at = COALESCE(read_at, now())
  WHERE notification_id = p_notification_id
    AND recipient_id = v_actor.account_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOTIFICATION_NOT_FOUND_OR_FORBIDDEN';
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.process_due_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_settings public.shop_settings;
  v_rec record;
  v_event_id uuid;
  v_created_count integer := 0;
  v_local_start timestamp;
BEGIN
  SELECT * INTO v_settings FROM public.shop_settings WHERE settings_id = 1;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  FOR v_rec IN
    SELECT b.booking_id, b.booking_code, b.version, c.account_id, ba.starts_at, v.plate_number
    FROM public.bookings b
    JOIN public.customers c ON c.customer_id = b.customer_id
    JOIN public.vehicles v ON v.vehicle_id = b.vehicle_id
    JOIN public.bay_allocations ba ON ba.booking_id = b.booking_id AND ba.is_active = true
    WHERE b.status = 'confirmed'
      AND c.account_id IS NOT NULL
      AND ba.starts_at > now()
      AND ba.starts_at <= now() + make_interval(mins => v_settings.reminder_lead_minutes)
      AND NOT EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.event_key = 'reminder:' || b.booking_id::text || ':v' || b.version::text
      )
    FOR UPDATE OF b SKIP LOCKED
  LOOP
    v_local_start := v_rec.starts_at AT TIME ZONE v_settings.timezone;

    INSERT INTO public.events (booking_id, event_type, actor_id, event_key, details)
    VALUES (
      v_rec.booking_id,
      'reminder',
      NULL,
      'reminder:' || v_rec.booking_id::text || ':v' || v_rec.version::text,
      jsonb_build_object('starts_at', v_rec.starts_at, 'version', v_rec.version)
    )
    ON CONFLICT (event_key) DO NOTHING
    RETURNING event_id INTO v_event_id;

    IF v_event_id IS NOT NULL THEN
      INSERT INTO public.notifications (event_id, recipient_id, type, message)
      VALUES (
        v_event_id,
        v_rec.account_id,
        'reminder',
        format(
          'Reminder: Booking %s (%s) starts at %s.',
          v_rec.booking_code,
          v_rec.plate_number,
          to_char(v_local_start, 'Mon DD, YYYY HH12:MI AM')
        )
      )
      ON CONFLICT (event_id, recipient_id, type) DO NOTHING;

      v_created_count := v_created_count + 1;
    END IF;
  END LOOP;

  RETURN v_created_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_owner_report(
  p_start_date date,
  p_end_date date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_tz text;
  v_start_utc timestamptz;
  v_end_utc timestamptz;
  v_paid_sales numeric(12,2);
  v_completed_washes integer;
  v_payment_totals jsonb;
  v_popular_services jsonb;
  v_supply_usage jsonb;
  v_staff_ratings jsonb;
  v_stock_reconciliation jsonb;
BEGIN
  v_actor := public._require_actor('owner');
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'INVALID_DATE_RANGE';
  END IF;

  SELECT COALESCE((SELECT timezone FROM public.shop_settings WHERE settings_id = 1), 'Asia/Manila') INTO v_tz;
  v_start_utc := (p_start_date::timestamp) AT TIME ZONE v_tz;
  v_end_utc := ((p_end_date + 1)::timestamp) AT TIME ZONE v_tz;

  -- 1. Paid sales grain
  SELECT COALESCE(SUM(amount), 0.00) INTO v_paid_sales
  FROM public.payments
  WHERE paid_at >= v_start_utc AND paid_at < v_end_utc;

  -- 2. Completed washes grain (from completed events, distinct job_id)
  SELECT COUNT(DISTINCT job_id)::integer INTO v_completed_washes
  FROM public.events
  WHERE event_type = 'completed'
    AND occurred_at >= v_start_utc AND occurred_at < v_end_utc;

  -- 3. Payment totals by method
  SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) INTO v_payment_totals
  FROM (
    SELECT pm.method_id, pm.name AS method_name, COUNT(*)::integer AS payment_count, SUM(p.amount)::numeric(12,2) AS total_amount
    FROM public.payments p
    JOIN public.payment_methods pm ON pm.method_id = p.method_id
    WHERE p.paid_at >= v_start_utc AND p.paid_at < v_end_utc
    GROUP BY pm.method_id, pm.name
    ORDER BY total_amount DESC, pm.name
  ) t;

  -- 4. Popular paid services (separate grain)
  SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) INTO v_popular_services
  FROM (
    SELECT jl.service_id, jl.service_name, COUNT(*)::integer AS service_count, SUM(jl.price)::numeric(12,2) AS total_revenue
    FROM public.payments p
    JOIN public.job_lines jl ON jl.job_id = p.job_id
    WHERE p.paid_at >= v_start_utc AND p.paid_at < v_end_utc
    GROUP BY jl.service_id, jl.service_name
    ORDER BY service_count DESC, total_revenue DESC, jl.service_name
  ) t;

  -- 5. Supply usage in period
  SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) INTO v_supply_usage
  FROM (
    SELECT si.item_id, si.name, si.unit, SUM(sm.quantity)::numeric(12,3) AS used_quantity
    FROM public.stock_movements sm
    JOIN public.stock_items si ON si.item_id = sm.item_id
    WHERE sm.kind = 'usage'
      AND sm.created_at >= v_start_utc AND sm.created_at < v_end_utc
    GROUP BY si.item_id, si.name, si.unit
    ORDER BY used_quantity DESC, si.name
  ) t;

  -- 6. Owner-only per-attendant staff rating summaries + comments
  SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) INTO v_staff_ratings
  FROM (
    SELECT
      sr.attendant_id,
      a.display_name AS attendant_name,
      ROUND(AVG(sr.rating)::numeric, 2) AS average_rating,
      COUNT(*)::integer AS rating_count,
      jsonb_agg(
        jsonb_build_object(
          'rating_id', sr.rating_id,
          'job_id', sr.job_id,
          'rating', sr.rating,
          'comment', sr.comment,
          'created_at', sr.created_at
        )
        ORDER BY sr.created_at DESC
      ) AS ratings
    FROM public.staff_ratings sr
    JOIN public.accounts a ON a.account_id = sr.attendant_id
    WHERE sr.created_at >= v_start_utc AND sr.created_at < v_end_utc
    GROUP BY sr.attendant_id, a.display_name
    ORDER BY average_rating DESC, rating_count DESC
  ) t;

  -- 7. Live stock ledger reconciliation
  SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) INTO v_stock_reconciliation
  FROM (
    SELECT
      si.item_id,
      si.name,
      si.unit,
      si.on_hand AS cached_on_hand,
      COALESCE(SUM(
        CASE
          WHEN sm.kind IN ('receipt', 'adjust_in') THEN sm.quantity
          WHEN sm.kind IN ('usage', 'adjust_out') THEN -sm.quantity
          ELSE 0
        END
      ), 0)::numeric(12,3) AS ledger_sum,
      (si.on_hand <= si.reorder_level) AS is_low_stock
    FROM public.stock_items si
    LEFT JOIN public.stock_movements sm ON sm.item_id = si.item_id
    GROUP BY si.item_id, si.name, si.unit, si.on_hand, si.reorder_level
    ORDER BY si.name
  ) t;

  RETURN jsonb_build_object(
    'start_date', p_start_date,
    'end_date', p_end_date,
    'timezone', v_tz,
    'generated_at', now(),
    'paid_sales', v_paid_sales,
    'completed_washes', v_completed_washes,
    'payment_totals', v_payment_totals,
    'popular_services', v_popular_services,
    'supply_usage', v_supply_usage,
    'staff_ratings', v_staff_ratings,
    'stock_reconciliation', v_stock_reconciliation
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_cashier_daily_summary(
  p_business_date date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_tz text;
  v_date date;
  v_start_utc timestamptz;
  v_end_utc timestamptz;
  v_paid_sales numeric(12,2);
  v_completed_washes integer;
  v_payment_totals jsonb;
BEGIN
  v_actor := public._require_actor('cashier', 'owner');
  SELECT COALESCE((SELECT timezone FROM public.shop_settings WHERE settings_id = 1), 'Asia/Manila') INTO v_tz;
  v_date := COALESCE(p_business_date, (now() AT TIME ZONE v_tz)::date);
  v_start_utc := (v_date::timestamp) AT TIME ZONE v_tz;
  v_end_utc := ((v_date + 1)::timestamp) AT TIME ZONE v_tz;

  SELECT COALESCE(SUM(amount), 0.00) INTO v_paid_sales
  FROM public.payments
  WHERE paid_at >= v_start_utc AND paid_at < v_end_utc;

  SELECT COUNT(DISTINCT job_id)::integer INTO v_completed_washes
  FROM public.events
  WHERE event_type = 'completed'
    AND occurred_at >= v_start_utc AND occurred_at < v_end_utc;

  SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) INTO v_payment_totals
  FROM (
    SELECT pm.name AS method_name, COUNT(*)::integer AS payment_count, SUM(p.amount)::numeric(12,2) AS total_amount
    FROM public.payments p
    JOIN public.payment_methods pm ON pm.method_id = p.method_id
    WHERE p.paid_at >= v_start_utc AND p.paid_at < v_end_utc
    GROUP BY pm.name
    ORDER BY total_amount DESC, pm.name
  ) t;

  RETURN jsonb_build_object(
    'business_date', v_date,
    'timezone', v_tz,
    'generated_at', now(),
    'paid_sales', v_paid_sales,
    'completed_washes', v_completed_washes,
    'payment_totals', v_payment_totals
  );
END;
$$;

-- Restrict and grant EXECUTE explicitly
REVOKE ALL ON FUNCTION
  public.update_my_profile(text, text, text, text),
  public.save_customer_vehicle(text, text, uuid, uuid, uuid),
  public.deactivate_vehicle(uuid, text),
  public.register_walkin_customer(text, text, text),
  public.link_customer_account(uuid, uuid, text),
  public.upsert_shop_settings(text, integer, integer, integer, integer, text),
  public.upsert_operating_hours(jsonb, text),
  public.upsert_bay(text, boolean, uuid, text),
  public.upsert_vehicle_type(text, boolean, uuid, text),
  public.upsert_service(text, text, text, boolean, jsonb, uuid, text),
  public.upsert_payment_method(text, boolean, uuid, text),
  public.get_available_slots(date, uuid, uuid[], integer),
  public.create_booking(uuid, uuid[], timestamptz, uuid, uuid),
  public.reschedule_booking(uuid, timestamptz, integer, text),
  public.cancel_booking(uuid, integer, text),
  public.mark_booking_no_show(uuid, integer, text),
  public.lookup_booking_for_checkin(uuid, text),
  public.checkin_booking(uuid, uuid, text),
  public.get_walkin_bay_gaps(uuid, uuid[], timestamptz),
  public.create_walkin_job(uuid, uuid, uuid[], uuid, uuid, timestamptz),
  public.assign_job(uuid, uuid, uuid, text),
  public.advance_job_status(uuid, text),
  public.record_payment(uuid, uuid, numeric, uuid, text),
  public.complete_job(uuid, boolean),
  public.submit_staff_rating(uuid, smallint, text),
  public.get_my_job_tracker(uuid),
  public.upsert_stock_item(text, text, numeric, boolean, uuid, text),
  public.record_stock_movement(uuid, text, numeric, uuid, uuid, text),
  public.mark_notification_read(uuid),
  public.process_due_reminders(),
  public.get_owner_report(date, date),
  public.get_cashier_daily_summary(date)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_available_slots(date, uuid, uuid[], integer) TO anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.update_my_profile(text, text, text, text),
  public.save_customer_vehicle(text, text, uuid, uuid, uuid),
  public.deactivate_vehicle(uuid, text),
  public.register_walkin_customer(text, text, text),
  public.link_customer_account(uuid, uuid, text),
  public.upsert_shop_settings(text, integer, integer, integer, integer, text),
  public.upsert_operating_hours(jsonb, text),
  public.upsert_bay(text, boolean, uuid, text),
  public.upsert_vehicle_type(text, boolean, uuid, text),
  public.upsert_service(text, text, text, boolean, jsonb, uuid, text),
  public.upsert_payment_method(text, boolean, uuid, text),
  public.create_booking(uuid, uuid[], timestamptz, uuid, uuid),
  public.reschedule_booking(uuid, timestamptz, integer, text),
  public.cancel_booking(uuid, integer, text),
  public.mark_booking_no_show(uuid, integer, text),
  public.lookup_booking_for_checkin(uuid, text),
  public.checkin_booking(uuid, uuid, text),
  public.get_walkin_bay_gaps(uuid, uuid[], timestamptz),
  public.create_walkin_job(uuid, uuid, uuid[], uuid, uuid, timestamptz),
  public.assign_job(uuid, uuid, uuid, text),
  public.advance_job_status(uuid, text),
  public.record_payment(uuid, uuid, numeric, uuid, text),
  public.complete_job(uuid, boolean),
  public.submit_staff_rating(uuid, smallint, text),
  public.get_my_job_tracker(uuid),
  public.upsert_stock_item(text, text, numeric, boolean, uuid, text),
  public.record_stock_movement(uuid, text, numeric, uuid, uuid, text),
  public.mark_notification_read(uuid),
  public.get_owner_report(date, date),
  public.get_cashier_daily_summary(date)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.process_due_reminders() TO service_role;
