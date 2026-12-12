-- SukiWash Migration 12: Server-side inactivity session enforcement (3m idle + 30s warning = 210s)
-- Rejects expired or revoked auth.sessions in Postgres RLS and Edge Functions even if client JS is bypassed.

CREATE OR REPLACE FUNCTION public.is_session_active(
  p_timeout interval DEFAULT interval '210 seconds'
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_session_id uuid;
  v_uid uuid;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  BEGIN
    v_session_id := NULLIF(auth.jwt() ->> 'session_id', '')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN false;
  END;

  IF v_session_id IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM auth.sessions s
    WHERE s.id = v_session_id
      AND s.user_id = v_uid
      AND (s.not_after IS NULL OR s.not_after > now())
      AND GREATEST(
        COALESCE(s.refreshed_at AT TIME ZONE 'UTC', '-infinity'::timestamptz),
        COALESCE(s.updated_at, s.created_at)
      ) >= now() - p_timeout
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_session_active(interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_session_active(interval) TO authenticated;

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
    AND public.is_session_active()
  LIMIT 1;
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
    AND public.is_session_active()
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
      AND public.is_session_active()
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
      AND public.is_session_active()
  );
$$;

DROP POLICY IF EXISTS accounts_select_own ON public.accounts;
CREATE POLICY accounts_select_own ON public.accounts
  FOR SELECT TO authenticated
  USING (account_id = auth.uid() AND public.is_session_active());
