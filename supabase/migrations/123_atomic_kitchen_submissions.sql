-- Additive migration: existing RPC remains available for old deployed clients.
-- The new RPC serializes all contributions to a regular kitchen/day order.
-- No rows are changed until a chef deliberately submits a new order.
CREATE TABLE IF NOT EXISTS public.order_submission_receipts (
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  submission_token text NOT NULL CHECK (length(submission_token) BETWEEN 1 AND 200),
  submitted_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id, submission_token)
);
ALTER TABLE public.order_submission_receipts ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.order_submission_receipts TO authenticated;
CREATE POLICY "Chef reads own order submission receipts" ON public.order_submission_receipts FOR SELECT TO authenticated
  USING (submitted_by = auth.uid() AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id));
CREATE POLICY "Chef inserts own order submission receipts" ON public.order_submission_receipts FOR INSERT TO authenticated
  WITH CHECK (submitted_by = auth.uid() AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id));

CREATE OR REPLACE FUNCTION public.submit_kitchen_order_v2(
  p_restaurant_id uuid, p_delivery_date date, p_freeform_notes text,
  p_lines jsonb, p_submission_token text, p_edit_order_id uuid DEFAULT NULL,
  p_expected_revision timestamptz DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public' AS $function$
DECLARE
  v_order orders%ROWTYPE;
  v_actor uuid := auth.uid();
  v_line record;
  v_existing_id uuid;
  v_now timestamptz;
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (SELECT 1 FROM restaurant_users WHERE restaurant_id = p_restaurant_id AND user_id = v_actor) THEN
    RAISE EXCEPTION 'ORDER_FORBIDDEN';
  END IF;
  IF p_submission_token IS NULL OR length(p_submission_token) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'SUBMISSION_TOKEN_REQUIRED'; END IF;
  -- Also serializes the case where neither chef saw an existing order yet.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_restaurant_id::text || ':' || p_delivery_date::text, 0));
  SELECT * INTO v_order FROM orders WHERE restaurant_id = p_restaurant_id AND delivery_date = p_delivery_date AND event_date IS NULL FOR UPDATE;
  IF v_order.id IS NOT NULL AND (EXISTS (SELECT 1 FROM order_submission_receipts WHERE order_id = v_order.id AND submission_token = p_submission_token AND submitted_by = v_actor)
    OR (v_order.last_submission_token = p_submission_token AND v_order.last_edited_by = v_actor)) THEN
    RETURN jsonb_build_object('order_id', v_order.id, 'replayed', true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM delivery_dates WHERE date = p_delivery_date AND ordering_open = true) THEN RAISE EXCEPTION 'ORDERING_CLOSED'; END IF;
  IF v_order.id IS NOT NULL AND v_order.status NOT IN ('draft','submitted') THEN RAISE EXCEPTION 'ORDER_LOCKED'; END IF;
  IF p_edit_order_id IS NOT NULL AND (v_order.id IS DISTINCT FROM p_edit_order_id OR p_expected_revision IS NULL OR COALESCE(v_order.last_edited_at, v_order.submitted_at) IS DISTINCT FROM p_expected_revision) THEN
    RAISE EXCEPTION 'ORDER_CHANGED';
  END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) = 0 THEN RAISE EXCEPTION 'EMPTY_ORDER'; END IF;
  -- Validate the scope again inside this transaction. Do not trust a cart's ids.
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_lines) AS l(availability_item_id uuid, quantity_requested numeric)
    WHERE l.quantity_requested IS NULL OR l.quantity_requested <= 0 OR NOT EXISTS
      (SELECT 1 FROM availability_items a WHERE a.id = l.availability_item_id AND a.restaurant_id = p_restaurant_id AND a.delivery_date = p_delivery_date AND a.status <> 'unavailable')) THEN
    RAISE EXCEPTION 'AVAILABILITY_CHANGED';
  END IF;
  v_now := clock_timestamp();
  IF v_order.id IS NULL THEN
    INSERT INTO orders(restaurant_id, delivery_date, status, freeform_notes, submitted_at, chef_id, last_edited_by, last_edited_at, last_submission_token)
    VALUES(p_restaurant_id,p_delivery_date,'submitted',p_freeform_notes,v_now,v_actor,v_actor,v_now,p_submission_token) RETURNING * INTO v_order;
  ELSE
    UPDATE orders SET status = 'submitted', submitted_at = COALESCE(submitted_at,v_now), last_edited_by = v_actor, last_edited_at = v_now,
      last_submission_token = p_submission_token,
      freeform_notes = CASE WHEN p_edit_order_id IS NOT NULL THEN p_freeform_notes WHEN NULLIF(btrim(p_freeform_notes),'') IS NULL THEN freeform_notes
        WHEN NULLIF(btrim(freeform_notes),'') IS NULL THEN p_freeform_notes ELSE freeform_notes || E'\n\n- Added later -\n' || p_freeform_notes END
      WHERE id = v_order.id AND status IN ('draft','submitted') RETURNING * INTO v_order;
    IF v_order.id IS NULL THEN RAISE EXCEPTION 'ORDER_LOCKED'; END IF;
  END IF;
  IF p_edit_order_id IS NOT NULL THEN DELETE FROM order_items WHERE order_id = v_order.id; END IF;
  FOR v_line IN SELECT * FROM jsonb_to_recordset(p_lines) AS l(availability_item_id uuid, quantity_requested numeric, unit_price_at_order numeric,
    unit_type text, size_label text, color_key text, variety_key text, menu_section text, notes text)
  LOOP
    SELECT id INTO v_existing_id FROM order_items WHERE order_id = v_order.id AND availability_item_id = v_line.availability_item_id
      AND COALESCE(unit_type,'') = COALESCE(v_line.unit_type,'') AND COALESCE(size_label,'') = COALESCE(v_line.size_label,'')
      AND COALESCE(color_key,'') = COALESCE(v_line.color_key,'') AND COALESCE(variety_key,'') = COALESCE(v_line.variety_key,'')
      AND COALESCE(menu_section,'') = COALESCE(v_line.menu_section,'') ORDER BY id LIMIT 1 FOR UPDATE;
    IF v_existing_id IS NULL THEN
      INSERT INTO order_items(order_id,availability_item_id,quantity_requested,unit_price_at_order,unit_type,size_label,color_key,variety_key,menu_section,created_by,notes)
      VALUES(v_order.id,v_line.availability_item_id,v_line.quantity_requested,v_line.unit_price_at_order,v_line.unit_type,v_line.size_label,v_line.color_key,v_line.variety_key,v_line.menu_section,v_actor,v_line.notes);
    ELSE
      UPDATE order_items SET quantity_requested = quantity_requested + v_line.quantity_requested,
        notes = CASE WHEN NULLIF(btrim(v_line.notes),'') IS NULL OR btrim(v_line.notes) = btrim(notes) THEN notes
          WHEN NULLIF(btrim(notes),'') IS NULL THEN v_line.notes ELSE notes || ' / ' || v_line.notes END WHERE id = v_existing_id;
    END IF;
  END LOOP;
  INSERT INTO order_submission_receipts(order_id,submission_token,submitted_by) VALUES(v_order.id,p_submission_token,v_actor);
  RETURN jsonb_build_object('order_id',v_order.id,'replayed',false);
END;
$function$;
REVOKE ALL ON FUNCTION public.submit_kitchen_order_v2(uuid,date,text,jsonb,text,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_kitchen_order_v2(uuid,date,text,jsonb,text,uuid,timestamptz) TO authenticated;
