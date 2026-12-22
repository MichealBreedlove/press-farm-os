-- Apply once, before enabling the Phase 6 application in production.
-- Additive. Existing picked_at, quantities, receipt names and order IDs stay intact.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.order_items
  ADD COLUMN pick_credit numeric NOT NULL DEFAULT 0 CHECK (pick_credit >= 0),
  ADD COLUMN field_version uuid,
  ADD COLUMN packed_at timestamptz,
  ADD COLUMN dropped_at timestamptz;
ALTER TABLE public.delivery_items
  ADD COLUMN field_version uuid,
  ADD COLUMN packed_at timestamptz,
  ADD COLUMN dropped_at timestamptz;

CREATE TABLE public.field_receipts (
  token uuid PRIMARY KEY, actor_id uuid NOT NULL, payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.field_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid, entity text NOT NULL, record_key text NOT NULL,
  action text NOT NULL, changes jsonb NOT NULL
);
CREATE INDEX field_activity_by_time ON public.field_activity(occurred_at DESC, id DESC);
ALTER TABLE public.field_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.field_activity, public.field_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.field_activity TO service_role;
GRANT SELECT, INSERT ON public.field_receipts TO service_role;

-- Never store notes, credentials, prices, email, photos or the settings payload.
-- Ignore user-supplied headers unless PostgREST has authenticated the service role.
CREATE FUNCTION public.record_field_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  prior jsonb := coalesce(to_jsonb(OLD),'{}');
  fresh jsonb := coalesce(to_jsonb(NEW),'{}');
  changeset jsonb := '{}';
  who uuid := auth.uid();
  k text;
  ref text := coalesce(fresh->>'id',prior->>'id');
  header text;
BEGIN
  IF TG_TABLE_NAME = 'farm_settings' THEN
    ref := coalesce(fresh->>'key',prior->>'key');
    IF left(ref,13) <> 'ops_stock_v1_' THEN RETURN NULL; END IF;
    changeset := '{"stock":{"before":null,"after":"changed"}}'::jsonb;
  END IF;
  IF current_setting('role', true) = 'service_role' THEN
    header := coalesce(nullif(current_setting('pressfarm.actor',true),''),
      nullif(current_setting('request.headers',true),'')::jsonb->>'x-pf-actor');
    IF header ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN who := header::uuid; END IF;
  END IF;
  FOREACH k IN ARRAY ARRAY['restaurant_id','order_id','delivery_date','delivery_id','quantity_requested',
     'quantity_fulfilled','quantity','unit','unit_type','pick_credit','is_shorted','picked_at','packed_at',
     'dropped_at','replacement_item_id','replacement_quantity','received_at','closed_at','status','is_bonus',
     'assigned_to','assignee_ids','due_date','completed_at','location_place','planting_id','item_id','availability_item_id'] LOOP
    IF prior->k IS DISTINCT FROM fresh->k AND (prior->>k IS NOT NULL OR fresh->>k IS NOT NULL) THEN
      changeset := changeset || jsonb_build_object(k,jsonb_build_object('before',prior->k,'after',fresh->k));
    END IF;
  END LOOP;
  IF changeset = '{}' AND TG_OP = 'UPDATE' THEN
    IF (prior - 'updated_at' - 'field_version') = (fresh - 'updated_at' - 'field_version') THEN RETURN NULL; END IF;
    changeset := '{"details":{"before":null,"after":"changed"}}';
  END IF;
  INSERT INTO public.field_activity(actor_id,entity,record_key,action,changes)
    VALUES(who,TG_TABLE_NAME,ref,lower(TG_OP),changeset);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.record_field_activity() FROM PUBLIC, anon, authenticated;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['orders','order_items','deliveries','delivery_items','farm_tasks','farm_settings','planting_harvests'] LOOP
    EXECUTE format('CREATE TRIGGER field_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.record_field_activity()', t);
  END LOOP;
END $$;

