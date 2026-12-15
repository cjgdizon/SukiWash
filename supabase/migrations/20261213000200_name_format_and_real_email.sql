-- SukiWash Migration: Enforce "Surname, First Name" customer formatting and real email validation.

-- 1. Pure real-email validator (shared semantics with Edge Functions & Frontend)
CREATE OR REPLACE FUNCTION public._is_valid_real_email(p_email text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_email text;
  v_at_pos integer;
  v_local text;
  v_domain text;
  v_tld text;
  v_blocked_domains constant text[] := ARRAY[
    'example.com',
    'example.org',
    'example.net',
    'test.com',
    'fake.com',
    'asdf.com',
    'mailinator.com',
    'tempmail.com',
    'temp-mail.org',
    'guerrillamail.com',
    '10minutemail.com',
    'yopmail.com',
    'throwaway.email',
    'sharklasers.com',
    'trashmail.com',
    'dispostable.com',
    'getnada.com',
    'fakeinbox.com',
    'maildrop.cc',
    'mohmal.com'
  ];
  v_blocked text;
BEGIN
  v_email := lower(btrim(COALESCE(p_email, '')));
  IF v_email = '' OR char_length(v_email) > 254 THEN
    RETURN false;
  END IF;

  v_at_pos := position('@' in v_email);
  IF v_at_pos <= 1 OR position('@' in substring(v_email from v_at_pos + 1)) > 0 THEN
    RETURN false;
  END IF;

  v_local := left(v_email, v_at_pos - 1);
  v_domain := substring(v_email from v_at_pos + 1);

  IF char_length(v_local) < 1 OR char_length(v_local) > 64 THEN
    RETURN false;
  END IF;

  IF left(v_local, 1) = '.' OR right(v_local, 1) = '.' OR position('..' in v_local) > 0 THEN
    RETURN false;
  END IF;

  IF position('..' in v_domain) > 0 OR v_domain ~ '(^|\.)-' OR v_domain ~ '-(\.|$)' THEN
    RETURN false;
  END IF;

  IF v_email !~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$' THEN
    RETURN false;
  END IF;

  v_tld := regexp_replace(v_domain, '^.*\.', '');
  IF v_tld !~ '^[a-z]{2,24}$' THEN
    RETURN false;
  END IF;

  IF v_tld IN ('test', 'invalid', 'example', 'localhost', 'local', 'internal', 'lan', 'home', 'corp') THEN
    RETURN false;
  END IF;

  FOREACH v_blocked IN ARRAY v_blocked_domains LOOP
    IF v_domain = v_blocked OR v_domain LIKE '%.' || v_blocked THEN
      RETURN false;
    END IF;
  END LOOP;

  RETURN true;
END;
$$;

-- 2. Pure "Surname, First Name" parser & normalizer
CREATE OR REPLACE FUNCTION public._parse_customer_name(
  p_full_name text,
  p_surname text DEFAULT NULL,
  p_first_name text DEFAULT NULL,
  OUT surname text,
  OUT first_name text,
  OUT full_name text
)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_surname text;
  v_first text;
  v_raw text;
  v_comma_pos integer;
BEGIN
  v_surname := NULLIF(btrim(COALESCE(p_surname, '')), '');
  v_first := NULLIF(btrim(COALESCE(p_first_name, '')), '');

  IF v_surname IS NULL OR v_first IS NULL THEN
    v_raw := NULLIF(btrim(COALESCE(p_full_name, '')), '');
    IF v_raw IS NULL OR position(',' in v_raw) = 0 THEN
      RAISE EXCEPTION 'INVALID_FULL_NAME: Full name must be in "Surname, First Name" format.';
    END IF;

    v_comma_pos := position(',' in v_raw);
    v_surname := btrim(left(v_raw, v_comma_pos - 1));
    v_first := btrim(substring(v_raw from v_comma_pos + 1));
  END IF;

  IF v_surname IS NULL OR v_surname = '' OR v_first IS NULL OR v_first = ''
     OR position(',' in v_surname) > 0 OR position(',' in v_first) > 0 THEN
    RAISE EXCEPTION 'INVALID_FULL_NAME: Full name must be in "Surname, First Name" format.';
  END IF;

  surname := left(v_surname, 60);
  first_name := left(v_first, 60);
  full_name := left(surname || ', ' || first_name, 120);
END;
$$;

-- 3. Alter public.customers to add surname & first_name, backfill existing rows, and add constraints + trigger
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS surname varchar(60),
  ADD COLUMN IF NOT EXISTS first_name varchar(60);

DO $$
DECLARE
  rec RECORD;
  v_raw text;
  v_comma_pos integer;
  v_surname text;
  v_first text;
BEGIN
  FOR rec IN SELECT customer_id, full_name, surname, first_name FROM public.customers LOOP
    v_raw := btrim(COALESCE(rec.full_name, ''));
    v_surname := NULLIF(btrim(replace(COALESCE(rec.surname, ''), ',', ' ')), '');
    v_first := NULLIF(btrim(replace(COALESCE(rec.first_name, ''), ',', ' ')), '');

    IF v_surname IS NULL OR v_first IS NULL THEN
      v_comma_pos := position(',' in v_raw);
      IF v_comma_pos > 0 THEN
        v_surname := NULLIF(btrim(replace(left(v_raw, v_comma_pos - 1), ',', ' ')), '');
        v_first := NULLIF(btrim(replace(substring(v_raw from v_comma_pos + 1), ',', ' ')), '');
      END IF;

      IF v_surname IS NULL OR v_first IS NULL THEN
        v_raw := btrim(replace(v_raw, ',', ' '));
        IF v_raw ~ '\s' THEN
          v_surname := btrim(regexp_replace(v_raw, '^.*\s+', ''));
          v_first := btrim(regexp_replace(v_raw, '\s+\S+$', ''));
        ELSE
          v_surname := COALESCE(NULLIF(v_raw, ''), 'Customer');
          v_first := v_surname;
        END IF;
      END IF;
    END IF;

    v_surname := left(v_surname, 60);
    v_first := left(v_first, 60);

    UPDATE public.customers
    SET
      surname = v_surname,
      first_name = v_first,
      full_name = left(v_surname || ', ' || v_first, 120)
    WHERE customer_id = rec.customer_id;
  END LOOP;
END;
$$;

ALTER TABLE public.customers
  ALTER COLUMN surname SET NOT NULL,
  ALTER COLUMN first_name SET NOT NULL;

ALTER TABLE public.customers
  DROP CONSTRAINT IF EXISTS chk_customers_surname,
  DROP CONSTRAINT IF EXISTS chk_customers_first_name,
  DROP CONSTRAINT IF EXISTS chk_customers_full_name_format,
  DROP CONSTRAINT IF EXISTS chk_customers_real_email;

ALTER TABLE public.customers
  ADD CONSTRAINT chk_customers_surname CHECK (btrim(surname) <> '' AND position(',' in surname) = 0),
  ADD CONSTRAINT chk_customers_first_name CHECK (btrim(first_name) <> '' AND position(',' in first_name) = 0),
  ADD CONSTRAINT chk_customers_full_name_format CHECK (full_name ~ '^[^,\s][^,]*,\s+[^,\s][^,]*$'),
  ADD CONSTRAINT chk_customers_real_email CHECK (email IS NULL OR public._is_valid_real_email(email)) NOT VALID;

CREATE OR REPLACE FUNCTION public.trg_customers_normalize_name_fn()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_parsed RECORD;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.full_name IS DISTINCT FROM OLD.full_name
     AND NEW.surname IS NOT DISTINCT FROM OLD.surname
     AND NEW.first_name IS NOT DISTINCT FROM OLD.first_name THEN
    SELECT * INTO v_parsed FROM public._parse_customer_name(NEW.full_name, NULL, NULL);
  ELSE
    SELECT * INTO v_parsed FROM public._parse_customer_name(NEW.full_name, NEW.surname, NEW.first_name);
  END IF;

  NEW.surname := v_parsed.surname;
  NEW.first_name := v_parsed.first_name;
  NEW.full_name := v_parsed.full_name;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customers_normalize_name ON public.customers;
CREATE TRIGGER trg_customers_normalize_name
  BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.trg_customers_normalize_name_fn();

-- 4. Update handle_new_auth_user()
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
  v_email text;
  v_skip_customer text;
  v_parsed RECORD;
BEGIN
  v_role := COALESCE(NULLIF(btrim(NEW.raw_app_meta_data->>'sukiwash_staff_role'), ''), 'customer');
  IF v_role NOT IN ('customer', 'owner', 'cashier', 'attendant') THEN
    v_role := 'customer';
  END IF;

  v_skip_customer := COALESCE(NEW.raw_app_meta_data->>'skip_customer_profile', 'false');

  IF v_role = 'customer' AND v_skip_customer <> 'true' THEN
    SELECT * INTO v_parsed
    FROM public._parse_customer_name(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'surname',
      NEW.raw_user_meta_data->>'first_name'
    );

    v_email := NULLIF(lower(btrim(COALESCE(NEW.email, ''))), '');
    IF v_email IS NULL OR NOT public._is_valid_real_email(v_email) THEN
      RAISE EXCEPTION 'INVALID_EMAIL: Please enter a real email address.';
    END IF;

    v_display_name := left(
      COALESCE(
        NULLIF(btrim(NEW.raw_user_meta_data->>'display_name'), ''),
        v_parsed.full_name
      ),
      120
    );

    INSERT INTO public.accounts (account_id, display_name, role, is_active)
    VALUES (NEW.id, v_display_name, v_role, true)
    ON CONFLICT (account_id) DO NOTHING;

    v_phone := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'phone', '')), '');
    INSERT INTO public.customers (account_id, surname, first_name, full_name, phone, email)
    VALUES (
      NEW.id,
      v_parsed.surname,
      v_parsed.first_name,
      v_parsed.full_name,
      CASE WHEN v_phone IS NOT NULL THEN left(v_phone, 30) ELSE NULL END,
      v_email
    )
    ON CONFLICT (account_id) DO NOTHING;
  ELSE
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
  END IF;

  RETURN NEW;
