-- Disposable PostgreSQL integration checks only.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() <> 'growing_qa' or to_regclass('public.plantings') is not null then
    raise exception 'Requires the empty growing_qa fixture database';
  end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;

create table plantings(id uuid primary key);
create table seeds(id uuid primary key, quantity_unit text);
create table seed_sowings(seed_id uuid references seeds(id) on delete cascade, planting_id uuid references plantings(id) on delete set null);
create table seed_germination_tests(seed_id uuid references seeds(id) on delete cascade);
create table planting_harvests(planting_id uuid references plantings(id) on delete cascade);
create table items(id uuid primary key, farm_id uuid);
create table microgreen_crops(id uuid primary key, farm_id uuid, is_continuous_harvest boolean);
create table microgreen_batches(id uuid primary key, crop_id uuid references microgreen_crops(id));
create type microgreen_tray_status as enum ('light', 'soaking', 'blackout', 'harvesting', 'lost', 'terminated');
create table microgreen_trays(id uuid primary key, batch_id uuid references microgreen_batches(id),
  status microgreen_tray_status, harvesting_start timestamptz, terminated_at timestamptz);
create table microgreen_harvests(id uuid primary key default gen_random_uuid(),
  tray_id uuid references microgreen_trays(id), yield_oz numeric, unit text,
  delivery_id uuid, restaurant_id uuid, notes text, harvested_at timestamptz);
create type farm_task_source as enum ('recurring-item','microgreens-auto','planting','manual');
create type farm_task_status as enum ('open','snoozed','completed','cancelled','superseded');
create type farm_task_type as enum ('sow','harvest','maintenance');
create table farm_tasks(id uuid primary key default gen_random_uuid(), farm_id uuid, title text not null,
  description text, title_es text, description_es text, type farm_task_type, source farm_task_source,
  source_ref jsonb default '{}', generator_key text unique, due_date date, priority int, status farm_task_status,
  snoozed_until date, superseded_at timestamptz, superseded_reason text, item_id uuid, assignee_ids uuid[],
  microgreen_crop_id uuid, microgreen_batch_id uuid, location_place text, location_quadrant int, location_rows text,
  planting_id uuid references plantings(id) on delete set null, starts_on date generated always as (due_date) stored);

\ir ../../supabase/migrations/137_growing_integrity.sql

do $$
declare
  farm uuid := gen_random_uuid();
  crop uuid := gen_random_uuid();
  worker uuid := gen_random_uuid();
  item uuid := gen_random_uuid();
  task jsonb;
  summary jsonb;
  request_id uuid := gen_random_uuid();
  batch uuid := gen_random_uuid();
  tray uuid := gen_random_uuid();
  lost uuid := gen_random_uuid();
  herb uuid := gen_random_uuid();
  herb_batch uuid := gen_random_uuid();
  regrowth uuid := gen_random_uuid();
  lot uuid := gen_random_uuid();
  tested uuid := gen_random_uuid();
  planting uuid := gen_random_uuid();
  unused uuid := gen_random_uuid();
