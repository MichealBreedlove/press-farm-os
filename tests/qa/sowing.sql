-- Only the empty PostgreSQL CI database. No application credentials.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() <> 'sowing_qa' or to_regclass('public.plantings') is not null then
    raise exception 'Requires the blank sowing_qa test database';
  end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
\ir demand-units.sql
create table profiles(id uuid primary key, role text, is_active boolean);
create table items(id uuid primary key, farm_id uuid, name text, category text, unit_type text,
  seasonal_months integer[], standard_tasks jsonb, is_archived boolean,
  recurring_sow_active boolean default false, recurring_sow_interval_days integer, recurring_sow_anchor_date date);
create table microgreen_crops(id uuid primary key, farm_id uuid, item_id uuid, is_active boolean, name text, variety text);
create table microgreen_batches(id uuid primary key, crop_id uuid, sow_date date);
create table farm_settings(farm_id uuid, key text, value text);
create table plantings(id uuid primary key, farm_id uuid, item_id uuid, crop_name text, variety text, category text,
  status text, season int, planting_stock text, growing_location text, sow_date date, transplant_date date,
  harvest_start date, harvest_end date, termination_date date, harvest_size text, days_to_maturity int,
  quantity int, quantity_unit text, bed_feet numeric, location_place text, location_quadrant int, location_rows text,
  tasks_on boolean, task_assignee_ids uuid[], notes text);
create type farm_task_source as enum('planting','manual');
create type farm_task_type as enum('sow','transplant','terminate','maintenance');
create table farm_tasks(id uuid primary key default gen_random_uuid(), farm_id uuid, title text not null,
  title_es text, description text, description_es text, type farm_task_type, source farm_task_source, source_ref jsonb,
  generator_key text unique, due_date date, priority int, status text, item_id uuid, location_place text,
  location_quadrant int, location_rows text, planting_id uuid references plantings(id), planting_step text,
  microgreen_crop_id uuid, assignee_ids uuid[], assigned_to uuid);
grant all on all tables in schema public to service_role;
\ir ../../supabase/migrations/127_sowing_approval.sql
\ir ../../supabase/migrations/130_task_due_kind.sql
\ir ../../supabase/migrations/132_sowing_task_windows.sql
\ir ../../supabase/migrations/134_sowing_transplant_counts.sql
set local role service_role;
do $$
declare
  day0 date := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  owner_id uuid := gen_random_uuid();
  hand_id uuid := gen_random_uuid();
  farm_id uuid := gen_random_uuid();
  item_id uuid := gen_random_uuid();
  planting_id uuid := gen_random_uuid();
  recipe_id uuid := gen_random_uuid();
  snapshot jsonb;
  plan jsonb;
  job jsonb;
  row_data jsonb;
