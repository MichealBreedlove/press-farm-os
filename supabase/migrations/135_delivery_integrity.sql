-- One transaction per file (or single manual edit). No delete-and-reinsert
-- replacements. The same checks run on preview and again under row locks.
CREATE OR REPLACE FUNCTION public.save_delivery_logs(
  p_logs jsonb, p_import boolean, p_preview boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  g jsonb;
  d public.deliveries%ROWTYPE;
  old_line public.delivery_items%ROWTYPE;
  l record;
  saved jsonb := '[]'::jsonb;
  actions jsonb := '[]'::jsonb;
  existing boolean;
  action text;
  retired uuid[];
  seen uuid[];
  line_count integer := 0;
  owner_ids uuid[];
  month_key text;
  owner_id uuid;
  farm uuid;
  day_key date;
  kitchen uuid;
BEGIN
  IF p_logs IS NULL OR jsonb_typeof(p_logs) <> 'array' OR jsonb_array_length(p_logs) = 0
    OR p_preview IS NULL OR p_import IS NULL OR (NOT p_import AND jsonb_array_length(p_logs) <> 1)
  THEN RAISE EXCEPTION 'INVALID_DELIVERY'; END IF;

  IF p_import AND NOT p_preview THEN
    -- Cooperate with withDeliveryWrite (manual logging, extras, handoff and
    -- month finalization). Leases roll back with the transaction on failure.
    SELECT id INTO STRICT farm FROM public.farms ORDER BY id LIMIT 1;
    FOR month_key IN SELECT DISTINCT left(value->>'delivery_date',7)
        FROM jsonb_array_elements(p_logs) ORDER BY 1 LOOP
      INSERT INTO public.farm_settings(farm_id,key,value)
        VALUES(farm, 'delivery-write:' || month_key, NULL)
        ON CONFLICT (farm_id,key) DO NOTHING RETURNING id INTO owner_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'DELIVERY_BUSY'; END IF;
      owner_ids := array_append(owner_ids, owner_id);
    END LOOP;
  END IF;

  FOR g IN SELECT value FROM jsonb_array_elements(p_logs) LOOP
    day_key := (g->>'delivery_date')::date;
    kitchen := (g->>'restaurant_id')::uuid;
    IF day_key IS NULL OR kitchen IS NULL OR coalesce(jsonb_array_length(g->'lines'),0) = 0 OR
       coalesce(g->>'status','') NOT IN ('logged','pending','finalized')
    THEN RAISE EXCEPTION 'INVALID_DELIVERY'; END IF;
    SELECT * INTO d FROM public.deliveries
      WHERE delivery_date = day_key AND restaurant_id = kitchen FOR UPDATE;
    existing := FOUND;
    retired := ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(g->'removed_line_ids'));
    IF p_import AND cardinality(retired) > 0 THEN RAISE EXCEPTION 'INCOMPLETE_DELIVERY'; END IF;

    IF existing THEN
      action := 'Update';
      IF d.status IN ('finalized','closed') OR d.closed_at IS NOT NULL THEN
        RAISE EXCEPTION 'LOCKED_DELIVERY %', day_key;
      END IF;
      IF d.updated_at IS DISTINCT FROM (g->>'updated_at')::timestamptz OR
          (p_import AND (d.id IS DISTINCT FROM (g->>'id')::uuid OR d.status <> (g->>'status'))) THEN
        RAISE EXCEPTION 'STALE_DELIVERY %', day_key;
      END IF;
      PERFORM 1 FROM public.delivery_items WHERE delivery_id=d.id ORDER BY id FOR UPDATE;
      -- Only an explicit manual removal can retire an old line. Every ID
      -- must belong to this delivery and occur exactly once in the request.
      seen := ARRAY(SELECT (value->>'id')::uuid FROM jsonb_array_elements(g->'lines')
        WHERE value->>'id' IS NOT NULL) || retired;
      IF ARRAY(SELECT unnest(seen) ORDER BY 1) IS DISTINCT FROM
        ARRAY(SELECT id FROM public.delivery_items WHERE delivery_id=d.id ORDER BY id)
      THEN RAISE EXCEPTION 'INCOMPLETE_DELIVERY %', day_key; END IF;
      IF EXISTS(SELECT 1 FROM public.delivery_items WHERE id = ANY(retired)
          AND coalesce(received_at,packed_at,dropped_at) IS NOT NULL) THEN
        RAISE EXCEPTION 'HANDLED_LINE %',day_key;
      END IF;
    ELSE
      action := CASE WHEN g->>'id' IS NULL THEN 'Create' ELSE 'Restore' END;
      IF cardinality(retired) > 0 OR (NOT p_import AND g->>'updated_at' IS NOT NULL)
         OR EXISTS (SELECT 1 FROM public.deliveries WHERE id=(g->>'id')::uuid) THEN
        RAISE EXCEPTION 'STALE_DELIVERY %', day_key;
      END IF;
    END IF;
    actions := actions || jsonb_build_array(action);
    IF NOT p_preview THEN
      IF p_import AND action IS DISTINCT FROM (g->>'action') THEN RAISE EXCEPTION 'STALE_DELIVERY %',day_key; END IF;
      IF existing THEN
        UPDATE public.deliveries SET notes=g->>'notes',status=g->>'status' WHERE id=d.id;
      ELSE
        INSERT INTO public.deliveries(id,delivery_date,restaurant_id,status,notes)
        VALUES(coalesce((g->>'id')::uuid,gen_random_uuid()),day_key,kitchen,g->>'status',g->>'notes')
        RETURNING * INTO d;
      END IF;
    END IF;

    FOR l IN SELECT * FROM jsonb_to_recordset(g->'lines') AS t(
      id uuid,item_id uuid,quantity numeric,unit text,unit_price numeric,
      size_label text,is_bonus boolean,bonus_note text,source_tray_id uuid)
    LOOP
      IF l.item_id IS NULL OR l.quantity IS NULL OR l.quantity<=0 OR l.quantity <> round(l.quantity,2)
        OR l.unit_price IS NULL OR l.unit_price<0 OR l.unit_price <> round(l.unit_price,2)
        OR coalesce(l.unit,'') NOT IN ('ea','sm','lg','gb','lbs','bu','qt','bx','cs','pt','kit')
      THEN RAISE EXCEPTION 'INVALID_DELIVERY'; END IF;
      IF existing AND l.id IS NOT NULL THEN
        SELECT * INTO STRICT old_line FROM public.delivery_items WHERE id=l.id AND delivery_id=d.id;
        IF old_line.item_id <> l.item_id OR (p_import AND
           (old_line.source_tray_id IS DISTINCT FROM l.source_tray_id OR
            coalesce(old_line.is_bonus,false) IS DISTINCT FROM coalesce(l.is_bonus,false))) THEN
          RAISE EXCEPTION 'STALE_DELIVERY %',day_key;
        END IF;
        IF coalesce(old_line.received_at,old_line.packed_at,old_line.dropped_at) IS NOT NULL AND
           (old_line.quantity,old_line.unit,old_line.size_label,coalesce(old_line.is_bonus,false))
           IS DISTINCT FROM (l.quantity,l.unit,l.size_label,coalesce(l.is_bonus,false)) THEN
          RAISE EXCEPTION 'HANDLED_LINE %',day_key;
        END IF;
        IF NOT p_preview THEN
          UPDATE public.delivery_items
             SET id=CASE WHEN old_line.is_bonus AND NOT coalesce(l.is_bonus,false)
                    AND l.id::text ~ '^50464558-[0-9a-f]{4}-8[0-9a-f]{3}-a' THEN gen_random_uuid() ELSE l.id END,
                 quantity=l.quantity,unit=l.unit,unit_price=l.unit_price,size_label=l.size_label,
                 is_bonus=coalesce(l.is_bonus,false),bonus_note=l.bonus_note
           WHERE id=l.id AND delivery_id=d.id;
        END IF;
      ELSE
        IF (l.id IS NOT NULL AND (action <> 'Restore' OR EXISTS
           (SELECT 1 FROM public.delivery_items WHERE id=l.id))) OR
           (p_import AND action <> 'Create' AND l.id IS NULL)
        THEN RAISE EXCEPTION 'STALE_DELIVERY %',day_key; END IF;
        IF NOT p_preview THEN
          INSERT INTO public.delivery_items(id,delivery_id,item_id,quantity,unit,unit_price,size_label,is_bonus,bonus_note,source_tray_id)
          VALUES(coalesce(l.id,gen_random_uuid()),d.id,l.item_id,l.quantity,l.unit,l.unit_price,
            l.size_label,coalesce(l.is_bonus,false),l.bonus_note,l.source_tray_id);
        END IF;
      END IF;
      line_count := line_count+1;
    END LOOP;

    IF NOT p_preview THEN
      DELETE FROM public.delivery_items WHERE delivery_id=d.id AND id=ANY(retired);
      SELECT * INTO STRICT d FROM public.deliveries WHERE id=d.id;
      IF (SELECT count(*) FROM public.delivery_items WHERE delivery_id=d.id) <> jsonb_array_length(g->'lines') OR
          d.total_value IS DISTINCT FROM (SELECT sum(line_total) FROM public.delivery_items WHERE delivery_id=d.id)
      THEN RAISE EXCEPTION 'INCOMPLETE_DELIVERY %',day_key; END IF;
      saved := saved || jsonb_build_array(jsonb_build_object('id',d.id,'status',d.status,'total_value',d.total_value));
    END IF;
  END LOOP;
  IF owner_ids IS NOT NULL THEN DELETE FROM public.farm_settings WHERE id=ANY(owner_ids); END IF;
  RETURN jsonb_build_object('deliveries',saved,'actions',actions,'lines',line_count);
END;
$$;
REVOKE ALL ON FUNCTION public.save_delivery_logs(jsonb,boolean,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_delivery_logs(jsonb,boolean,boolean) TO service_role;
