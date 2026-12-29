-- Called only inside the isolated, empty sowing_qa transaction.
do $$ begin
  if current_database() <> 'sowing_qa' or to_regclass('public.microgreen_demand') is not null then
    raise exception 'Requires blank sowing_qa';
  end if;
end $$;
savepoint before_demand;
create table public.microgreen_demand (
  crop_id uuid not null, restaurant_id uuid, day_of_week int not null,
  target_oz numeric default 0 check(target_oz > 0), effective_from date,
  target_unit text, target_quantity numeric(8,2)
);
create unique index microgreen_demand_unique on public.microgreen_demand
  (crop_id, coalesce(restaurant_id,'00000000-0000-0000-0000-000000000000'::uuid),
   day_of_week, coalesce(effective_from,'0001-01-01'::date));
insert into microgreen_demand(crop_id,day_of_week,target_oz)
  values('00000000-0000-4000-8000-000000000001',1,8);
\ir ../../supabase/migrations/133_demand_unit_index.sql
insert into microgreen_demand(crop_id,day_of_week,target_unit,target_quantity)
select '00000000-0000-4000-8000-000000000001'::uuid,1,u,1.5 from unnest(array['lg','sm','ea']) as u;
select 'public.microgreen_demand_unique'::regclass::oid as original_oid \gset
\ir ../../supabase/migrations/133_demand_unit_index.sql
select set_config('qa.demand_index_oid', :'original_oid', true);
do $$ begin
  if 'public.microgreen_demand_unique'::regclass::oid <> current_setting('qa.demand_index_oid')::oid
     or (select count(*) from microgreen_demand) <> 4
     or not exists (select 1 from microgreen_demand where target_oz=8) then
    raise exception 'An existing index or historical demand was changed';
  end if;
  begin
    insert into microgreen_demand select * from microgreen_demand where target_unit='sm';
    raise exception 'Duplicate demand for the same unit accepted';
  exception when unique_violation then null;
  end;
end $$;
rollback to before_demand;
\echo PASS: portable LG, SM and EA targets preserve ounces, prevent duplicates and retain the live index
