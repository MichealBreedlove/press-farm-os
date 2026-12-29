-- A fresh install can still have the four-column key from 045. The live
-- installation already has the five-part key. Do not reseed any targets.
do $$
declare
  prior record;
begin
  select i.indisunique, i.indisvalid, i.indnkeyatts, pg_get_indexdef(i.indexrelid) as definition
  into prior from pg_index i
  where i.indrelid = 'public.microgreen_demand'::regclass
    and i.indexrelid = to_regclass('public.microgreen_demand_unique');

  if not found or not prior.indisunique or not prior.indisvalid
     or prior.definition not like '%(crop_id, COALESCE(restaurant_id,%day_of_week,%COALESCE(effective_from,%' then
    raise exception 'Unexpected demand key. Review microgreen_demand_unique before upgrading.';
  end if;

  if prior.indnkeyatts = 4 and position('target_unit' in prior.definition) = 0 then
    -- Build the replacement before removing the original protection.
    create unique index microgreen_demand_unit_key_v2 on public.microgreen_demand (
      crop_id, coalesce(restaurant_id, '00000000-0000-0000-0000-000000000000'::uuid),
      day_of_week, coalesce(target_unit, ''::text), coalesce(effective_from, '0001-01-01'::date)
    );
    drop index public.microgreen_demand_unique;
    alter index public.microgreen_demand_unit_key_v2 rename to microgreen_demand_unique;
  elsif prior.indnkeyatts <> 5 or position('COALESCE(target_unit,' in prior.definition) = 0 then
    raise exception 'Unexpected demand key shape. Review microgreen_demand_unique before upgrading.';
  end if;

  -- Only older installations combine a positive-ounce constraint from 045
  -- with a zero default from 047. Omit ounces for a new unit target there.
  if exists (select 1 from pg_constraint where conrelid = 'public.microgreen_demand'::regclass
        and conname = 'microgreen_demand_target_oz_check' and contype = 'c')
    and exists (select 1 from information_schema.columns where table_schema = 'public'
        and table_name = 'microgreen_demand' and column_name = 'target_oz'
        and is_nullable = 'YES' and column_default = '0') then
    alter table public.microgreen_demand alter column target_oz drop default;
  end if;
end $$;