-- Keep the chef RPC and its kitchen/day lock. An addition to an already
-- picked line reopens just the difference, including repeated additions.
CREATE FUNCTION public.reconcile_field_progress() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  credit numeric;
  operation uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_user = 'authenticated' AND (OLD.picked_at IS NOT NULL OR OLD.pick_credit > 0 OR OLD.is_shorted
        OR OLD.received_at IS NOT NULL OR OLD.packed_at IS NOT NULL) THEN
      RAISE EXCEPTION 'HARVEST_STARTED';
    END IF;
    RETURN OLD;
  END IF;
  IF current_user = 'service_role' THEN
    operation := nullif(current_setting('pressfarm.operation',true),'')::uuid;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.field_version := gen_random_uuid();
    NEW.packed_at := NULL;
    NEW.dropped_at := NULL;
    IF TG_TABLE_NAME = 'order_items' THEN
      NEW.pick_credit := 0;
      IF current_user = 'authenticated' THEN NEW.picked_at := NULL; NEW.received_at := NULL; END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF current_user = 'authenticated' AND (OLD.packed_at, OLD.dropped_at, OLD.received_at)
      IS DISTINCT FROM (NEW.packed_at, NEW.dropped_at, NEW.received_at) THEN RAISE EXCEPTION 'FIELD_FORBIDDEN'; END IF;
  NEW.field_version := coalesce(operation,gen_random_uuid());
  IF TG_TABLE_NAME = 'order_items' THEN
    IF current_user = 'authenticated' AND (OLD.pick_credit,OLD.picked_at) IS DISTINCT FROM (NEW.pick_credit,NEW.picked_at)
       THEN RAISE EXCEPTION 'FIELD_FORBIDDEN'; END IF;
    IF (OLD.received_at IS NOT NULL OR OLD.dropped_at IS NOT NULL)
      AND (NEW.availability_item_id,NEW.unit_type,NEW.size_label,NEW.color_key,NEW.variety_key,NEW.menu_section,
           NEW.order_id,NEW.quantity_requested,NEW.is_shorted,NEW.replacement_quantity,NEW.replacement_label,
           NEW.replacement_item_id,NEW.replacement_unit,NEW.picked_at)
       IS DISTINCT FROM (OLD.availability_item_id,OLD.unit_type,OLD.size_label,OLD.color_key,OLD.variety_key,OLD.menu_section,
           OLD.order_id,OLD.quantity_requested,OLD.is_shorted,OLD.replacement_quantity,OLD.replacement_label,
           OLD.replacement_item_id,OLD.replacement_unit,OLD.picked_at) THEN RAISE EXCEPTION 'HARVEST_STARTED'; END IF;
    IF (OLD.received_at IS NOT NULL OR OLD.dropped_at IS NOT NULL) AND OLD.is_shorted
       AND NEW.quantity_fulfilled IS DISTINCT FROM OLD.quantity_fulfilled THEN RAISE EXCEPTION 'HARVEST_STARTED'; END IF;
    IF (NEW.availability_item_id,NEW.unit_type,NEW.size_label,NEW.color_key,NEW.variety_key,NEW.order_id,NEW.menu_section)
       IS DISTINCT FROM (OLD.availability_item_id,OLD.unit_type,OLD.size_label,OLD.color_key,OLD.variety_key,OLD.order_id,OLD.menu_section) THEN
      NEW.pick_credit := 0; NEW.picked_at := NULL; NEW.packed_at := NULL; NEW.dropped_at := NULL;
    ELSIF NEW.quantity_requested IS DISTINCT FROM OLD.quantity_requested THEN
      IF OLD.received_at IS NOT NULL OR OLD.dropped_at IS NOT NULL OR OLD.is_shorted THEN RAISE EXCEPTION 'HARVEST_STARTED'; END IF;
      credit := CASE WHEN OLD.picked_at IS NOT NULL THEN OLD.quantity_requested ELSE OLD.pick_credit END;
      NEW.pick_credit := least(credit,NEW.quantity_requested);
      NEW.picked_at := CASE WHEN credit >= NEW.quantity_requested THEN coalesce(OLD.picked_at,clock_timestamp()) END;
      NEW.packed_at := NULL; NEW.dropped_at := NULL;
      IF NOT coalesce(NEW.is_shorted,false) THEN NEW.quantity_fulfilled := NULL; END IF;
    ELSIF NEW.picked_at IS DISTINCT FROM OLD.picked_at THEN
      -- The previous completed amount survives checking and undoing an addition.
      NEW.pick_credit := CASE WHEN OLD.pick_credit < NEW.quantity_requested THEN OLD.pick_credit ELSE 0 END;
      NEW.packed_at := NULL; NEW.dropped_at := NULL;
    END IF;
    IF (OLD.is_shorted,OLD.replacement_item_id,OLD.replacement_quantity,OLD.replacement_label,OLD.replacement_unit)
       IS DISTINCT FROM (NEW.is_shorted,NEW.replacement_item_id,NEW.replacement_quantity,NEW.replacement_label,NEW.replacement_unit)
       OR (NEW.is_shorted AND NEW.quantity_fulfilled IS DISTINCT FROM OLD.quantity_fulfilled) THEN
      NEW.packed_at := NULL; NEW.dropped_at := NULL;
      NEW.picked_at := NULL; NEW.pick_credit := 0;
    END IF;
  ELSIF (NEW.item_id,NEW.unit,NEW.quantity,NEW.delivery_id) IS DISTINCT FROM (OLD.item_id,OLD.unit,OLD.quantity,OLD.delivery_id) THEN
    NEW.packed_at := NULL; NEW.dropped_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.reconcile_field_progress() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER field_progress BEFORE INSERT OR UPDATE OR DELETE ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.reconcile_field_progress();
