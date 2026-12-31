-- Deploy before the revised clients. Keep v2 for existing deployments.
SET LOCAL lock_timeout = '5s';

-- A service-role cascade from a whole order previously escaped the chef guard
-- in migration 126. A manager may also have corrected a pick after it was undone.
CREATE FUNCTION public.protect_harvest_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF OLD.picked_at IS NOT NULL OR OLD.pick_credit > 0 OR OLD.packed_at IS NOT NULL
     OR OLD.dropped_at IS NOT NULL OR OLD.received_at IS NOT NULL OR OLD.is_shorted
     OR EXISTS (SELECT 1 FROM public.planting_harvests WHERE order_item_id=OLD.id)
  THEN RAISE EXCEPTION 'HARVEST_STARTED'; END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_harvest_history() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER protect_harvest_history BEFORE DELETE ON public.order_items
FOR EACH ROW EXECUTE FUNCTION public.protect_harvest_history();

-- Lock both kitchen/day buckets in calendar order, including an empty destination.
-- The chef submission RPC shares the same lock key. All menu, order, line, receipt,
-- and audit writes commit or roll back together.
CREATE FUNCTION public.admin_edit_order_v1(
  p_order uuid, p_actor uuid, p_expected jsonb, p_target date, p_notes text, p_lines jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  src public.orders%ROWTYPE;
  dest public.orders%ROWTYPE;
  kitchen uuid;
  source_day date;
  baseline date;
  snap jsonb;
  final_id uuid;
  avail uuid;
  matched uuid;
  added integer := 0;
  bumped integer := 0;
  line record;
  actor_name_snapshot text;
BEGIN
  SELECT full_name INTO actor_name_snapshot FROM profiles
    WHERE id=p_actor AND role='admin' AND is_active IS NOT FALSE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_FORBIDDEN'; END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines)=0
  THEN RAISE EXCEPTION 'EMPTY_ORDER'; END IF;
  SELECT restaurant_id, delivery_date INTO kitchen, source_day FROM orders WHERE id=p_order;
  IF NOT FOUND OR source_day IS DISTINCT FROM (p_expected->>'date')::date OR p_target IS NULL
  THEN RAISE EXCEPTION 'ORDER_CHANGED'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(kitchen::text||':'||least(source_day,p_target)::text,0));
  IF source_day<>p_target THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(kitchen::text||':'||greatest(source_day,p_target)::text,0));
  END IF;
  SELECT * INTO src FROM orders WHERE id=p_order FOR UPDATE;
  IF NOT FOUND OR src.restaurant_id<>kitchen OR src.delivery_date<>source_day
     OR src.status IS DISTINCT FROM p_expected->>'status'
     OR src.freeform_notes IS DISTINCT FROM p_expected->>'notes'
     OR coalesce(src.last_edited_at,src.submitted_at) IS DISTINCT FROM (p_expected->>'revision')::timestamptz
  THEN RAISE EXCEPTION 'ORDER_CHANGED'; END IF;
  IF source_day<>p_target AND src.event_date IS NULL THEN
    SELECT * INTO dest FROM orders WHERE restaurant_id=kitchen AND delivery_date=p_target
      AND event_date IS NULL FOR UPDATE;
  END IF;
  final_id := coalesce(dest.id,p_order);
  PERFORM id FROM order_items WHERE order_id IN (p_order,final_id) ORDER BY id FOR UPDATE;
  SELECT coalesce(jsonb_object_agg(id::text,jsonb_build_array(quantity_requested,field_version)), '{}'::jsonb)
    INTO snap FROM order_items WHERE order_id=p_order;
  IF snap IS DISTINCT FROM p_expected->'lines' THEN RAISE EXCEPTION 'ORDER_CHANGED'; END IF;
  IF src.status IN ('fulfilled','cancelled') OR dest.status IN ('fulfilled','cancelled')
     OR EXISTS (SELECT 1 FROM order_items l WHERE l.order_id IN (p_order,final_id)
       AND (l.received_at IS NOT NULL OR l.dropped_at IS NOT NULL
         OR (source_day<>p_target AND (l.picked_at IS NOT NULL OR l.packed_at IS NOT NULL
           OR l.is_shorted OR l.pick_credit>0 OR EXISTS (SELECT 1 FROM planting_harvests h WHERE h.order_item_id=l.id)))))
  THEN RAISE EXCEPTION 'HARVEST_STARTED'; END IF;

  -- Match findRolloverSourceDate: prefer the most recent published baseline.
  -- Include unavailable rows so a manually hidden crop stays hidden.
  IF NOT EXISTS (SELECT 1 FROM availability_items WHERE restaurant_id=kitchen AND delivery_date=p_target) THEN
    SELECT coalesce(max(delivery_date) FILTER (WHERE published_at IS NOT NULL),max(delivery_date))
      INTO baseline FROM availability_items WHERE restaurant_id=kitchen AND delivery_date<p_target;
    INSERT INTO availability_items(item_id,restaurant_id,delivery_date,status,limited_qty,cycle_notes,
      available_sizes,available_colors,available_varieties,available_units)
    SELECT a.item_id,kitchen,p_target,a.status,a.limited_qty,a.cycle_notes,
      a.available_sizes,a.available_colors,a.available_varieties,a.available_units
    FROM availability_items a JOIN items i ON i.id=a.item_id
    WHERE a.restaurant_id=kitchen AND a.delivery_date=baseline AND i.is_archived IS NOT TRUE
    ON CONFLICT (item_id,restaurant_id,delivery_date) DO NOTHING;
  END IF;

  IF dest.id IS NULL THEN
    DELETE FROM order_items l WHERE order_id=p_order AND NOT EXISTS
      (SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE (x->>'_existingId')::uuid=l.id);
  END IF;
  FOR line IN SELECT * FROM jsonb_to_recordset(p_lines) AS x(
    "_existingId" uuid,item_id uuid,created_by uuid,unit_type text,size_label text,color_key text,
    variety_key text,menu_section text,notes text,quantity_requested numeric,unit_price_at_order numeric)
  LOOP
    IF line.quantity_requested IS NULL OR line.quantity_requested<=0 THEN RAISE EXCEPTION 'EMPTY_ORDER'; END IF;
    -- An admin-only addition must not silently open a new chef menu item.
    INSERT INTO availability_items(item_id,restaurant_id,delivery_date,status)
      VALUES(line.item_id,kitchen,p_target,'unavailable')
      ON CONFLICT (item_id,restaurant_id,delivery_date) DO NOTHING;
    SELECT id INTO STRICT avail FROM availability_items WHERE item_id=line.item_id
      AND restaurant_id=kitchen AND delivery_date=p_target;
    IF dest.id IS NULL AND line."_existingId" IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM order_items l WHERE l.id=line."_existingId"
        AND (l.packed_at IS NOT NULL OR l.is_shorted OR l.picked_at IS NOT NULL OR l.pick_credit>0
          OR EXISTS (SELECT 1 FROM planting_harvests h WHERE h.order_item_id=l.id))
        AND (l.size_label IS DISTINCT FROM line.size_label OR l.availability_item_id<>avail
             OR ((l.packed_at IS NOT NULL OR l.is_shorted) AND l.quantity_requested<>line.quantity_requested)))
      THEN RAISE EXCEPTION 'HARVEST_STARTED'; END IF;
      UPDATE order_items SET availability_item_id=avail,quantity_requested=line.quantity_requested,
        size_label=line.size_label,unit_price_at_order=line.unit_price_at_order
        WHERE order_id=p_order AND id=line."_existingId";
      IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_CHANGED'; END IF;
      CONTINUE;
    END IF;
    matched := NULL;
    IF dest.id IS NOT NULL THEN
      -- Re-read after every contribution, including earlier rows in this move.
      SELECT id INTO matched FROM order_items WHERE order_id=final_id AND availability_item_id=avail
        AND coalesce(unit_type,'')=coalesce(line.unit_type,'') AND coalesce(size_label,'')=coalesce(line.size_label,'')
        AND coalesce(color_key,'')=coalesce(line.color_key,'') AND coalesce(variety_key,'')=coalesce(line.variety_key,'')
        AND coalesce(menu_section,'')=coalesce(line.menu_section,'')
        AND unit_price_at_order IS NOT DISTINCT FROM line.unit_price_at_order ORDER BY id LIMIT 1;
    END IF;
    IF matched IS NOT NULL THEN
      UPDATE order_items SET quantity_requested=quantity_requested+line.quantity_requested,
        notes=CASE WHEN nullif(trim(line.notes),'') IS NULL OR trim(notes)=trim(line.notes) THEN notes
          WHEN nullif(trim(notes),'') IS NULL THEN line.notes ELSE notes||' / '||line.notes END
        WHERE id=matched;
      bumped := bumped+1;
    ELSE
      INSERT INTO order_items(order_id,availability_item_id,unit_type,size_label,color_key,variety_key,
        menu_section,quantity_requested,unit_price_at_order,notes,created_by)
      VALUES(final_id,avail,line.unit_type,line.size_label,line.color_key,line.variety_key,
        line.menu_section,line.quantity_requested,line.unit_price_at_order,line.notes,line.created_by)
        RETURNING id INTO matched;
      added := added+1;
    END IF;
    -- event_requests.order_item_id uses ON DELETE SET NULL. Keep accepted
    -- requests attached to their contribution when the source is retired.
    IF dest.id IS NOT NULL AND line."_existingId" IS NOT NULL THEN
      UPDATE event_requests SET order_item_id=matched WHERE order_item_id=line."_existingId";
    END IF;
  END LOOP;

  IF dest.id IS NOT NULL THEN
    UPDATE order_submission_receipts SET order_id=final_id WHERE order_id=p_order;
    UPDATE order_audit SET order_id=final_id WHERE order_id=p_order;
    DELETE FROM orders WHERE id=p_order;
  END IF;
  UPDATE orders SET delivery_date=p_target, last_edited_at=clock_timestamp(), last_edited_by=p_actor,
    freeform_notes=CASE WHEN dest.id IS NULL OR nullif(trim(dest.freeform_notes),'') IS NULL THEN p_notes
      WHEN nullif(trim(p_notes),'') IS NULL OR trim(p_notes)=trim(dest.freeform_notes) THEN dest.freeform_notes
      ELSE dest.freeform_notes||E'\n\n— Merged in —\n'||p_notes END
    WHERE id=final_id;
  INSERT INTO order_audit(order_id,restaurant_id,delivery_date,actor_id,actor_name,action,detail)
    VALUES(final_id,kitchen,p_target,p_actor,actor_name_snapshot,CASE WHEN dest.id IS NULL THEN 'edited' ELSE 'merged' END,
      jsonb_build_object('item_count',jsonb_array_length(p_lines),'added',added,'bumped',bumped) ||
      CASE WHEN source_day=p_target THEN '{}'::jsonb ELSE jsonb_build_object('moved_from',source_day,'moved_to',p_target) END);
  RETURN final_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_edit_order_v1(uuid,uuid,jsonb,date,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_edit_order_v1(uuid,uuid,jsonb,date,text,jsonb) TO service_role;

-- An older receipt has no original payload and cannot confirm a changed cart.
-- New receipts also block reuse across dates or after an admin move.
ALTER TABLE public.order_submission_receipts ADD COLUMN request_payload text;
CREATE UNIQUE INDEX order_submission_per_actor ON public.order_submission_receipts(submitted_by,submission_token)
  WHERE request_payload IS NOT NULL;

CREATE OR REPLACE FUNCTION public.submit_kitchen_order_v3(
  p_restaurant_id uuid, p_delivery_date date, p_freeform_notes text,
  p_lines jsonb, p_submission_token text, p_request text, p_edit_order_id uuid DEFAULT NULL,
  p_expected_revision timestamptz DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public' AS $function$
DECLARE
  v_order orders%ROWTYPE;
  v_actor uuid := auth.uid();
  v_line record;
  v_existing_id uuid;
  v_now timestamptz;
  receipt order_submission_receipts%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (SELECT 1 FROM restaurant_users WHERE restaurant_id = p_restaurant_id AND user_id = v_actor) THEN
    RAISE EXCEPTION 'ORDER_FORBIDDEN';
  END IF;
  IF p_submission_token IS NULL OR length(p_submission_token) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'SUBMISSION_TOKEN_REQUIRED'; END IF;
  -- Also serializes the case where neither chef saw an existing order yet.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_restaurant_id::text || ':' || p_delivery_date::text, 0));
  SELECT * INTO v_order FROM orders WHERE restaurant_id = p_restaurant_id AND delivery_date = p_delivery_date AND event_date IS NULL FOR UPDATE;
  IF nullif(p_request,'') IS NULL THEN RAISE EXCEPTION 'SUBMISSION_CHANGED'; END IF;
  SELECT * INTO receipt FROM order_submission_receipts WHERE submitted_by=v_actor
    AND submission_token=p_submission_token AND (order_id=v_order.id OR request_payload IS NOT NULL)
    ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    IF receipt.request_payload IS DISTINCT FROM p_request OR receipt.order_id IS DISTINCT FROM v_order.id
    THEN RAISE EXCEPTION 'SUBMISSION_CHANGED'; END IF;
    RETURN jsonb_build_object('order_id',receipt.order_id,'replayed',true);
  END IF;
  IF v_order.last_submission_token=p_submission_token AND v_order.last_edited_by=v_actor
  THEN RAISE EXCEPTION 'SUBMISSION_CHANGED'; END IF;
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
  IF p_edit_order_id IS NOT NULL THEN
    -- A replacement would erase admin additions absent from the chef menu,
    -- archived items, or links to accepted advance requests. Allow additions.
    IF EXISTS (SELECT 1 FROM order_items oi
      LEFT JOIN availability_items a ON a.id=oi.availability_item_id
      LEFT JOIN items i ON i.id=a.item_id
      WHERE oi.order_id=v_order.id AND (a.id IS NULL OR a.status='unavailable'
        OR i.id IS NULL OR i.is_archived IS TRUE
        OR EXISTS (SELECT 1 FROM event_requests er WHERE er.order_item_id=oi.id)))
    THEN RAISE EXCEPTION 'SEPARATE_CHOICES'; END IF;
    -- The chef editor has one quantity per unit/size and one note per menu row.
    -- Also guard drafts already opened before the UI learned this check.
    IF EXISTS (SELECT 1 FROM order_items WHERE order_id=v_order.id
      GROUP BY availability_item_id,coalesce(menu_section,''),coalesce(unit_type,''),coalesce(size_label,'')
      HAVING count(*)>1) OR EXISTS (SELECT 1 FROM order_items WHERE order_id=v_order.id
      GROUP BY availability_item_id,coalesce(menu_section,'') HAVING count(DISTINCT coalesce(notes,''))>1)
    THEN RAISE EXCEPTION 'SEPARATE_CHOICES'; END IF;
    DELETE FROM order_items WHERE order_id=v_order.id;
  END IF;
  FOR v_line IN SELECT * FROM jsonb_to_recordset(p_lines) AS l(availability_item_id uuid, quantity_requested numeric, unit_price_at_order numeric,
    unit_type text, size_label text, color_key text, variety_key text, menu_section text, notes text)
  LOOP
    SELECT id INTO v_existing_id FROM order_items WHERE order_id = v_order.id AND availability_item_id = v_line.availability_item_id
      AND COALESCE(unit_type,'') = COALESCE(v_line.unit_type,'') AND COALESCE(size_label,'') = COALESCE(v_line.size_label,'')
      AND COALESCE(color_key,'') = COALESCE(v_line.color_key,'') AND COALESCE(variety_key,'') = COALESCE(v_line.variety_key,'')
      AND unit_price_at_order IS NOT DISTINCT FROM v_line.unit_price_at_order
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
  INSERT INTO order_submission_receipts(order_id,submission_token,submitted_by,request_payload)
    VALUES(v_order.id,p_submission_token,v_actor,p_request);
  RETURN jsonb_build_object('order_id',v_order.id,'replayed',false);
