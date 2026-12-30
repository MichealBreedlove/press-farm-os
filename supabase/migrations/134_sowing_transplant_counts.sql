-- Counted field transplants only. Direct seeding, legacy footage-only
-- transplants and microgreen trays continue to use v1 unchanged.
create or replace function public.approve_sowing_plan_v2(p_plan jsonb)
returns boolean
language plpgsql security invoker
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  rows_in jsonb := p_plan->'plantings';
  jobs jsonb := p_plan->'tasks';
  footage jsonb;
  written integer;
begin
  if p_plan->'trays' is distinct from 'false'::jsonb
    or p_plan #>> '{snapshot,item,category}' = 'micros_leaves'
    or jsonb_typeof(rows_in) is distinct from 'array'
    or jsonb_typeof(jobs) is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(rows_in) not between 1 and 100
    or jsonb_array_length(jobs) not between 2 * jsonb_array_length(rows_in) and 500 then
    return false;
  end if;

  -- Validate before coercion to integer / decimal(8,1). Each row needs its
  -- own sow and transplant, with no duplicate or mismatched step or type.
  if exists (
    select 1 from jsonb_array_elements(rows_in) p
    where (
      p->>'quantity_unit' = 'plants'
      and jsonb_typeof(p->'quantity') = 'number'
      and p->>'quantity' ~ '^[1-9][0-9]{0,6}$'
      and p->'quantity' <= '1000000'::jsonb
      and jsonb_typeof(p->'bed_feet') = 'number'
      and p->>'bed_feet' ~ '^[1-9][0-9]{0,6}$'
      and (p->>'sow_date')::date < (p->>'transplant_date')::date
      and (p->>'transplant_date')::date < (p->>'harvest_start')::date
      and isfinite((p->>'harvest_start')::date)
      and (
        select count(*) = 2
          and count(*) filter (where j->>'planting_step' = 'sow' and j->>'type' = 'sow'
            and j->>'due_date' = p->>'sow_date') = 1
          and count(*) filter (where j->>'planting_step' = 'transplant' and j->>'type' = 'transplant'
            and j->>'due_date' = (p->>'transplant_date')::date::text) = 1
        from jsonb_array_elements(jobs) j
        where (j->>'planting_id')::uuid = (p->>'id')::uuid
          and (j->>'planting_step' in ('sow','transplant') or j->>'type' in ('sow','transplant'))
      )
    ) is not true
  ) then return false; end if;

  -- Reuse v1's role checks, locks, full snapshot comparison, task windows
  -- and all-or-nothing inserts. Only adapt its required footage representation.
  select jsonb_agg(p || jsonb_build_object('quantity', p->'bed_feet', 'quantity_unit', 'row_ft') order by ord)
    into footage from jsonb_array_elements(rows_in) with ordinality as input(p,ord);
  if public.approve_sowing_plan_v1(jsonb_set(p_plan, '{plantings}', footage)) is not true then
    return false;
  end if;

  -- v1 inserts every supplied primary key or aborts. The same transaction
  -- still holds both table locks. Match only those new rows and fail closed
  -- if the stored measurements differ, rolling back their tasks as well.
  update public.plantings saved
    set quantity = wanted.quantity, quantity_unit = 'plants'
    from jsonb_populate_recordset(null::public.plantings, rows_in) wanted
    where saved.id = wanted.id and saved.farm_id = wanted.farm_id and saved.item_id = wanted.item_id
      and saved.status = 'planned' and saved.quantity_unit = 'row_ft'
      and saved.quantity = wanted.bed_feet and saved.bed_feet = wanted.bed_feet
      and saved.sow_date = wanted.sow_date and saved.transplant_date = wanted.transplant_date
      and saved.harvest_start = wanted.harvest_start;
  get diagnostics written = row_count;
  if written <> jsonb_array_length(rows_in) then raise exception 'Incomplete transplant counts'; end if;
  return true;
end;
$$;

revoke all on function public.approve_sowing_plan_v2(jsonb) from public, anon, authenticated;
grant execute on function public.approve_sowing_plan_v2(jsonb) to service_role;