CREATE TRIGGER field_progress BEFORE INSERT OR UPDATE ON public.delivery_items
  FOR EACH ROW EXECUTE FUNCTION public.reconcile_field_progress();

-- No delayed calendar insert may resurrect an undone check. Keep measured
-- and manager-corrected rows in place. Only untouched auto-estimates follow
-- the order. A manager correction may have a blank note.
ALTER TABLE public.planting_harvests ADD COLUMN field_estimate boolean;
CREATE FUNCTION public.guard_field_estimate() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE target numeric;
BEGIN
  IF TG_OP='UPDATE' THEN
    NEW.field_estimate := pg_trigger_depth() > 1 AND
      coalesce(nullif(current_setting('pressfarm.adjusting',true),''),'no')='yes';
  ELSIF NEW.source='pick' AND NEW.order_item_id IS NOT NULL AND current_user='service_role' THEN
    SELECT quantity_requested INTO target FROM public.order_items
      WHERE id=NEW.order_item_id AND picked_at IS NOT NULL AND NOT coalesce(is_shorted,false) FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF NEW.notes IS NULL THEN NEW.quantity := target; NEW.field_estimate := true; END IF;
  ELSE
    NEW.field_estimate := false;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_field_estimate() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER field_estimate BEFORE INSERT OR UPDATE ON public.planting_harvests
  FOR EACH ROW EXECUTE FUNCTION public.guard_field_estimate();

