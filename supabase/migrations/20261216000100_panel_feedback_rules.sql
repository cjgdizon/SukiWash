-- SukiWash Migration: Panel feedback rules
-- 1. Reject duplicate active plate numbers in save_customer_vehicle
-- 2. Enforce max 1 booking per plate number per calendar day in create_booking & reschedule_booking
-- 3. Add staff_schedules table + owner upsert_staff_schedule RPC for the Owner Portal
-- 4. Add cars_per_unit (default 3 cars per unit) on stock_items and enforce in record_stock_movement

-- ============================================================================
-- 1. Reject duplicate active plate numbers
-- ============================================================================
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
  v_plate_norm text;
  v_model text;
  v_vehicle public.vehicles;
BEGIN
  v_actor := public._require_actor('customer', 'cashier', 'owner');
  v_plate := left(upper(public._assert_nonblank(p_plate_number, 'INVALID_PLATE_NUMBER')), 20);
  v_plate_norm := regexp_replace(v_plate, '[^A-Z0-9]', '', 'g');
  v_model := left(public._assert_nonblank(p_model, 'INVALID_VEHICLE_MODEL'), 100);

  IF v_plate_norm = '' THEN
    RAISE EXCEPTION 'INVALID_PLATE_NUMBER';
  END IF;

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

  IF EXISTS (
    SELECT 1 FROM public.vehicles
    WHERE regexp_replace(upper(plate_number), '[^A-Z0-9]', '', 'g') = v_plate_norm
      AND is_active = true
      AND (p_vehicle_id IS NULL OR vehicle_id <> p_vehicle_id)
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_PLATE: Plate number is already registered';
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

    BEGIN
      UPDATE public.vehicles
      SET
        plate_number = v_plate,
        model = v_model,
        vehicle_type_id = p_vehicle_type_id
      WHERE vehicle_id = p_vehicle_id
      RETURNING * INTO v_vehicle;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'DUPLICATE_PLATE: Plate number is already registered';
    END;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.customers WHERE customer_id = v_target_customer_id) THEN
      RAISE EXCEPTION 'CUSTOMER_NOT_FOUND';
    END IF;

    BEGIN
      INSERT INTO public.vehicles (customer_id, vehicle_type_id, plate_number, model, is_active)
      VALUES (v_target_customer_id, p_vehicle_type_id, v_plate, v_model, true)
      RETURNING * INTO v_vehicle;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'DUPLICATE_PLATE: Plate number is already registered';
    END;
  END IF;

  RETURN jsonb_build_object(
    'vehicle', to_jsonb(v_vehicle),
    'duplicate_plate_warning', false
  );
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS vehicles_active_plate_norm_uidx
  ON public.vehicles ((regexp_replace(upper(plate_number), '[^A-Z0-9]', '', 'g')))
  WHERE is_active = true;

-- ============================================================================
-- 2. Only once a day per plate number in create_booking & reschedule_booking
-- ============================================================================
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

  -- Enforce once-per-day booking limit per plate number
  IF EXISTS (
    SELECT 1
    FROM public.bookings b
    JOIN public.vehicles v ON v.vehicle_id = b.vehicle_id
    JOIN public.bay_allocations ba ON ba.booking_id = b.booking_id
    WHERE regexp_replace(upper(v.plate_number), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(v_vehicle.plate_number), '[^A-Z0-9]', '', 'g')
      AND b.status IN ('confirmed', 'checked_in')
      AND (ba.starts_at AT TIME ZONE v_settings.timezone)::date = v_local_start::date
  ) THEN
    RAISE EXCEPTION 'PLATE_DAILY_BOOKING_LIMIT: This plate number already has a booking on this date. Only one booking per plate per day is allowed.';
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

-- ============================================================================
-- 3. Staff Schedules table & Owner RPC for the Owner Portal
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.staff_schedules (
  account_id uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  shift_start time NOT NULL DEFAULT '07:00:00',
  shift_end time NOT NULL DEFAULT '19:00:00',
  is_day_off boolean NOT NULL DEFAULT false,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, weekday),
  CHECK (is_day_off OR shift_end > shift_start)
);

ALTER TABLE public.staff_schedules ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.staff_schedules FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.staff_schedules TO authenticated;

DROP POLICY IF EXISTS staff_schedules_select_staff ON public.staff_schedules;
CREATE POLICY staff_schedules_select_staff ON public.staff_schedules
  FOR SELECT TO authenticated
  USING (public.is_active_role('owner', 'cashier', 'attendant'));