END;
$$;

-- 5. Replace update_my_profile with 6-arg version
DROP FUNCTION IF EXISTS public.update_my_profile(text, text, text, text);

CREATE OR REPLACE FUNCTION public.update_my_profile(
  p_display_name text,
  p_full_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_surname text DEFAULT NULL,
  p_first_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_display text;
  v_phone text;
  v_email text;
  v_existing_email text;
  v_parsed RECORD;
BEGIN
  v_actor := public._require_actor('customer', 'owner', 'cashier', 'attendant');
  v_display := left(public._assert_nonblank(p_display_name, 'INVALID_DISPLAY_NAME'), 120);

  UPDATE public.accounts
  SET display_name = v_display
  WHERE account_id = v_actor.account_id;

  IF v_actor.role = 'customer' THEN
    SELECT * INTO v_parsed
    FROM public._parse_customer_name(p_full_name, p_surname, p_first_name);

    v_phone := NULLIF(btrim(COALESCE(p_phone, '')), '');
    IF v_phone IS NOT NULL AND char_length(v_phone) > 30 THEN
      RAISE EXCEPTION 'INVALID_PHONE: phone exceeds 30 characters';
    END IF;

    SELECT email INTO v_existing_email
    FROM public.customers
    WHERE account_id = v_actor.account_id;

    IF p_email IS NOT NULL THEN
      v_email := NULLIF(lower(btrim(p_email)), '');
      IF v_email IS NULL OR NOT public._is_valid_real_email(v_email) THEN
        RAISE EXCEPTION 'INVALID_EMAIL: Please enter a real email address.';
      END IF;
    ELSE
      IF v_existing_email IS NULL THEN
        RAISE EXCEPTION 'INVALID_EMAIL: Please enter a real email address.';
      END IF;
      v_email := v_existing_email;
    END IF;

    UPDATE public.customers
    SET
      surname = v_parsed.surname,
      first_name = v_parsed.first_name,
      full_name = v_parsed.full_name,
      phone = CASE WHEN p_phone IS NULL THEN phone ELSE v_phone END,
      email = v_email
    WHERE account_id = v_actor.account_id;
  END IF;

  RETURN jsonb_build_object(
    'account_id', v_actor.account_id,
    'display_name', v_display,
    'role', v_actor.role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_profile(text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_profile(text, text, text, text, text, text) TO authenticated;

-- 6. Replace register_walkin_customer with 5-arg version
DROP FUNCTION IF EXISTS public.register_walkin_customer(text, text, text);

CREATE OR REPLACE FUNCTION public.register_walkin_customer(
  p_full_name text,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_surname text DEFAULT NULL,
  p_first_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.accounts;
  v_phone text;
  v_email text;
  v_parsed RECORD;
  v_customer public.customers;
  v_possible_dups jsonb;
BEGIN
  v_actor := public._require_actor('cashier', 'owner');
  SELECT * INTO v_parsed
  FROM public._parse_customer_name(p_full_name, p_surname, p_first_name);

  v_phone := NULLIF(btrim(COALESCE(p_phone, '')), '');
  v_email := NULLIF(lower(btrim(COALESCE(p_email, ''))), '');

  IF v_email IS NOT NULL AND NOT public._is_valid_real_email(v_email) THEN
    RAISE EXCEPTION 'INVALID_EMAIL: Please enter a real email address.';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('customer_id', customer_id, 'full_name', full_name, 'phone', phone)), '[]'::jsonb)
  INTO v_possible_dups
  FROM public.customers
  WHERE (v_phone IS NOT NULL AND phone = v_phone)
     OR (v_email IS NOT NULL AND lower(email) = lower(v_email));

  INSERT INTO public.customers (account_id, surname, first_name, full_name, phone, email)
  VALUES (NULL, v_parsed.surname, v_parsed.first_name, v_parsed.full_name, left(v_phone, 30), v_email)
  RETURNING * INTO v_customer;

  RETURN jsonb_build_object(
    'customer', to_jsonb(v_customer),
    'possible_duplicates', v_possible_dups
  );
END;
$$;

REVOKE ALL ON FUNCTION public.register_walkin_customer(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_walkin_customer(text, text, text, text, text) TO authenticated;