END;
$function$;
REVOKE ALL ON FUNCTION public.submit_kitchen_order_v3(uuid,date,text,jsonb,text,text,uuid,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_kitchen_order_v3(uuid,date,text,jsonb,text,text,uuid,timestamptz) TO authenticated;


-- A separate token represents a separate event, even on the same day.
CREATE FUNCTION public.submit_event_order_v1(
  p_actor uuid,p_kitchen uuid,p_date date,p_event date,p_name text,p_notes text,
  p_lines jsonb,p_token text,p_request text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  receipt order_submission_receipts%ROWTYPE;
  new_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM restaurant_users ru JOIN restaurants r ON r.id=ru.restaurant_id
      WHERE ru.restaurant_id=p_kitchen AND ru.user_id=p_actor AND r.slug='events')
  THEN RAISE EXCEPTION 'ORDER_FORBIDDEN'; END IF;
  IF p_token IS NULL OR length(p_token) NOT BETWEEN 1 AND 200 OR nullif(p_request,'') IS NULL
     OR p_event IS NULL OR nullif(trim(p_name),'') IS NULL
  THEN RAISE EXCEPTION 'SUBMISSION_CHANGED'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text||':event:'||p_token,0));
  SELECT * INTO receipt FROM order_submission_receipts
    WHERE submission_token=p_token AND submitted_by=p_actor AND request_payload IS NOT NULL;
  IF FOUND THEN
    IF receipt.request_payload IS DISTINCT FROM p_request OR NOT EXISTS (
      SELECT 1 FROM orders WHERE id=receipt.order_id AND restaurant_id=p_kitchen AND event_date=p_event AND delivery_date=p_date)
    THEN RAISE EXCEPTION 'SUBMISSION_CHANGED'; END IF;
    RETURN jsonb_build_object('order_id',receipt.order_id,'replayed',true);
  END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE restaurant_id=p_kitchen AND last_submission_token=p_token)
  THEN RAISE EXCEPTION 'SUBMISSION_CHANGED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM delivery_dates WHERE date=p_date AND ordering_open=true)
  THEN RAISE EXCEPTION 'ORDERING_CLOSED'; END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines)=0
  THEN RAISE EXCEPTION 'EMPTY_ORDER'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_lines) AS l(availability_item_id uuid,quantity_requested numeric)
    WHERE l.quantity_requested IS NULL OR l.quantity_requested<=0 OR NOT EXISTS (
      SELECT 1 FROM availability_items a WHERE a.id=l.availability_item_id AND a.restaurant_id=p_kitchen
      AND a.delivery_date=p_date AND a.status<>'unavailable'))
  THEN RAISE EXCEPTION 'AVAILABILITY_CHANGED'; END IF;
  INSERT INTO orders(restaurant_id,delivery_date,status,freeform_notes,submitted_at,chef_id,
    last_edited_by,last_edited_at,last_submission_token,event_date,event_name)
    VALUES(p_kitchen,p_date,'submitted',p_notes,now(),p_actor,p_actor,now(),p_token,p_event,p_name)
    RETURNING id INTO new_id;
  INSERT INTO order_items(order_id,availability_item_id,quantity_requested,unit_price_at_order,
    unit_type,size_label,color_key,variety_key,notes,created_by)
    SELECT new_id,availability_item_id,quantity_requested,unit_price_at_order,
      unit_type,size_label,color_key,variety_key,notes,p_actor
    FROM jsonb_to_recordset(p_lines) AS l(availability_item_id uuid,quantity_requested numeric,
      unit_price_at_order numeric,unit_type text,size_label text,color_key text,variety_key text,notes text);
  INSERT INTO order_submission_receipts(order_id,submission_token,submitted_by,request_payload)
    VALUES(new_id,p_token,p_actor,p_request);
  RETURN jsonb_build_object('order_id',new_id,'replayed',false);
END;
$$;
REVOKE ALL ON FUNCTION public.submit_event_order_v1(uuid,uuid,date,date,text,text,jsonb,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_event_order_v1(uuid,uuid,date,date,text,text,jsonb,text,text) TO service_role;
