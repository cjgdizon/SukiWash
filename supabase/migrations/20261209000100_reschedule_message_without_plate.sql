-- The plate is customer-chosen free text and this message goes out by SMS, so keep it out of the body.
-- Body is reschedule_booking from 20261125000300 minus the plate; CREATE OR REPLACE keeps its grants.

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