begin
  if has_function_privilege('authenticated','public.approve_sowing_plan_v1(jsonb)','execute')
    or has_function_privilege('anon','public.approve_sowing_plan_v1(jsonb)','execute') then
    raise exception 'Service-only grants missing';
  end if;
  insert into profiles values(owner_id,'admin',true),(hand_id,'harvester',true);
  insert into items values(item_id,farm_id,'Basil','herbs_leaves','sm',array[6],'[]',false);
  insert into farm_settings values(farm_id,'field_layout','measured');
  snapshot := jsonb_build_object('layout','measured','fields','[]'::jsonb,'fieldTasks','[]'::jsonb,'recipes','[]'::jsonb,
    'item',(select to_jsonb(i) - 'farm_id' - 'is_archived' from items i));
  row_data := jsonb_build_object('id',planting_id,'farm_id',farm_id,'item_id',item_id,'crop_name','Basil',
    'sow_date',day0,'harvest_start',day0+20,'harvest_end',day0+26,'termination_date',day0+26,'quantity',3,
    'bed_feet',3,'location_quadrant',1,'location_rows','2');
  job := jsonb_build_object('farm_id',farm_id,'planting_id',planting_id,'planting_step','sow','title','Sow basil',
    'type','sow','source','planting','item_id',item_id,'due_date',day0,'priority',2);
  plan := jsonb_build_object('actor',owner_id,'person',hand_id,'farm',farm_id,'today',day0,'trays',false,
    'snapshot',snapshot,'plantings',jsonb_build_array(row_data),'tasks',jsonb_build_array(job));
  if approve_sowing_plan_v1(plan || jsonb_build_object('actor',hand_id)) then raise exception 'Non-manager approval'; end if;
  update profiles set is_active=false where id=hand_id;
  if approve_sowing_plan_v1(plan) then raise exception 'Inactive assignee'; end if;
  update profiles set is_active=true where id=hand_id;
  update farm_settings set value='changed';
  if approve_sowing_plan_v1(plan) then raise exception 'Layout mismatch'; end if;
  update farm_settings set value='measured';
  insert into farm_tasks(farm_id,item_id,title,type,source,status,due_date)
    values(farm_id,item_id,'Another sowing','sow','manual','open',day0);
  if approve_sowing_plan_v1(plan) then raise exception 'Concurrent sow task was ignored'; end if;
  -- Same job and deadline as the reviewed state, changed from one day to a week.
  update farm_tasks set due_date=day0+3,due_kind='week' where title='Another sowing';
  if approve_sowing_plan_v1(jsonb_set(plan,'{snapshot,fieldTasks}',
     (select jsonb_agg(jsonb_build_object('id',id,'due_date',due_date)) from farm_tasks))) then
    raise exception 'Week overlapping the scheduled sowing was ignored';
  end if;
  delete from farm_tasks where title='Another sowing';
  update items set recurring_sow_active=true, recurring_sow_interval_days=7;
  if approve_sowing_plan_v1(plan) then raise exception 'Recurring schedule changed during review'; end if;
  update items set recurring_sow_active=false, recurring_sow_interval_days=null;
  begin
    perform approve_sowing_plan_v1(plan || jsonb_build_object('tasks',jsonb_build_array(job - 'title')));
    raise exception 'Missing title should abort both writes';
  exception when not_null_violation then null;
  end;
  if exists(select 1 from plantings) or exists(select 1 from farm_tasks) then raise exception 'Partial save'; end if;
  if approve_sowing_plan_v1(plan) is not true then raise exception 'Valid plan failed'; end if;
  if approve_sowing_plan_v1(plan) then raise exception 'Duplicate/stale snapshot'; end if;
  if (select count(*) from plantings where task_assignee_ids=array[hand_id] and status='planned') <> 1
     or (select count(*) from farm_tasks where assigned_to=hand_id and status='open') <> 1 then
    raise exception 'Assignment missing';
  end if;

  insert into microgreen_crops values(recipe_id,farm_id,item_id,true,'Basil micros',null);
  snapshot := jsonb_build_object('batches','[]'::jsonb,'trayTasks','[]'::jsonb,'item',snapshot->'item',
    'recipes',jsonb_build_array(jsonb_build_object('id',recipe_id,'name','Basil micros','variety',null)));
  job := (job - 'planting_id' - 'planting_step') || jsonb_build_object('source','manual','microgreen_crop_id',recipe_id);
  plan := plan || jsonb_build_object('trays',true,'snapshot',snapshot,'plantings','[]'::jsonb,'tasks',jsonb_build_array(job));
  if approve_sowing_plan_v1(plan) then raise exception 'Farm hand assigned tray work'; end if;
  plan := plan || jsonb_build_object('person',owner_id);
  insert into farm_tasks(farm_id,microgreen_crop_id,title,type,source,status,due_date,due_kind)
    values(farm_id,recipe_id,'Monthly trays','sow','manual','open',(date_trunc('month',day0)+interval '1 month - 1 day')::date,'month');
  if approve_sowing_plan_v1(jsonb_set(plan,'{snapshot,trayTasks}',
      (select jsonb_agg(jsonb_build_object('id',id,'due_date',due_date,'microgreen_crop_id',microgreen_crop_id))
       from farm_tasks where title='Monthly trays'))) then
    raise exception 'Month overlapping the scheduled tray task was ignored';
  end if;
  delete from farm_tasks where title='Monthly trays';
  if approve_sowing_plan_v1(plan) is not true then raise exception 'Valid owner task failed'; end if;
  if approve_sowing_plan_v1(plan) then raise exception 'Duplicate tray work'; end if;
  if (select count(*) from farm_tasks where assigned_to=owner_id and microgreen_crop_id=recipe_id) <> 1
     or exists(select 1 from microgreen_batches) then raise exception 'Unexpected tray side effect'; end if;
