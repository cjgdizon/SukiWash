-- SukiWash Migration 1: Core 25-Table 3NF Schema, Constraints, Indexes, and Integrity Triggers
-- Strictly schema-only: no business rows (prices, hours, bays, settings) are seeded here.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE SEQUENCE IF NOT EXISTS public.receipt_number_seq START 1;

-- 1. accounts (4.1)
CREATE TABLE public.accounts (
  account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  display_name varchar(120) NOT NULL CHECK (btrim(display_name) <> ''),
  role varchar(12) NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'owner', 'cashier', 'attendant')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. customers (4.2)
CREATE TABLE public.customers (
  customer_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid UNIQUE REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  full_name varchar(120) NOT NULL CHECK (btrim(full_name) <> ''),
  phone varchar(30) CHECK (phone IS NULL OR btrim(phone) <> ''),
  email varchar(254) CHECK (email IS NULL OR btrim(email) <> ''),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. vehicle_types (4.3)
CREATE TABLE public.vehicle_types (
  vehicle_type_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(60) NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  is_active boolean NOT NULL DEFAULT true
);

-- 4. vehicles (4.4)
CREATE TABLE public.vehicles (
  vehicle_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  vehicle_type_id uuid NOT NULL REFERENCES public.vehicle_types(vehicle_type_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  plate_number varchar(20) NOT NULL CHECK (btrim(plate_number) <> '' AND plate_number = upper(btrim(plate_number))),
  model varchar(100) NOT NULL CHECK (btrim(model) <> ''),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (customer_id, plate_number),
  UNIQUE (vehicle_id, customer_id)
);

-- 5. services (4.5)
CREATE TABLE public.services (
  service_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(100) NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  kind varchar(10) NOT NULL CHECK (kind IN ('package', 'addon')),
  inclusions text NOT NULL CHECK (btrim(inclusions) <> ''),
  is_active boolean NOT NULL DEFAULT true
);

-- 6. service_prices (4.6)
CREATE TABLE public.service_prices (
  service_id uuid NOT NULL REFERENCES public.services(service_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  vehicle_type_id uuid NOT NULL REFERENCES public.vehicle_types(vehicle_type_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  price numeric(12,2) NOT NULL CHECK (price >= 0),
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
  PRIMARY KEY (service_id, vehicle_type_id)
);

-- 7. shop_settings (4.7)
CREATE TABLE public.shop_settings (
  settings_id smallint PRIMARY KEY CHECK (settings_id = 1),
  timezone varchar(50) NOT NULL DEFAULT 'Asia/Manila' CHECK (btrim(timezone) <> ''),
  turnaround_minutes integer NOT NULL CHECK (turnaround_minutes >= 0),
  cancel_cutoff_minutes integer NOT NULL CHECK (cancel_cutoff_minutes >= 0),
  late_grace_minutes integer NOT NULL CHECK (late_grace_minutes >= 0),
  reminder_lead_minutes integer NOT NULL CHECK (reminder_lead_minutes >= 0)
);

-- 8. operating_hours (4.8)
CREATE TABLE public.operating_hours (
  weekday smallint PRIMARY KEY CHECK (weekday BETWEEN 1 AND 7),
  opens_at time,
  closes_at time,
  is_closed boolean NOT NULL DEFAULT false,
  CHECK (
    (is_closed AND opens_at IS NULL AND closes_at IS NULL)
    OR (NOT is_closed AND opens_at IS NOT NULL AND closes_at IS NOT NULL AND closes_at > opens_at)
  )
);

-- 9. bays (4.9)
CREATE TABLE public.bays (
  bay_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(40) NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  is_active boolean NOT NULL DEFAULT true
);

-- 10. bookings (4.10)
CREATE TABLE public.bookings (
  booking_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  vehicle_id uuid NOT NULL REFERENCES public.vehicles(vehicle_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  booking_code varchar(24) NOT NULL UNIQUE CHECK (btrim(booking_code) <> ''),
  qr_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  status varchar(14) NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'checked_in', 'cancelled', 'no_show')),
  request_key uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (vehicle_id, customer_id) REFERENCES public.vehicles(vehicle_id, customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE (booking_id, customer_id, vehicle_id)
);

-- 11. booking_lines (4.11)
CREATE TABLE public.booking_lines (
  booking_id uuid NOT NULL REFERENCES public.bookings(booking_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  service_id uuid NOT NULL REFERENCES public.services(service_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  service_name varchar(100) NOT NULL CHECK (btrim(service_name) <> ''),
  price numeric(12,2) NOT NULL CHECK (price >= 0),
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
  PRIMARY KEY (booking_id, service_id)
);

-- 12. jobs (4.12)
CREATE TABLE public.jobs (
  job_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid UNIQUE REFERENCES public.bookings(booking_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  customer_id uuid NOT NULL REFERENCES public.customers(customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  vehicle_id uuid NOT NULL REFERENCES public.vehicles(vehicle_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  status varchar(18) NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'in_progress', 'ready_for_pickup', 'completed')),
  arrived_at timestamptz NOT NULL DEFAULT now(),
  request_key uuid NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  handed_over_at timestamptz,
  handed_over_by uuid REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (vehicle_id, customer_id) REFERENCES public.vehicles(vehicle_id, customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (booking_id, customer_id, vehicle_id) REFERENCES public.bookings(booking_id, customer_id, vehicle_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((handed_over_at IS NULL) = (handed_over_by IS NULL)),
  CHECK (status <> 'completed' OR handed_over_at IS NOT NULL)
);

-- 13. job_lines (4.13)
CREATE TABLE public.job_lines (
  job_id uuid NOT NULL REFERENCES public.jobs(job_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  service_id uuid NOT NULL REFERENCES public.services(service_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  service_name varchar(100) NOT NULL CHECK (btrim(service_name) <> ''),
  price numeric(12,2) NOT NULL CHECK (price >= 0),
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
  PRIMARY KEY (job_id, service_id)
);

-- 14. bay_allocations (4.14)
CREATE TABLE public.bay_allocations (
  allocation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bay_id uuid NOT NULL REFERENCES public.bays(bay_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  booking_id uuid UNIQUE REFERENCES public.bookings(booking_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  walkin_job_id uuid UNIQUE REFERENCES public.jobs(job_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  CHECK ((booking_id IS NOT NULL) <> (walkin_job_id IS NOT NULL)),
  CHECK (ends_at > starts_at),
  CONSTRAINT ex_bay_allocations_no_overlap EXCLUDE USING gist (
    bay_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (is_active)
);

-- 15. assignments (4.15)
CREATE TABLE public.assignments (
  assignment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(job_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  attendant_id uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  assigned_by uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  reason text CHECK (reason IS NULL OR btrim(reason) <> ''),
  CHECK (released_at IS NULL OR released_at >= assigned_at)
);

CREATE UNIQUE INDEX uq_assignments_active_job ON public.assignments(job_id) WHERE released_at IS NULL;
CREATE UNIQUE INDEX uq_assignments_active_attendant ON public.assignments(attendant_id) WHERE released_at IS NULL;

-- 16. events (4.16)
CREATE TABLE public.events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid REFERENCES public.bookings(booking_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  job_id uuid REFERENCES public.jobs(job_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  event_type varchar(40) NOT NULL CHECK (
    event_type IN (
      'confirmed', 'rescheduled', 'cancelled', 'no_show', 'reminder',
      'checked_in', 'in_progress', 'ready_for_pickup', 'payment_recorded',
      'completed', 'reassigned'
    )
  ),
  actor_id uuid REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  event_key varchar(160) NOT NULL UNIQUE CHECK (btrim(event_key) <> ''),
  reason text CHECK (reason IS NULL OR btrim(reason) <> ''),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  CHECK ((booking_id IS NOT NULL) <> (job_id IS NOT NULL)),
  CHECK (event_type = 'reminder' OR actor_id IS NOT NULL),
  CHECK (event_type NOT IN ('cancelled', 'no_show', 'reassigned') OR (reason IS NOT NULL AND btrim(reason) <> ''))
);

-- 17. payment_methods (4.17)
CREATE TABLE public.payment_methods (
  method_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(40) NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  is_active boolean NOT NULL DEFAULT true
);

-- 18. payments (4.18)
CREATE TABLE public.payments (
  payment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL UNIQUE REFERENCES public.jobs(job_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  method_id uuid NOT NULL REFERENCES public.payment_methods(method_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  external_reference varchar(100) CHECK (external_reference IS NULL OR btrim(external_reference) <> ''),
  request_key uuid NOT NULL UNIQUE,
  recorded_by uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  paid_at timestamptz NOT NULL DEFAULT now()
);

-- 19. receipts (4.19)
CREATE TABLE public.receipts (
  receipt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL UNIQUE REFERENCES public.payments(payment_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  receipt_number varchar(30) NOT NULL UNIQUE CHECK (btrim(receipt_number) <> ''),
  issued_at timestamptz NOT NULL DEFAULT now()
);

-- 20. stock_items (4.20)
CREATE TABLE public.stock_items (
  item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(100) NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  unit varchar(20) NOT NULL CHECK (btrim(unit) <> ''),
  reorder_level numeric(12,3) NOT NULL CHECK (reorder_level >= 0),
  on_hand numeric(12,3) NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  is_active boolean NOT NULL DEFAULT true
);

-- 21. stock_movements (4.21)
CREATE TABLE public.stock_movements (
  movement_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.stock_items(item_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  job_id uuid REFERENCES public.jobs(job_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind varchar(12) NOT NULL CHECK (kind IN ('receipt', 'usage', 'adjust_in', 'adjust_out')),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  reason text CHECK (reason IS NULL OR btrim(reason) <> ''),
  request_key uuid NOT NULL UNIQUE,
  recorded_by uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'usage') = (job_id IS NOT NULL)),
  CHECK (kind NOT IN ('adjust_in', 'adjust_out') OR (reason IS NOT NULL AND btrim(reason) <> ''))
);

-- 22. notifications (4.22)
CREATE TABLE public.notifications (
  notification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  recipient_id uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  type varchar(20) NOT NULL CHECK (type IN ('confirmation', 'reminder', 'booking_change', 'ready_for_pickup', 'receipt')),
  message text NOT NULL CHECK (btrim(message) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE (event_id, recipient_id, type),
  CHECK (read_at IS NULL OR read_at >= created_at)
);

-- 23. audit_log (4.23)
CREATE TABLE public.audit_log (
  audit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  entity_table varchar(50) NOT NULL CHECK (
    entity_table IN (
      'accounts', 'customers', 'vehicles', 'vehicle_types', 'services',
      'service_prices', 'shop_settings', 'operating_hours', 'bays',
      'payment_methods', 'stock_items', 'bookings', 'jobs'
    )
  ),
  entity_key text NOT NULL CHECK (btrim(entity_key) <> ''),
  action varchar(20) NOT NULL CHECK (action IN ('create', 'update', 'deactivate', 'link_account')),
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  changed_at timestamptz NOT NULL DEFAULT now(),
  changes jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- 24. staff_ratings (4.24)
CREATE TABLE public.staff_ratings (
  rating_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL UNIQUE REFERENCES public.jobs(job_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  attendant_id uuid NOT NULL REFERENCES public.accounts(account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  customer_id uuid NOT NULL REFERENCES public.customers(customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text CHECK (comment IS NULL OR (btrim(comment) <> '' AND char_length(btrim(comment)) <= 500)),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 25. notification_deliveries (4.25)
CREATE TABLE public.notification_deliveries (
  delivery_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES public.notifications(notification_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  event_id uuid NOT NULL REFERENCES public.events(event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  channel varchar(10) NOT NULL CHECK (channel IN ('email', 'sms')),
  delivery_status varchar(10) NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending', 'sent', 'failed')),
  provider_message_id varchar(120) CHECK (provider_message_id IS NULL OR btrim(provider_message_id) <> ''),
  error_message text CHECK (error_message IS NULL OR btrim(error_message) <> ''),
  attempted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, channel)
);

-- Performance & query-path indexes (non-redundant with PK/UNIQUE leading columns)
CREATE INDEX idx_bookings_customer_created ON public.bookings(customer_id, created_at DESC);
CREATE INDEX idx_jobs_customer_arrived ON public.jobs(customer_id, arrived_at DESC);
CREATE INDEX idx_jobs_status_arrived ON public.jobs(status, arrived_at, job_id);
CREATE INDEX idx_assignments_attendant_assigned ON public.assignments(attendant_id, assigned_at DESC);
CREATE INDEX idx_events_job_occurred ON public.events(job_id, occurred_at) WHERE job_id IS NOT NULL;
CREATE INDEX idx_events_booking_occurred ON public.events(booking_id, occurred_at) WHERE booking_id IS NOT NULL;
CREATE INDEX idx_payments_paid_at ON public.payments(paid_at);
CREATE INDEX idx_stock_movements_item_created ON public.stock_movements(item_id, created_at DESC);
CREATE INDEX idx_stock_movements_job_id ON public.stock_movements(job_id) WHERE job_id IS NOT NULL;
CREATE INDEX idx_notifications_recipient_created ON public.notifications(recipient_id, created_at DESC);
CREATE INDEX idx_notifications_unread ON public.notifications(recipient_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX idx_notification_deliveries_notification ON public.notification_deliveries(notification_id);
CREATE INDEX idx_notification_deliveries_status_attempted ON public.notification_deliveries(delivery_status, attempted_at);
CREATE INDEX idx_staff_ratings_attendant_created ON public.staff_ratings(attendant_id, created_at DESC);
CREATE INDEX idx_bay_allocations_active_starts ON public.bay_allocations(starts_at) WHERE is_active;

-- Integrity triggers

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text;
  v_display_name text;
  v_phone text;
  v_skip_customer text;
BEGIN
  v_role := COALESCE(NULLIF(btrim(NEW.raw_app_meta_data->>'sukiwash_staff_role'), ''), 'customer');
  IF v_role NOT IN ('customer', 'owner', 'cashier', 'attendant') THEN
    v_role := 'customer';
  END IF;

  v_display_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(btrim(NEW.raw_user_meta_data->>'display_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'SukiWash User'
  );
  v_display_name := left(v_display_name, 120);

  INSERT INTO public.accounts (account_id, display_name, role, is_active)
  VALUES (NEW.id, v_display_name, v_role, true)
  ON CONFLICT (account_id) DO NOTHING;

  v_skip_customer := COALESCE(NEW.raw_app_meta_data->>'skip_customer_profile', 'false');
  IF v_role = 'customer' AND v_skip_customer <> 'true' THEN
    v_phone := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'phone', '')), '');
    INSERT INTO public.customers (account_id, full_name, phone, email)
    VALUES (
      NEW.id,
      v_display_name,
      CASE WHEN v_phone IS NOT NULL THEN left(v_phone, 30) ELSE NULL END,
      NULLIF(btrim(COALESCE(NEW.email, '')), '')
    )
    ON CONFLICT (account_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Ensure customers.account_id links only to a customer-role account
CREATE OR REPLACE FUNCTION public.trg_customers_account_role_check()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text;
BEGIN
  IF NEW.account_id IS NOT NULL THEN
    SELECT role INTO v_role FROM public.accounts WHERE account_id = NEW.account_id;
    IF v_role IS NULL OR v_role <> 'customer' THEN
      RAISE EXCEPTION 'CUSTOMER_ACCOUNT_ROLE_INVALID: linked account must have customer role';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER customers_account_role_check
  BEFORE INSERT OR UPDATE OF account_id ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.trg_customers_account_role_check();

-- Ensure bay_allocations.walkin_job_id only references a walk-in job (booking_id IS NULL)
CREATE OR REPLACE FUNCTION public.trg_bay_allocations_walkin_check()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking_id uuid;
BEGIN
  IF NEW.walkin_job_id IS NOT NULL THEN
    SELECT booking_id INTO v_booking_id FROM public.jobs WHERE job_id = NEW.walkin_job_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'JOB_NOT_FOUND';
    END IF;
    IF v_booking_id IS NOT NULL THEN
      RAISE EXCEPTION 'BOOKED_JOB_USES_BOOKING_ALLOCATION';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER bay_allocations_walkin_check
  BEFORE INSERT OR UPDATE OF walkin_job_id ON public.bay_allocations
  FOR EACH ROW EXECUTE FUNCTION public.trg_bay_allocations_walkin_check();

-- Freeze job_lines once a payment exists
CREATE OR REPLACE FUNCTION public.trg_job_lines_immutable_when_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_job_id uuid;
BEGIN
  v_job_id := COALESCE(NEW.job_id, OLD.job_id);
  IF EXISTS (SELECT 1 FROM public.payments WHERE job_id = v_job_id) THEN
    RAISE EXCEPTION 'JOB_LINES_IMMUTABLE_WHEN_PAID';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER job_lines_immutable_when_paid
  BEFORE INSERT OR UPDATE OR DELETE ON public.job_lines
  FOR EACH ROW EXECUTE FUNCTION public.trg_job_lines_immutable_when_paid();

-- Prevent changing stock_items.unit after movements exist
CREATE OR REPLACE FUNCTION public.trg_stock_items_lock_unit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.unit IS DISTINCT FROM OLD.unit
     AND EXISTS (SELECT 1 FROM public.stock_movements WHERE item_id = OLD.item_id) THEN
    RAISE EXCEPTION 'STOCK_UNIT_LOCKED_AFTER_MOVEMENTS';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER stock_items_lock_unit
  BEFORE UPDATE OF unit ON public.stock_items
  FOR EACH ROW EXECUTE FUNCTION public.trg_stock_items_lock_unit();

-- Validate shop_settings.timezone against pg_timezone_names
CREATE OR REPLACE FUNCTION public.trg_shop_settings_validate_tz()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.timezone) THEN
    RAISE EXCEPTION 'INVALID_TIMEZONE: %', NEW.timezone;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER shop_settings_validate_tz
  BEFORE INSERT OR UPDATE OF timezone ON public.shop_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_shop_settings_validate_tz();

-- Append-only protection on immutable history/audit/rating tables
CREATE OR REPLACE FUNCTION public.trg_prevent_mutation_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY_TABLE: % cannot be modified or deleted', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER events_append_only
  BEFORE UPDATE OR DELETE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_mutation_append_only();

CREATE TRIGGER stock_movements_append_only
  BEFORE UPDATE OR DELETE ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_mutation_append_only();

CREATE TRIGGER payments_append_only
  BEFORE UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_mutation_append_only();

CREATE TRIGGER receipts_append_only
  BEFORE UPDATE OR DELETE ON public.receipts
  FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_mutation_append_only();

CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE OR DELETE ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_mutation_append_only();

CREATE TRIGGER staff_ratings_append_only
  BEFORE UPDATE OR DELETE ON public.staff_ratings
  FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_mutation_append_only();
