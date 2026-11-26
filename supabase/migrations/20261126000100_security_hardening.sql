-- SukiWash Migration 5: Security Hardening for RPC Boundaries
-- Fixes:
--   1. Internal active-assignment helper (_attendant_has_active_job, revoked from client roles) used by record_stock_movement.
--   2. attendant_has_job & attendant_has_vehicle: require asn.released_at IS NULL so released attendants lose RLS read access.
--   3. record_stock_movement: require active assignment and active job status for attendant usage;
--      scope idempotency replay to caller (or owner) with payload validation and uniform response fields.
--   4. create_booking, checkin_booking, create_walkin_job, record_payment: enforce IDEMPOTENCY_MISMATCH payload validation
--      (and caller ownership on create_booking) with consistent replay return fields.
--   5. save_customer_vehicle: restrict cross-customer duplicate_plate_warning to staff (cashier/owner) only.

CREATE OR REPLACE FUNCTION public._attendant_has_active_job(
  p_job_id uuid,
  p_attendant_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.assignments asn
    JOIN public.jobs j ON j.job_id = asn.job_id
    WHERE asn.job_id = p_job_id
      AND asn.attendant_id = p_attendant_id
      AND asn.released_at IS NULL
      AND j.status IN ('waiting', 'in_progress', 'ready_for_pickup')
  );
$$;

REVOKE ALL ON FUNCTION public._attendant_has_active_job(uuid, uuid) FROM PUBLIC, anon, authenticated;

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
      AND asn.released_at IS NULL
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
      AND asn.released_at IS NULL
      AND a.is_active = true
      AND a.role = 'attendant'
  );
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

  IF v_actor.role IN ('cashier', 'owner') THEN
    SELECT EXISTS (
      SELECT 1 FROM public.vehicles
      WHERE plate_number = v_plate
        AND customer_id <> v_vehicle.customer_id
        AND is_active = true
    ) INTO v_dup_warning;
  END IF;

  RETURN jsonb_build_object(
    'vehicle', to_jsonb(v_vehicle),
    'duplicate_plate_warning', v_dup_warning
  );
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

  -- Idempotency check scoped to caller ownership
  SELECT * INTO v_existing FROM public.bookings WHERE request_key = p_request_key;
  IF FOUND THEN
    IF v_actor.role = 'customer'
       AND v_existing.created_by <> v_actor.account_id
       AND v_existing.customer_id IS DISTINCT FROM public.current_customer_id() THEN
      RAISE EXCEPTION 'FORBIDDEN: request_key belongs to another account';
    END IF;

    SELECT ARRAY(SELECT service_id FROM public.booking_lines WHERE booking_id = v_existing.booking_id ORDER BY service_id)
    INTO v_existing_services;
    SELECT ARRAY(SELECT DISTINCT x FROM unnest(p_service_ids) AS x ORDER BY x)
    INTO v_sorted_req_services;
    SELECT * INTO v_existing_alloc FROM public.bay_allocations WHERE booking_id = v_existing.booking_id;

    IF v_existing.vehicle_id IS DISTINCT FROM p_vehicle_id
       OR v_existing_alloc.starts_at IS DISTINCT FROM p_starts_at
       OR v_existing_services IS DISTINCT FROM v_sorted_req_services THEN
      RAISE EXCEPTION 'IDEMPOTENCY_MISMATCH: request_key already used with a different booking payload';
    END IF;

    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'booking', to_jsonb(v_existing),
      'allocation', to_jsonb(v_existing_alloc),
      'bay_id', v_existing_alloc.bay_id,
      'starts_at', v_existing_alloc.starts_at,
      'ends_at', v_existing_alloc.ends_at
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
    IF v_actor.role <> 'owner' AND v_existing.recorded_by <> v_actor.account_id THEN
      RAISE EXCEPTION 'FORBIDDEN: request_key belongs to another account';
    END IF;
    IF v_existing.item_id IS DISTINCT FROM p_item_id
       OR v_existing.kind IS DISTINCT FROM p_kind
       OR v_existing.quantity IS DISTINCT FROM p_quantity
       OR v_existing.job_id IS DISTINCT FROM p_job_id THEN
      RAISE EXCEPTION 'IDEMPOTENCY_MISMATCH: request_key already used with a different movement payload';
    END IF;

    SELECT * INTO v_item FROM public.stock_items WHERE item_id = v_existing.item_id;
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'movement', to_jsonb(v_existing),
      'on_hand', v_item.on_hand,
      'reorder_level', v_item.reorder_level,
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
    IF p_job_id IS NULL OR NOT public._attendant_has_active_job(p_job_id, v_actor.account_id) THEN
      RAISE EXCEPTION 'FORBIDDEN: usage must link to an active job currently assigned to you';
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
  v_existing_services uuid[];
  v_sorted_req_services uuid[];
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
    SELECT ARRAY(SELECT service_id FROM public.job_lines WHERE job_id = v_existing.job_id ORDER BY service_id)
    INTO v_existing_services;
    SELECT ARRAY(SELECT DISTINCT x FROM unnest(p_service_ids) AS x ORDER BY x)
    INTO v_sorted_req_services;

    IF v_existing.customer_id IS DISTINCT FROM p_customer_id
       OR v_existing.vehicle_id IS DISTINCT FROM p_vehicle_id
       OR v_existing_services IS DISTINCT FROM v_sorted_req_services THEN
      RAISE EXCEPTION 'IDEMPOTENCY_MISMATCH: request_key already used with a different walk-in job payload';
    END IF;

    SELECT * INTO v_existing_alloc FROM public.bay_allocations WHERE walkin_job_id = v_existing.job_id;
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'job', to_jsonb(v_existing),
      'allocation', to_jsonb(v_existing_alloc),
      'bay_id', v_existing_alloc.bay_id,
      'starts_at', v_existing_alloc.starts_at,
      'ends_at', v_existing_alloc.ends_at
    );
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
    IF v_existing_payment.job_id IS DISTINCT FROM p_job_id
       OR v_existing_payment.method_id IS DISTINCT FROM p_method_id
       OR v_existing_payment.amount IS DISTINCT FROM p_amount THEN
      RAISE EXCEPTION 'IDEMPOTENCY_MISMATCH: request_key already used with a different payment payload';
    END IF;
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

  SELECT * INTO v_existing_job FROM public.jobs WHERE request_key = p_request_key;
  IF FOUND THEN
    IF v_existing_job.booking_id IS DISTINCT FROM v_booking.booking_id THEN
      RAISE EXCEPTION 'IDEMPOTENCY_MISMATCH: request_key already used with a different booking check-in or walk-in job';
    END IF;
    RETURN jsonb_build_object('duplicate', true, 'job', to_jsonb(v_existing_job));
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
