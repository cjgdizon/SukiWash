-- SukiWash Migration 10: Owner-uploaded QR image for payment methods (Option B)
-- Enforces PNG data URL format and <= 450 KB size at the database boundary.

ALTER TABLE public.payment_methods
  ADD COLUMN IF NOT EXISTS qr_image_data text;

ALTER TABLE public.payment_methods
  DROP CONSTRAINT IF EXISTS payment_methods_qr_image_data_check;

ALTER TABLE public.payment_methods
  ADD CONSTRAINT payment_methods_qr_image_data_check
  CHECK (
    qr_image_data IS NULL
    OR (
      qr_image_data LIKE 'data:image/png;base64,%'
      AND octet_length(qr_image_data) <= 450000
    )
  );

DROP FUNCTION IF EXISTS public.upsert_payment_method(text, boolean, uuid, text);

CREATE OR REPLACE FUNCTION public.upsert_payment_method(
  p_name text,
  p_is_active boolean DEFAULT true,
  p_method_id uuid DEFAULT NULL,
  p_reason text DEFAULT 'Update payment method',
  p_qr_image_data text DEFAULT NULL,
  p_clear_qr boolean DEFAULT false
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

  IF p_qr_image_data IS NOT NULL
     AND (p_qr_image_data NOT LIKE 'data:image/png;base64,%' OR octet_length(p_qr_image_data) > 450000) THEN
    RAISE EXCEPTION 'INVALID_QR_IMAGE: must be a PNG data URL under 450 KB';
  END IF;

  IF p_method_id IS NOT NULL THEN
    UPDATE public.payment_methods
    SET
      name = v_name,
      is_active = p_is_active,
      qr_image_data = CASE
        WHEN p_clear_qr THEN NULL
        WHEN p_qr_image_data IS NOT NULL THEN p_qr_image_data
        ELSE qr_image_data
      END
    WHERE method_id = p_method_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_METHOD_NOT_FOUND'; END IF;
    PERFORM public._insert_audit(
      v_actor.account_id,
      'payment_methods',
      p_method_id::text,
      CASE WHEN p_is_active THEN 'update' ELSE 'deactivate' END,
      p_reason,
      to_jsonb(v_row)
    );
  ELSE
    INSERT INTO public.payment_methods (name, is_active, qr_image_data)
    VALUES (v_name, p_is_active, CASE WHEN p_clear_qr THEN NULL ELSE p_qr_image_data END)
    RETURNING * INTO v_row;

    PERFORM public._insert_audit(
      v_actor.account_id,
      'payment_methods',
      v_row.method_id::text,
      'create',
      p_reason,
      to_jsonb(v_row)
    );
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_payment_method(text, boolean, uuid, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_payment_method(text, boolean, uuid, text, text, boolean) TO authenticated;