begin
  insert into items values(item, farm);
  insert into microgreen_crops values(crop, farm, false),(herb, farm, true);
  insert into microgreen_batches values(batch, crop),(herb_batch, herb);
  insert into microgreen_trays(id,batch_id,status) values(tray,batch,'light'),(lost,batch,'lost'),(regrowth,herb_batch,'light');

  perform record_microgreen_cut(tray,4,'lg',null,null,null,request_id);
  perform record_microgreen_cut(tray,4,'lg',null,null,null,request_id);
  begin
    perform record_microgreen_cut(tray,5,'lg',null,null,null,request_id);
    raise exception 'A changed retry was accepted';
  exception when unique_violation then null; end;
  begin
    perform record_microgreen_cut(tray,4,'lg',null,null,null,gen_random_uuid());
    raise exception 'Second single cut was accepted';
  exception when check_violation then null; end;
  begin
    perform record_microgreen_cut(lost,4,'lg',null,null,null,gen_random_uuid());
    raise exception 'A lost tray was harvested';
  exception when check_violation then null; end;
  perform record_microgreen_cut(regrowth,2,'lg',null,null,null,gen_random_uuid());
  perform record_microgreen_cut(regrowth,3,'lg',null,null,null,gen_random_uuid());
  assert (select count(*) from microgreen_harvests where tray_id = tray) = 1;
  assert (select status from microgreen_trays where id = tray) = 'terminated';
  assert (select count(*) from microgreen_harvests where tray_id = lost) = 0;
  assert (select sum(yield_oz) from microgreen_harvests where tray_id = regrowth) = 5;
  assert (select status from microgreen_trays where id = regrowth) = 'harvesting';

  insert into seeds values (lot, 'packets'),(tested, 'g');
  insert into seed_sowings(seed_id) values (lot);
  insert into seed_germination_tests values (tested);
  begin
    delete from seeds where id = lot;
    raise exception 'Sowing record was deleted';
  exception when foreign_key_violation then null; end;
  begin
    delete from seeds where id = tested;
    raise exception 'Germination record was deleted';
  exception when foreign_key_violation then null; end;
  begin
    update seeds set quantity_unit = 'seeds' where id = lot;
    raise exception 'Unit changed after use';
  exception when check_violation then null; end;
  assert (select quantity_unit from seeds where id = lot) = 'packets';

  insert into plantings values(planting),(unused);
  insert into farm_tasks(title,source,status,planting_id) values ('Keep','planting','open',planting),('Retire','planting','open',unused);
  insert into planting_harvests values(planting);
  begin
    delete from plantings where id = planting;
    raise exception 'Harvested planting removed';
  exception when foreign_key_violation then null; end;
  assert (select status from farm_tasks where title='Keep') = 'open';
  assert (select count(*) from planting_harvests) = 1;
  delete from plantings where id = unused;
  assert (select status from farm_tasks where title='Retire') = 'superseded';

  task := jsonb_build_object('farm_id',farm,'title','Sow 4','source','microgreens-auto',
    'generator_key','mg:sow:a','type','sow','microgreen_crop_id',crop,'due_date','2026-12-30',
    'status','open','source_ref',jsonb_build_object('trays_to_sow',4));
  insert into farm_tasks(farm_id,title,status,source,generator_key)
    values(gen_random_uuid(),'Other farm','open','microgreens-auto','mg:sow:b'),
      (farm,'Keep complete','completed','microgreens-auto','mg:sow:c'),
      (farm,'Keep cancelled','cancelled','microgreens-auto','mg:sow:d');
  summary := reconcile_growing_tasks(farm,'microgreens-auto',jsonb_build_array(task),'{}');
  assert summary = '{"inserted":1,"superseded":0}'::jsonb;
  update farm_tasks set assignee_ids = array[worker] where generator_key = 'mg:sow:a';
  task := task || jsonb_build_object('title','Sow 2','source_ref',jsonb_build_object('trays_to_sow',2));
  perform reconcile_growing_tasks(farm,'microgreens-auto',jsonb_build_array(task),'{}');
  assert (select title = 'Sow 2' and assignee_ids = array[worker] and source_ref->>'trays_to_sow'='2' from farm_tasks where generator_key='mg:sow:a');
  summary := reconcile_growing_tasks(farm,'microgreens-auto','[]','{}');
  assert summary = '{"inserted":0,"superseded":1}'::jsonb;
  perform reconcile_growing_tasks(farm,'microgreens-auto',jsonb_build_array(task,
    task || '{"generator_key":"mg:sow:c"}',task || '{"generator_key":"mg:sow:d"}'),'{}');
  assert (select status = 'open' and assignee_ids = array[worker] from farm_tasks where generator_key = 'mg:sow:a');
  assert (select status from farm_tasks where generator_key = 'mg:sow:b') = 'open';
  assert (select status from farm_tasks where generator_key = 'mg:sow:c') = 'completed';
  assert (select status from farm_tasks where generator_key = 'mg:sow:d') = 'cancelled';
  insert into farm_tasks(farm_id,title,source,status,item_id,generator_key,due_date,snoozed_until)
    values(farm,'Sow','recurring-item','open',item,'rec:a:2026-12-30','2026-12-31','2026-12-31');
  perform reconcile_growing_tasks(farm,'recurring-item','[]',array[item]);
  assert (select status from farm_tasks where generator_key='rec:a:2026-12-30') = 'open';
  perform reconcile_growing_tasks(farm,'recurring-item','[]','{}');
  assert (select status from farm_tasks where generator_key='rec:a:2026-12-30') = 'superseded';
end $$;

-- Even a suppressed tray update must roll back the cut.
create function suppress_status_change() returns trigger language plpgsql as $$
begin
  return null;
end $$;
create trigger suppress_tray before update on microgreen_trays for each row execute function suppress_status_change();
do $$
declare
  tray uuid := gen_random_uuid();
  batch uuid := (select id from microgreen_batches limit 1);
begin
  insert into microgreen_trays(id,batch_id,status) values(tray,batch,'light');
  begin
    perform record_microgreen_cut(tray,4,'lg',null,null,null,gen_random_uuid());
    raise exception 'Expected an update failure' using errcode = 'P0004';
  exception when raise_exception then
    assert sqlerrm = 'Could not update tray.';
  end;
  assert not exists (select from microgreen_harvests where tray_id = tray);
end $$;
rollback;