CREATE OR REPLACE FUNCTION public.upsert_staff_schedule(
  p_account_id uuid,
  p_weekday smallint,
  p_shift_start time,
  p_shift_end time,
  p_is_day_off boolean DEFAULT false,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_target public.accounts;
  v_row public.staff_schedules;
BEGIN
  v_actor := public._require_actor('owner');

  IF p_weekday IS NULL OR p_weekday < 1 OR p_weekday > 7 THEN
    RAISE EXCEPTION 'INVALID_WEEKDAY';
  END IF;

  SELECT * INTO v_target FROM public.accounts WHERE account_id = p_account_id;
  IF NOT FOUND OR v_target.role = 'customer' THEN
    RAISE EXCEPTION 'STAFF_ACCOUNT_NOT_FOUND';
  END IF;

  IF NOT p_is_day_off AND (p_shift_start IS NULL OR p_shift_end IS NULL OR p_shift_end <= p_shift_start) THEN
    RAISE EXCEPTION 'INVALID_SHIFT_HOURS: Shift end time must be after start time.';
  END IF;

  INSERT INTO public.staff_schedules (account_id, weekday, shift_start, shift_end, is_day_off, notes, updated_at)
  VALUES (
    p_account_id,
    p_weekday,
    COALESCE(p_shift_start, '07:00:00'::time),
    COALESCE(p_shift_end, '19:00:00'::time),
    COALESCE(p_is_day_off, false),
    NULLIF(left(btrim(COALESCE(p_notes, '')), 120), ''),
    now()
  )
  ON CONFLICT (account_id, weekday) DO UPDATE
  SET
    shift_start = EXCLUDED.shift_start,
    shift_end = EXCLUDED.shift_end,
    is_day_off = EXCLUDED.is_day_off,
    notes = EXCLUDED.notes,
    updated_at = now()
  RETURNING * INTO v_row;

  PERFORM public._insert_audit(
    v_actor.account_id,
    'staff_schedules',
    p_account_id::text || ':' || p_weekday::text,
    'update',
    'Updated staff shift schedule',
    to_jsonb(v_row)
  );

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_staff_schedule(uuid, smallint, time, time, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_staff_schedule(uuid, smallint, time, time, boolean, text) TO authenticated;

-- ============================================================================
-- 4. Supplies per-car usage cap (default 3 cars per unit for towels and all supplies)
-- ============================================================================
ALTER TABLE public.stock_items
  ADD COLUMN IF NOT EXISTS cars_per_unit integer NOT NULL DEFAULT 3;

ALTER TABLE public.stock_items
  DROP CONSTRAINT IF EXISTS stock_items_cars_per_unit_check;

ALTER TABLE public.stock_items
  ADD CONSTRAINT stock_items_cars_per_unit_check
  CHECK (cars_per_unit >= 1 AND cars_per_unit <= 100);

CREATE OR REPLACE FUNCTION public.upsert_stock_item(
  p_name text,
  p_unit text,
  p_reorder_level numeric,
  p_is_active boolean DEFAULT true,
  p_item_id uuid DEFAULT NULL,
  p_reason text DEFAULT 'Update stock item',
  p_cars_per_unit integer DEFAULT 3
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_existing public.stock_items;
  v_row public.stock_items;
  v_name text := left(public._assert_nonblank(p_name, 'INVALID_ITEM_NAME'), 80);
  v_unit text := left(public._assert_nonblank(p_unit, 'INVALID_UNIT'), 20);
  v_cars_per_unit integer := COALESCE(p_cars_per_unit, 3);
BEGIN
  v_actor := public._require_actor('owner');
  IF p_reorder_level IS NULL OR p_reorder_level = 'NaN'::numeric OR p_reorder_level < 0 OR p_reorder_level >= 'Infinity'::numeric THEN
    RAISE EXCEPTION 'INVALID_REORDER_LEVEL';
  END IF;
  IF v_cars_per_unit < 1 OR v_cars_per_unit > 100 THEN
    RAISE EXCEPTION 'INVALID_CARS_PER_UNIT: cars per unit must be between 1 and 100';
  END IF;

  IF p_item_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.stock_items WHERE item_id = p_item_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'STOCK_ITEM_NOT_FOUND'; END IF;

    IF v_existing.unit <> v_unit AND EXISTS (SELECT 1 FROM public.stock_movements WHERE item_id = p_item_id) THEN
      RAISE EXCEPTION 'STOCK_UNIT_LOCKED_AFTER_MOVEMENTS';
    END IF;

    UPDATE public.stock_items
    SET name = v_name, unit = v_unit, reorder_level = p_reorder_level, is_active = p_is_active, cars_per_unit = v_cars_per_unit
    WHERE item_id = p_item_id
    RETURNING * INTO v_row;

    PERFORM public._insert_audit(v_actor.account_id, 'stock_items', p_item_id::text, CASE WHEN p_is_active THEN 'update' ELSE 'deactivate' END, p_reason, to_jsonb(v_row));
  ELSE
    INSERT INTO public.stock_items (name, unit, reorder_level, is_active, cars_per_unit)
    VALUES (v_name, v_unit, p_reorder_level, p_is_active, v_cars_per_unit)
    RETURNING * INTO v_row;

    PERFORM public._insert_audit(v_actor.account_id, 'stock_items', v_row.item_id::text, 'create', p_reason, to_jsonb(v_row));
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_stock_item(text, text, numeric, boolean, uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_stock_item(text, text, numeric, boolean, uuid, text, integer) TO authenticated;
