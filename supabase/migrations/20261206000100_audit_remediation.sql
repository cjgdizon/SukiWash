-- SukiWash Migration 9: Security Audit Remediation
-- Fixes:
--   1. public.events RLS filtering (hide payment_recorded from attendants, reassigned from customers/attendants)
--   2. deactivate_vehicle NULL-safe ownership check (IS DISTINCT FROM)
--   3. record_stock_movement NaN / Infinity numeric guard
--   4. get_available_slots step & service-array bounds against anon query amplification
--   5. create_booking per-customer active/overlapping booking caps
--   6. cancel_booking customer-controlled reason omission from notification messages

-- 1. Filter sensitive event types in public.events RLS
DROP POLICY IF EXISTS events_select_own ON public.events;
CREATE POLICY events_select_own ON public.events
  FOR SELECT TO authenticated
  USING (
    event_type <> 'reassigned'
    AND (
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
    )
  );

DROP POLICY IF EXISTS events_select_attendant ON public.events;
CREATE POLICY events_select_attendant ON public.events
  FOR SELECT TO authenticated
  USING (
    job_id IS NOT NULL
    AND event_type NOT IN ('payment_recorded', 'reassigned')
    AND public.attendant_has_job(job_id)
  );

-- 2. NULL-safe customer ownership check in deactivate_vehicle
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

  IF v_actor.role = 'customer' AND v_vehicle.customer_id IS DISTINCT FROM public.current_customer_id() THEN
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

-- 3. Reject NaN and Infinity in record_stock_movement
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
  v_job public.jobs;
  v_delta numeric(12,3);
  v_new_balance numeric(12,3);
  v_movement public.stock_movements;
  v_reason text;
BEGIN
  v_actor := public._require_actor('owner', 'cashier', 'attendant');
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
  IF p_quantity IS NULL
     OR p_quantity = 'NaN'::numeric
     OR p_quantity <= 0
     OR p_quantity >= 'Infinity'::numeric THEN
    RAISE EXCEPTION 'INVALID_QUANTITY: quantity must be a finite positive number';
  END IF;

  IF v_actor.role = 'attendant' THEN
    IF p_kind <> 'usage' THEN
      RAISE EXCEPTION 'FORBIDDEN: attendants can only record wash usage movements';
    END IF;
    IF p_job_id IS NULL OR NOT public._attendant_has_active_job(p_job_id, v_actor.account_id) THEN
      RAISE EXCEPTION 'FORBIDDEN: usage must link to an active job currently assigned to you';
    END IF;
  END IF;

  IF v_actor.role = 'cashier' THEN
    IF p_kind <> 'usage' THEN
      RAISE EXCEPTION 'FORBIDDEN: cashiers can only record wash usage movements';
    END IF;
    IF p_job_id IS NULL THEN
      RAISE EXCEPTION 'JOB_ID_REQUIRED_FOR_USAGE';
    END IF;
    SELECT * INTO v_job FROM public.jobs WHERE job_id = p_job_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'JOB_NOT_FOUND';
    END IF;
    IF v_job.status = 'completed' THEN
      RAISE EXCEPTION 'FORBIDDEN: cannot log supply usage after vehicle release';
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

-- 4. Bound slot step & service array length in get_available_slots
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
  IF p_slot_step_minutes IS NULL OR p_slot_step_minutes < 15 OR p_slot_step_minutes > 240 THEN
    RAISE EXCEPTION 'INVALID_SLOT_STEP';
  END IF;
  IF COALESCE(array_length(p_service_ids, 1), 0) < 1 OR array_length(p_service_ids, 1) > 20 THEN
    RAISE EXCEPTION 'INVALID_SERVICE_LIST';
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

-- 5. Per-customer active & overlapping booking limits + whole-minute alignment in create_booking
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
  v_active_count integer;
  v_overlap_count integer;
BEGIN
  v_actor := public._require_actor('customer', 'cashier');
  IF p_request_key IS NULL THEN
    RAISE EXCEPTION 'REQUEST_KEY_REQUIRED';
  END IF;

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

  SELECT * INTO v_customer FROM public.customers WHERE customer_id = v_vehicle.customer_id FOR UPDATE;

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
  IF EXTRACT(SECOND FROM p_starts_at) <> 0 THEN
    RAISE EXCEPTION 'INVALID_SLOT_TIME: start time must align to whole minutes';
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

  IF v_actor.role = 'customer' THEN
    SELECT COUNT(*)::integer INTO v_active_count
    FROM public.bookings b
    WHERE b.customer_id = v_customer.customer_id
      AND b.status = 'confirmed';
    IF v_active_count >= 3 THEN
      RAISE EXCEPTION 'BOOKING_LIMIT_EXCEEDED: maximum of 3 active bookings allowed';
    END IF;

    SELECT COUNT(*)::integer INTO v_overlap_count
    FROM public.bookings b
    JOIN public.bay_allocations ba ON ba.booking_id = b.booking_id AND ba.is_active = true
    WHERE b.customer_id = v_customer.customer_id
      AND b.status = 'confirmed'
      AND tstzrange(ba.starts_at, ba.ends_at, '[)') && tstzrange(p_starts_at, v_ends_at, '[)');
    IF v_overlap_count >= 2 THEN
      RAISE EXCEPTION 'CONCURRENT_BOOKING_LIMIT_EXCEEDED: too many overlapping bookings for this slot';
    END IF;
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

-- 6. Prevent customer-controlled p_reason from being relayed into cancel_booking notifications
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
  v_notice_msg text;
  v_event_id uuid;
  v_notification_id uuid := NULL;
BEGIN
  v_actor := public._require_actor('customer', 'cashier');
  v_reason := left(public._assert_nonblank(p_reason, 'REASON_REQUIRED'), 300);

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
    v_notice_msg := CASE
      WHEN v_actor.role = 'customer' THEN format('Booking %s has been cancelled by customer.', v_booking.booking_code)
      ELSE format('Booking %s has been cancelled. Reason: %s', v_booking.booking_code, v_reason)
    END;
    INSERT INTO public.notifications (event_id, recipient_id, type, message)
    VALUES (
      v_event_id,
      v_customer.account_id,
      'booking_change',
      v_notice_msg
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

-- 7. Single-query pending notification sweep for notify-dispatch (eliminates top-50 starvation)
CREATE OR REPLACE FUNCTION public.get_pending_dispatch_notifications(
  p_limit integer DEFAULT 10,
  p_cutoff timestamptz DEFAULT (now() - interval '7 days')
)
RETURNS TABLE (
  notification_id uuid,
  event_id uuid,
  recipient_id uuid,
  type varchar(30),
  message text,
  event_type varchar(40),
  booking_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    n.notification_id,
    n.event_id,
    n.recipient_id,
    n.type,
    n.message,
    e.event_type,
    e.booking_id
  FROM public.notifications n
  JOIN public.events e ON e.event_id = n.event_id
  WHERE n.created_at >= p_cutoff
    AND (
      NOT EXISTS (
        SELECT 1 FROM public.notification_deliveries nd
        WHERE nd.event_id = n.event_id AND nd.channel = 'email'
      )
      OR (
        e.event_type IN ('confirmed', 'rescheduled', 'cancelled', 'ready_for_pickup')
        AND NOT EXISTS (
          SELECT 1 FROM public.notification_deliveries nd
          WHERE nd.event_id = n.event_id AND nd.channel = 'sms'
        )
      )
    )
  ORDER BY n.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 50));
$$;

REVOKE ALL ON FUNCTION public.get_pending_dispatch_notifications(integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_pending_dispatch_notifications(integer, timestamptz) TO service_role;
