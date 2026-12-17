-- 1. Favorite attendants table & booking preferred_attendant_id
CREATE TABLE IF NOT EXISTS public.customer_favorite_attendants (
  customer_id uuid NOT NULL REFERENCES public.customers(customer_id) ON DELETE CASCADE,
  attendant_id uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, attendant_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_fav_attendants_attendant
  ON public.customer_favorite_attendants (attendant_id);

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS preferred_attendant_id uuid REFERENCES public.accounts(account_id) ON DELETE SET NULL;

ALTER TABLE public.customer_favorite_attendants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fav_attendants_select_own ON public.customer_favorite_attendants;
CREATE POLICY fav_attendants_select_own
  ON public.customer_favorite_attendants
  FOR SELECT
  TO authenticated
  USING (
    customer_id = public.current_customer_id()
    OR public.is_active_role('owner', 'cashier')
  );

DROP POLICY IF EXISTS fav_attendants_insert_own ON public.customer_favorite_attendants;
CREATE POLICY fav_attendants_insert_own
  ON public.customer_favorite_attendants
  FOR INSERT
  TO authenticated
  WITH CHECK (customer_id = public.current_customer_id());

DROP POLICY IF EXISTS fav_attendants_delete_own ON public.customer_favorite_attendants;
CREATE POLICY fav_attendants_delete_own
  ON public.customer_favorite_attendants
  FOR DELETE
  TO authenticated
  USING (customer_id = public.current_customer_id());

GRANT SELECT, INSERT, DELETE ON public.customer_favorite_attendants TO authenticated;
GRANT ALL ON public.customer_favorite_attendants TO service_role;

-- 2. Plate normalization & 1-a-day per plate guard
CREATE OR REPLACE FUNCTION public._normalize_plate(p_plate text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT upper(regexp_replace(btrim(COALESCE(p_plate, '')), '[^A-Za-z0-9]', '', 'g'));
$$;

CREATE OR REPLACE FUNCTION public._assert_plate_daily_limit(
  p_vehicle_id uuid,
  p_starts_at timestamptz,
  p_timezone text DEFAULT 'Asia/Manila',
  p_exclude_booking_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_plate text;
  v_norm_plate text;
  v_day date;
  v_conflict boolean;
BEGIN
  SELECT plate_number INTO v_plate
  FROM public.vehicles
  WHERE vehicle_id = p_vehicle_id;

  IF v_plate IS NULL THEN
    RETURN;
  END IF;

  v_norm_plate := public._normalize_plate(v_plate);
  v_day := (p_starts_at AT TIME ZONE COALESCE(NULLIF(p_timezone, ''), 'Asia/Manila'))::date;

  PERFORM pg_advisory_xact_lock(hashtext('plate_day:' || v_norm_plate || ':' || v_day::text));

  SELECT EXISTS (
    SELECT 1
    FROM public.bookings b
    JOIN public.vehicles v ON v.vehicle_id = b.vehicle_id
    JOIN public.bay_allocations ba ON ba.booking_id = b.booking_id AND ba.is_active = true
    WHERE public._normalize_plate(v.plate_number) = v_norm_plate
      AND b.status NOT IN ('cancelled', 'no_show')
      AND (p_exclude_booking_id IS NULL OR b.booking_id <> p_exclude_booking_id)
      AND (ba.starts_at AT TIME ZONE COALESCE(NULLIF(p_timezone, ''), 'Asia/Manila'))::date = v_day
  ) OR EXISTS (
    SELECT 1
    FROM public.jobs j
    JOIN public.vehicles v ON v.vehicle_id = j.vehicle_id
    WHERE public._normalize_plate(v.plate_number) = v_norm_plate
      AND j.booking_id IS NULL
      AND j.status <> 'cancelled'
      AND (j.arrived_at AT TIME ZONE COALESCE(NULLIF(p_timezone, ''), 'Asia/Manila'))::date = v_day
  ) INTO v_conflict;

  IF v_conflict THEN
    RAISE EXCEPTION 'PLATE_DAILY_LIMIT_REACHED: Only 1 wash per day is allowed for plate %.', v_plate;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._assert_plate_daily_limit(uuid, timestamptz, text, uuid) FROM PUBLIC, anon, authenticated;

-- 3. Customer-facing Favorites Attendant RPCs
CREATE OR REPLACE FUNCTION public.list_bookable_attendants()
RETURNS TABLE (
  account_id uuid,
  display_name varchar,
  is_favorite boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cust_id uuid;
BEGIN
  PERFORM public._require_actor('customer', 'cashier', 'owner');
  v_cust_id := public.current_customer_id();

  RETURN QUERY
  SELECT
    a.account_id,
    a.display_name,
    EXISTS (
      SELECT 1
      FROM public.customer_favorite_attendants f
      WHERE f.customer_id = v_cust_id
        AND f.attendant_id = a.account_id
    ) AS is_favorite
  FROM public.accounts a
  WHERE a.role = 'attendant'
    AND a.is_active = true
  ORDER BY is_favorite DESC, a.display_name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_bookable_attendants() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_bookable_attendants() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.toggle_favorite_attendant(p_attendant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_cust_id uuid;
  v_att_ok boolean;
  v_existed boolean;
BEGIN
  v_actor := public._require_actor('customer');
  v_cust_id := public.current_customer_id();
  IF v_cust_id IS NULL THEN
    RAISE EXCEPTION 'CUSTOMER_PROFILE_NOT_FOUND';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.accounts
    WHERE account_id = p_attendant_id
      AND role = 'attendant'
      AND is_active = true
  ) INTO v_att_ok;

  IF NOT v_att_ok THEN
    RAISE EXCEPTION 'INVALID_ATTENDANT: selected attendant is not active';
  END IF;

  DELETE FROM public.customer_favorite_attendants
  WHERE customer_id = v_cust_id AND attendant_id = p_attendant_id;

  GET DIAGNOSTICS v_existed = ROW_COUNT;

  IF NOT v_existed THEN
    INSERT INTO public.customer_favorite_attendants (customer_id, attendant_id)
    VALUES (v_cust_id, p_attendant_id)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'attendant_id', p_attendant_id,
    'is_favorite', NOT v_existed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_favorite_attendant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_favorite_attendant(uuid) TO authenticated, service_role;

-- 4. Update create_booking
DROP FUNCTION IF EXISTS public.create_booking(uuid, uuid[], timestamptz, uuid, uuid);

CREATE OR REPLACE FUNCTION public.create_booking(
  p_vehicle_id uuid,
  p_service_ids uuid[],
  p_starts_at timestamptz,
  p_request_key uuid,
  p_customer_id uuid DEFAULT NULL,
  p_preferred_attendant_id uuid DEFAULT NULL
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
  v_pref_att_ok boolean;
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

  IF p_preferred_attendant_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.accounts
      WHERE account_id = p_preferred_attendant_id
        AND role = 'attendant'
        AND is_active = true
    ) INTO v_pref_att_ok;
    IF NOT v_pref_att_ok THEN
      RAISE EXCEPTION 'INVALID_ATTENDANT: preferred attendant is not active';
    END IF;
  END IF;

  IF p_starts_at IS NULL OR p_starts_at <= now() THEN
    RAISE EXCEPTION 'INVALID_SLOT_TIME: booking start time must be in the future';
  END IF;
  IF EXTRACT(SECOND FROM p_starts_at) <> 0 THEN
    RAISE EXCEPTION 'INVALID_SLOT_TIME: start time must align to whole minutes';
  END IF;

  PERFORM public._assert_plate_daily_limit(v_vehicle.vehicle_id, p_starts_at, v_settings.timezone, NULL);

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
    customer_id, vehicle_id, booking_code, status, request_key, version, created_by, preferred_attendant_id
  )
  VALUES (
    v_vehicle.customer_id, v_vehicle.vehicle_id, v_booking_code, 'confirmed', p_request_key, 1, v_actor.account_id, p_preferred_attendant_id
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
      'total_price', v_price,
      'preferred_attendant_id', p_preferred_attendant_id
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

REVOKE ALL ON FUNCTION public.create_booking(uuid, uuid[], timestamptz, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_booking(uuid, uuid[], timestamptz, uuid, uuid, uuid) TO authenticated, service_role;

-- 5. Update reschedule_booking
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
    IF now() > v_alloc.starts_at - make_interval(mins => v_settings.cancel_cutoff_minutes) THEN
      v_reason := public._assert_nonblank(p_reason, 'REASON_REQUIRED_PAST_CUTOFF');
    ELSE
      v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
    END IF;
  END IF;

  IF p_new_starts_at IS NULL OR p_new_starts_at <= now() THEN
    RAISE EXCEPTION 'INVALID_SLOT_TIME: replacement slot must be in the future';
  END IF;

  PERFORM public._assert_plate_daily_limit(v_booking.vehicle_id, p_new_starts_at, v_settings.timezone, v_booking.booking_id);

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
        'Booking %s rescheduled to %s.',
        v_booking.booking_code,
        to_char(v_local_start, 'Mon DD, YYYY HH12:MI AM')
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

-- 6. Update create_walkin_job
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

  PERFORM public._assert_plate_daily_limit(v_vehicle.vehicle_id, p_starts_at, v_settings.timezone, NULL);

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