end $$;

-- Separate farm to exercise counted transplants alongside the v1 fixtures.
do $$
declare
  d date := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  manager uuid := gen_random_uuid();
  worker uuid := gen_random_uuid();
  farm uuid := gen_random_uuid();
  crop uuid := gen_random_uuid();
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  next_id uuid := gen_random_uuid();
  base jsonb;
  pieces jsonb;
  jobs jsonb;
  plan jsonb;
  bad jsonb;
begin
  if not has_function_privilege('service_role','public.approve_sowing_plan_v2(jsonb)','execute')
    or has_function_privilege('authenticated','public.approve_sowing_plan_v2(jsonb)','execute')
    or has_function_privilege('anon','public.approve_sowing_plan_v2(jsonb)','execute') then
    raise exception 'Counted transplants must be service-only';
  end if;
  insert into profiles values(manager,'admin',true),(worker,'head_farmhand',true);
  insert into items values(crop,farm,'Basil','herbs_leaves','sm',array[6],'[]',false);
  insert into farm_settings values(farm,'field_layout','measured');
  base := jsonb_build_object('farm_id',farm,'item_id',crop,'crop_name','Basil','location_quadrant',1,
    'sow_date',d,'transplant_date',d+21,'harvest_start',d+45,'harvest_end',d+51,'termination_date',d+51,
    'quantity_unit','plants');
  pieces := jsonb_build_array(
    base || jsonb_build_object('id',first_id,'location_rows','14','quantity',18,'bed_feet',9),
    base || jsonb_build_object('id',second_id,'location_rows','15','quantity',6,'bed_feet',3));
  select jsonb_agg(jsonb_build_object('farm_id',farm,'item_id',crop,'planting_id',p->>'id','source','planting',
    'type',kind,'planting_step',step,'due_date',p->>date_key,'title',step || ' basil','priority',2) order by ord,idx)
    into jobs from jsonb_array_elements(pieces) with ordinality as r(p,ord)
    cross join (values (1,'sow','sow','sow_date'),(2,'transplant','transplant','transplant_date'),
                       (3,'pull','terminate','termination_date')) as steps(idx,step,kind,date_key);
  plan := jsonb_build_object('actor',manager,'person',worker,'farm',farm,'today',d,'trays',false,
    'plantings',pieces,'tasks',jobs,'snapshot',jsonb_build_object(
      'layout','measured','fields','[]'::jsonb,'fieldTasks','[]'::jsonb,'recipes','[]'::jsonb,
      'item',(select to_jsonb(i) - 'farm_id' - 'is_archived' from items i where i.id=crop)));

  for bad in select test from (values
    (jsonb_set(plan,'{actor}',to_jsonb(worker))),
    (jsonb_set(plan,'{trays}','true')),
    (jsonb_set(plan,'{plantings}','[]')),
    (jsonb_set(plan,'{snapshot,layout}','"stale"')),
    (jsonb_set(plan,'{plantings,1,quantity_unit}','"row_ft"')),
    (plan #- '{plantings,0,quantity}'),
    (jsonb_set(plan,'{plantings,0,quantity}','0')),
    (jsonb_set(plan,'{plantings,1,quantity}','-1')),
    (jsonb_set(plan,'{plantings,1,quantity}','1000001')),
    (jsonb_set(plan,'{plantings,1,quantity}','6.1')),
    (jsonb_set(plan,'{plantings,1,quantity}','"6"')),
    (jsonb_set(plan,'{plantings,1,bed_feet}','0')),
    (jsonb_set(plan,'{plantings,0,bed_feet}','9.01')),
    (plan #- '{plantings,1,transplant_date}'),
    (jsonb_set(plan,'{plantings,0,harvest_start}',to_jsonb(d+21))),
    (jsonb_set(jsonb_set(plan,'{plantings,0,transplant_date}',to_jsonb(d)),'{tasks,1,due_date}',to_jsonb(d))),
    (plan #- '{tasks,0}'),
    (plan #- '{tasks,4}'),
    (jsonb_set(plan,'{tasks,3,due_date}',to_jsonb(d+1))),
    (jsonb_set(plan,'{tasks,4,due_date}',to_jsonb(d+22))),
    (jsonb_set(plan,'{tasks,4,type}','"maintenance"')),
    (jsonb_set(plan,'{tasks}',jobs || jsonb_build_array(jobs->4)))
  ) as cases(test) loop
    if approve_sowing_plan_v2(bad) is not false then raise exception 'Invalid transplant plan accepted: %', bad; end if;
  end loop;
  insert into farm_tasks(farm_id,item_id,title,type,source,status,due_date,due_kind)
    values(farm,crop,'Week conflict','sow','manual','open',d+3,'week');
  if approve_sowing_plan_v2(jsonb_set(plan,'{snapshot,fieldTasks}',
      (select jsonb_agg(jsonb_build_object('id',id,'due_date',due_date)) from farm_tasks where farm_id=farm))) then
    raise exception 'Overlapping sow week allowed for transplants';
  end if;
  delete from farm_tasks where farm_id=farm and title='Week conflict';
  begin
    perform approve_sowing_plan_v2(plan #- '{tasks,4,title}');
    raise exception 'Invalid transplant task should abort all writes';
  exception when not_null_violation then null;
  end;
  if exists (select from plantings where farm_id=farm) or exists (select from farm_tasks where farm_id=farm) then
    raise exception 'Partial transplant save';
  end if;

  if approve_sowing_plan_v2(plan) is not true then raise exception 'Split transplant plan failed'; end if;
  if approve_sowing_plan_v2(plan) is not false then raise exception 'Stale transplant retry'; end if;
  if (select count(*) from plantings where farm_id=farm and status='planned' and quantity_unit='plants'
      and task_assignee_ids=array[worker] and ((id=first_id and quantity=18 and bed_feet=9)
        or (id=second_id and quantity=6 and bed_feet=3))) <> 2
    or (select count(*) from farm_tasks where farm_id=farm) <> 6
    or (select count(*) from farm_tasks where farm_id=farm and assigned_to=worker and status='open'
      and planting_id in (first_id,second_id) and ((type='sow' and due_date=d)
        or (type='transplant' and due_date=d+21))) <> 4 then
    raise exception 'Count, footage or assigned transplant tasks changed';
  end if;

  -- A later v1 direct sow must compare the committed seedling counts and
  -- footage in its own locked snapshot. Neither earlier row may change.
  plan := jsonb_set(plan,'{snapshot,fields}',(select jsonb_agg(to_jsonb(p) order by p.id) from (
    select id,crop_name,item_id,variety,status,sow_date,transplant_date,harvest_start,harvest_end,termination_date,
      bed_feet,quantity,quantity_unit,location_place,location_quadrant,location_rows,harvest_size
      from plantings where farm_id=farm
  ) p));
  plan := jsonb_set(plan,'{snapshot,fieldTasks}',(select jsonb_agg(jsonb_build_object('id',id,'due_date',due_date)
    order by id) from farm_tasks where farm_id=farm and type='sow'));
  plan := plan || jsonb_build_object('plantings',jsonb_build_array(((pieces->0) - 'transplant_date') ||
    jsonb_build_object('id',next_id,'sow_date',d+60,'harvest_start',d+90,'harvest_end',d+96,'termination_date',d+96,
      'quantity',9,'quantity_unit','row_ft')),
    'tasks',jsonb_build_array((jobs->0) || jsonb_build_object('planting_id',next_id,'due_date',d+60)));
  if approve_sowing_plan_v1(jsonb_set(plan,'{snapshot,fields,0,quantity}','999')) then
    raise exception 'Stale transplant count ignored by v1';
  end if;
  if approve_sowing_plan_v1(plan) is not true then raise exception 'Fresh v1 snapshot failed after v2'; end if;
  if not exists (select from plantings where id=next_id and quantity_unit='row_ft' and quantity=9 and bed_feet=9)
    or (select sum(quantity) from plantings where id in (first_id,second_id) and quantity_unit='plants') is distinct from 24 then
    raise exception 'Unexpected change to saved planting units';
  end if;
end $$;

-- Preserve the synthetic rows for a dump/restore only in the fresh CI database.
\if :{?retain_fixture}
commit;
\else
rollback;
\endif