CREATE FUNCTION public.adjust_field_estimate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE target numeric;
BEGIN
  IF (NEW.picked_at,NEW.is_shorted,NEW.quantity_fulfilled,NEW.pick_credit,NEW.quantity_requested)
    IS NOT DISTINCT FROM (OLD.picked_at,OLD.is_shorted,OLD.quantity_fulfilled,OLD.pick_credit,OLD.quantity_requested)
    THEN RETURN NULL; END IF;
  target := CASE WHEN NEW.is_shorted THEN coalesce(NEW.quantity_fulfilled,0)
    WHEN NEW.picked_at IS NOT NULL THEN NEW.quantity_requested ELSE NEW.pick_credit END;
  IF target <= 0 THEN
    DELETE FROM public.planting_harvests h WHERE h.order_item_id=NEW.id AND h.source='pick'
      AND h.notes IS NULL AND coalesce(h.field_estimate,h.created_at=h.updated_at);
  ELSE
    PERFORM set_config('pressfarm.adjusting','yes',true);
    UPDATE public.planting_harvests h SET quantity=target WHERE h.order_item_id=NEW.id AND h.source='pick'
      AND h.notes IS NULL AND coalesce(h.field_estimate,h.created_at=h.updated_at)
      AND h.quantity<>target AND (h.unit=NEW.unit_type OR NEW.unit_type IS NULL);
    PERFORM set_config('pressfarm.adjusting','no',true);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.adjust_field_estimate() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER adjust_field_estimate AFTER UPDATE ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.adjust_field_estimate();

