\set ON_ERROR_STOP on
-- Run only inside the disposable Postgres CI service, in a fresh produce_qa DB.
DO $$
BEGIN
  IF current_database() <> 'produce_qa' OR to_regclass('public.items') IS NOT NULL THEN
    RAISE EXCEPTION 'Disposable produce_qa database required';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END;
$$;

CREATE TABLE public.farms(id uuid PRIMARY KEY);
CREATE TABLE public.items(id uuid PRIMARY KEY,farm_id uuid,name text,unit_type text,yield_unit text,is_archived boolean);
CREATE TABLE public.profiles(id uuid PRIMARY KEY,role text,is_active boolean,full_name text);
\ir ../../supabase/migrations/128_produce_inventory.sql

DO $$
DECLARE
  farm uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  other_user uuid := gen_random_uuid();
  item uuid := gen_random_uuid();
  token uuid := gen_random_uuid();
  fn text := 'public.record_produce_movement(uuid,uuid,uuid,uuid,text,text,numeric,text,integer)';
  bad numeric;
BEGIN
  IF has_function_privilege('anon',fn,'EXECUTE') OR has_function_privilege('authenticated',fn,'EXECUTE')
    OR NOT has_function_privilege('service_role',fn,'EXECUTE')
    OR has_table_privilege('authenticated','public.produce_balances','SELECT')
    OR has_table_privilege('service_role','public.produce_movements','UPDATE')
    THEN RAISE EXCEPTION 'Unexpected grants'; END IF;

  INSERT INTO public.farms VALUES (farm);
  INSERT INTO public.profiles VALUES (actor,'admin',true,'Morgan'),(other_user,'admin',false,'Inactive');
  INSERT INTO public.items VALUES (item,farm,'Basil','bu, EA','lbs',false);

  BEGIN
    PERFORM record_produce_movement(farm,other_user,token,item,'ea','count',2,'',0);
    RAISE EXCEPTION 'Inactive admin accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PRODUCE_FORBIDDEN' THEN RAISE; END IF; END;
  BEGIN
    PERFORM record_produce_movement(gen_random_uuid(),actor,token,item,'ea','count',2,'',0);
    RAISE EXCEPTION 'Wrong farm accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PRODUCE_CHANGED' THEN RAISE; END IF; END;
  BEGIN
    PERFORM record_produce_movement(farm,actor,token,item,'kg','count',2,'',0);
    RAISE EXCEPTION 'Invalid unit accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PRODUCE_CHANGED' THEN RAISE; END IF; END;
  BEGIN
    PERFORM record_produce_movement(farm,actor,token,item,'bu','harvest',2,'',0);
    RAISE EXCEPTION 'Missing baseline accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PRODUCE_CHANGED' THEN RAISE; END IF; END;
  FOREACH bad IN ARRAY ARRAY[null::numeric,'NaN'::numeric,1000001,-1,0.0009] LOOP
    BEGIN
      PERFORM record_produce_movement(farm,actor,token,item,'bu','count',bad,'',0);
      RAISE EXCEPTION 'Bad quantity accepted';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PRODUCE_INVALID' THEN RAISE; END IF; END;
  END LOOP;

  PERFORM record_produce_movement(farm,actor,token,item,'lbs','count',2,'',0);
  PERFORM record_produce_movement(farm,actor,gen_random_uuid(),item,'ea','count',0,'',0);
  PERFORM record_produce_movement(farm,actor,gen_random_uuid(),item,'lbs','harvest',1.125,'',1);
  IF (record_produce_movement(farm,actor,token,item,'lbs','count',2,'',0)->>'replayed') IS DISTINCT FROM 'true'
    THEN RAISE EXCEPTION 'Lost response retry failed'; END IF;
  BEGIN
    PERFORM record_produce_movement(farm,actor,token,item,'lbs','use',1,'',2);
    RAISE EXCEPTION 'Changed payload accepted with reused token';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PRODUCE_CHANGED' THEN RAISE; END IF; END;
  BEGIN
    PERFORM record_produce_movement(farm,actor,gen_random_uuid(),item,'lbs','use',1,'',1);
    RAISE EXCEPTION 'Stale edit accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PRODUCE_CHANGED' THEN RAISE; END IF; END;
  BEGIN
    PERFORM record_produce_movement(farm,actor,gen_random_uuid(),item,'lbs','waste',1,' ',2);
    RAISE EXCEPTION 'Missing reason accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PRODUCE_INVALID' THEN RAISE; END IF; END;
  BEGIN
    PERFORM record_produce_movement(farm,actor,gen_random_uuid(),item,'lbs','use',3.126,'',2);
    RAISE EXCEPTION 'Overdraw accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PRODUCE_RANGE' THEN RAISE; END IF; END;

  UPDATE public.items SET is_archived=true;
  PERFORM record_produce_movement(farm,actor,gen_random_uuid(),item,'lbs','use',2,'Kitchen',2);
  PERFORM record_produce_movement(farm,actor,gen_random_uuid(),item,'lbs','waste',1.125,'Spoiled',3);
  IF (SELECT count(*) FROM produce_movements) <> 5 OR (SELECT count(*) FROM produce_balances) <> 2
    OR EXISTS (SELECT FROM produce_balances WHERE amount<>0)
    OR NOT EXISTS (SELECT FROM produce_movements WHERE action='waste' AND before_qty=1.125
      AND after_qty=0 AND actor_id=actor AND actor_name='Morgan' AND revision=4 AND note='Spoiled')
    THEN RAISE EXCEPTION 'Inventory totals or audit incorrect'; END IF;
END;
$$;
