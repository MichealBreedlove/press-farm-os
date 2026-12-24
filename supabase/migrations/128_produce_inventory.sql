-- A physical stock count is the baseline. Picks, orders, extras, deliveries and
-- planting harvests never trigger a movement or backfill this separate ledger.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.produce_balances (
  farm_id uuid NOT NULL REFERENCES public.farms(id),
  item_id uuid NOT NULL,
  item_name text NOT NULL,
  unit text NOT NULL CHECK (unit ~ '^[a-z][a-z0-9_/-]{0,23}$'),
  amount numeric(10,3) NOT NULL CHECK (amount BETWEEN 0 AND 1000000),
  revision integer NOT NULL CHECK (revision >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (farm_id,item_id,unit)
);

-- Keep account and catalog snapshots. Renaming, deactivating or retiring
-- an account or crop cannot change old records or be blocked by this feature.
CREATE TABLE public.produce_movements (
  id uuid PRIMARY KEY,
  farm_id uuid NOT NULL,
  item_id uuid NOT NULL,
  unit text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  action text NOT NULL CHECK (action IN ('count','harvest','use','waste')),
  quantity numeric(10,3) NOT NULL CHECK (quantity BETWEEN 0 AND 1000000),
  before_qty numeric(10,3),
  after_qty numeric(10,3) NOT NULL CHECK (after_qty BETWEEN 0 AND 1000000),
  note text NOT NULL,
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  created_at timestamptz NOT NULL,
  UNIQUE (farm_id,item_id,unit,revision),
  FOREIGN KEY (farm_id,item_id,unit)
    REFERENCES public.produce_balances(farm_id,item_id,unit)
);
CREATE INDEX produce_recent ON public.produce_movements(farm_id,created_at DESC,id);

ALTER TABLE public.produce_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.produce_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.produce_balances, public.produce_movements FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.produce_balances, public.produce_movements TO service_role;

CREATE FUNCTION public.record_produce_movement(
  p_farm uuid, p_actor uuid, p_token uuid, p_item uuid, p_unit text,
  p_action text, p_quantity numeric, p_note text, p_expected integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  manager text;
  crop text;
  current_balance public.produce_balances%ROWTYPE;
  previous public.produce_movements%ROWTYPE;
  result_qty numeric;
  stamp timestamptz;
BEGIN
  SELECT coalesce(nullif(btrim(full_name),''),'Manager ' || left(id::text,8))
    INTO manager FROM public.profiles
    WHERE id=p_actor AND is_active AND role='admin';
  IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCE_FORBIDDEN'; END IF;
  IF p_farm IS NULL OR p_token IS NULL OR p_item IS NULL
      OR p_action IS NULL OR p_action NOT IN ('count','harvest','use','waste')
      OR p_unit IS NULL OR p_unit !~ '^[a-z][a-z0-9_/-]{0,23}$'
      OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 2147483646
      OR p_quantity IS NULL OR p_quantity NOT BETWEEN 0 AND 1000000
      OR p_quantity <> round(p_quantity,3) OR (p_action <> 'count' AND p_quantity=0)
      OR p_note IS NULL OR length(p_note) > 160 OR p_note ~ '[[:cntrl:]]'
      OR ((p_action='waste' OR (p_action='count' AND p_expected>0)) AND p_note !~ '[^[:space:]]')
  THEN RAISE EXCEPTION 'PRODUCE_INVALID'; END IF;

  IF p_expected=0 THEN
    SELECT i.name INTO crop FROM public.items i WHERE i.farm_id=p_farm AND i.id=p_item
      AND NOT i.is_archived AND EXISTS (
        SELECT FROM unnest(string_to_array(concat_ws(',',i.unit_type,i.yield_unit),',')) allowed(code)
        WHERE lower(btrim(code))=p_unit
      );
    IF FOUND AND p_action='count' THEN
      INSERT INTO public.produce_balances(farm_id,item_id,item_name,unit,amount,revision)
        VALUES (p_farm,p_item,crop,p_unit,0,0) ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  -- Serialize only this farm, item and unit, including competing first counts.
  SELECT * INTO current_balance FROM public.produce_balances
    WHERE farm_id=p_farm AND item_id=p_item AND unit=p_unit FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCE_CHANGED'; END IF;

  SELECT * INTO previous FROM public.produce_movements WHERE id=p_token;
  IF FOUND THEN
    IF (previous.farm_id,previous.actor_id,previous.item_id,previous.unit,previous.action,
        previous.quantity,previous.note,previous.revision)
        IS DISTINCT FROM (p_farm,p_actor,p_item,p_unit,p_action,p_quantity,p_note,p_expected+1)
    THEN RAISE EXCEPTION 'PRODUCE_CHANGED'; END IF;
    RETURN jsonb_build_object('replayed',true);
  END IF;
  IF current_balance.revision <> p_expected OR (p_expected=0 AND p_action<>'count')
    THEN RAISE EXCEPTION 'PRODUCE_CHANGED'; END IF;

  result_qty := CASE p_action
    WHEN 'count' THEN p_quantity
    WHEN 'harvest' THEN current_balance.amount+p_quantity
    ELSE current_balance.amount-p_quantity END;
  IF result_qty NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'PRODUCE_RANGE'; END IF;
  stamp := clock_timestamp();
  INSERT INTO public.produce_movements
    (id,farm_id,item_id,unit,revision,action,quantity,before_qty,after_qty,note,actor_id,actor_name,created_at)
    VALUES (p_token,p_farm,p_item,p_unit,p_expected+1,p_action,p_quantity,
      CASE WHEN p_expected>0 THEN current_balance.amount END,result_qty,p_note,p_actor,manager,stamp);
  UPDATE public.produce_balances SET amount=result_qty, revision=p_expected+1, updated_at=stamp
    WHERE farm_id=p_farm AND item_id=p_item AND unit=p_unit;
  RETURN jsonb_build_object('replayed',false);
END;
$$;

REVOKE ALL ON FUNCTION public.record_produce_movement(uuid,uuid,uuid,uuid,text,text,numeric,text,integer)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_produce_movement(uuid,uuid,uuid,uuid,text,text,numeric,text,integer)
  TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