-- One atomic change per tap. Lock parents before children in a stable order.
-- The token doubles as the version of every affected line, allowing a queued
-- undo to depend on exactly the check it reverses. A retry cannot reapply it.
CREATE FUNCTION public.apply_field_change(p_actor uuid, p_date date, p_token uuid,
  p_stage text, p_checked boolean, p_lines jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  payload_in jsonb := jsonb_build_array(p_date,p_stage,p_checked,p_lines);
  n int;
  ids uuid[];
  extras uuid[];
  stamp timestamptz := CASE WHEN p_checked THEN clock_timestamp() END;
  matched int := 0;
  line record;
  old_receipt public.field_receipts%ROWTYPE;
BEGIN
  IF p_stage NOT IN ('pick','pack','drop') OR p_stage IS NULL OR p_actor IS NULL OR p_date IS NULL
    OR p_checked IS NULL OR p_token IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'FIELD_INVALID'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_actor AND is_active AND
    (role='admin' OR (role='harvester' AND p_stage='pick'))) THEN RAISE EXCEPTION 'FIELD_FORBIDDEN'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_token::text,0));
  SELECT * INTO old_receipt FROM public.field_receipts WHERE token=p_token;
  IF FOUND THEN
    IF old_receipt.actor_id <> p_actor OR old_receipt.payload <> payload_in THEN RAISE EXCEPTION 'FIELD_CHANGED'; END IF;
    RETURN jsonb_build_object('replayed',true,'updated',jsonb_array_length(p_lines));
  END IF;
  SELECT count(DISTINCT id),array_agg(id) FILTER (WHERE NOT bonus),array_agg(id) FILTER (WHERE bonus)
    INTO n,ids,extras FROM jsonb_to_recordset(p_lines) l(id uuid,bonus boolean);
  IF n <> jsonb_array_length(p_lines) OR (p_stage='pick' AND extras IS NOT NULL) THEN RAISE EXCEPTION 'FIELD_INVALID'; END IF;
  PERFORM set_config('pressfarm.actor',p_actor::text,true);
  PERFORM set_config('pressfarm.operation',p_token::text,true);
  PERFORM 1 FROM public.orders o WHERE o.delivery_date=p_date AND EXISTS
    (SELECT 1 FROM public.order_items li WHERE li.order_id=o.id AND li.id=ANY(ids)) ORDER BY o.id FOR UPDATE;
  PERFORM 1 FROM public.deliveries d WHERE d.delivery_date=p_date ORDER BY d.id FOR UPDATE;
  FOR line IN
    SELECT li.*, l.version AS expected, l.qty AS qty FROM public.order_items li
    JOIN public.orders o ON li.order_id=o.id
    JOIN jsonb_to_recordset(p_lines) l(id uuid, version uuid, qty numeric, bonus boolean) ON li.id=l.id AND NOT l.bonus
    WHERE o.delivery_date=p_date AND (o.status IN ('submitted','in_progress') OR (p_stage <> 'pick' AND o.status='fulfilled'))
      AND NOT EXISTS (SELECT 1 FROM public.deliveries d WHERE d.restaurant_id=o.restaurant_id AND d.delivery_date=p_date
        AND (d.closed_at IS NOT NULL OR d.status::text IN ('finalized','closed')))
    ORDER BY li.id FOR UPDATE OF li
  LOOP
    IF line.field_version IS DISTINCT FROM line.expected OR line.quantity_requested IS DISTINCT FROM line.qty
        OR line.received_at IS NOT NULL THEN RAISE EXCEPTION 'FIELD_CHANGED'; END IF;
    IF p_stage='pick' THEN
      IF line.is_shorted OR line.packed_at IS NOT NULL OR (line.picked_at IS NOT NULL)=p_checked THEN RAISE EXCEPTION 'FIELD_CHANGED'; END IF;
    ELSE
      IF NOT coalesce(line.is_shorted,false) AND line.picked_at IS NULL THEN RAISE EXCEPTION 'FIELD_CHANGED'; END IF;
      IF line.is_shorted AND coalesce(line.quantity_fulfilled,0)<=0 AND line.replacement_item_id IS NULL AND nullif(trim(line.replacement_label),'') IS NULL THEN RAISE EXCEPTION 'FIELD_CHANGED'; END IF;
      IF p_stage='pack' AND (line.dropped_at IS NOT NULL OR (line.packed_at IS NOT NULL)=p_checked) THEN RAISE EXCEPTION 'FIELD_CHANGED'; END IF;
      IF p_stage='drop' AND (line.packed_at IS NULL OR (line.dropped_at IS NOT NULL)=p_checked) THEN RAISE EXCEPTION 'FIELD_CHANGED'; END IF;
    END IF;
    matched := matched+1;
  END LOOP;
  FOR line IN
    SELECT li.*, l.version AS expected,l.qty AS qty FROM public.delivery_items li
    JOIN public.deliveries d ON li.delivery_id=d.id
    JOIN jsonb_to_recordset(p_lines) l(id uuid,version uuid,qty numeric,bonus boolean) ON li.id=l.id AND l.bonus
    WHERE d.delivery_date=p_date AND d.closed_at IS NULL AND d.status::text NOT IN ('finalized','closed') AND li.is_bonus
    ORDER BY li.id FOR UPDATE OF li
  LOOP
    IF line.field_version IS DISTINCT FROM line.expected OR line.quantity IS DISTINCT FROM line.qty OR line.received_at IS NOT NULL
      OR (p_stage='pack' AND (line.dropped_at IS NOT NULL OR (line.packed_at IS NOT NULL)=p_checked))
      OR (p_stage='drop' AND (line.packed_at IS NULL OR (line.dropped_at IS NOT NULL)=p_checked)) THEN RAISE EXCEPTION 'FIELD_CHANGED'; END IF;
    matched := matched+1;
  END LOOP;
  IF matched <> n THEN RAISE EXCEPTION 'FIELD_CHANGED'; END IF;
  IF p_stage='pick' THEN
    UPDATE public.order_items SET picked_at=stamp WHERE id=ANY(ids);
  ELSIF p_stage='pack' THEN
    UPDATE public.order_items SET packed_at=stamp WHERE id=ANY(ids);
    UPDATE public.delivery_items SET packed_at=stamp WHERE id=ANY(extras);
  ELSE
    UPDATE public.order_items SET dropped_at=stamp WHERE id=ANY(ids);
    UPDATE public.delivery_items SET dropped_at=stamp WHERE id=ANY(extras);
  END IF;
  INSERT INTO public.field_receipts(token,actor_id,payload) VALUES(p_token,p_actor,payload_in);
  RETURN jsonb_build_object('updated',n,'replayed',false);
END;
$$;
REVOKE ALL ON FUNCTION public.apply_field_change(uuid,date,uuid,text,boolean,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_field_change(uuid,date,uuid,text,boolean,jsonb) TO service_role;
COMMIT;
