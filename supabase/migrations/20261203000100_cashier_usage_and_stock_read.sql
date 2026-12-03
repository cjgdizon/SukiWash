-- SukiWash Migration 6: Allow Cashiers to Read Active Stock & Log Per-Job Wash Usage
-- Cashiers can record 'usage' movements only on non-completed jobs; receipts and adjustments remain owner-only.

DROP POLICY IF EXISTS stock_items_select_cashier ON public.stock_items;
CREATE POLICY stock_items_select_cashier ON public.stock_items
  FOR SELECT TO authenticated
  USING (public.is_active_role('cashier') AND is_active = true);

DROP POLICY IF EXISTS stock_movements_select_cashier ON public.stock_movements;
CREATE POLICY stock_movements_select_cashier ON public.stock_movements
  FOR SELECT TO authenticated
  USING (public.is_active_role('cashier') AND kind = 'usage');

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
