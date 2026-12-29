-- Recheck day, week and month jobs after acquiring the v1 transaction locks.
-- Keep the original v1 input and grants so previous app versions can still run.
-- The existing calendar and task tables remain authoritative. The admin route
-- recomputes dates, capacity and generated jobs before entering this transaction.
-- No work tables, triggers, scheduled jobs or changes to manual entry paths.
create or replace function public.approve_sowing_plan_v1(p_plan jsonb)
returns boolean
language plpgsql security invoker
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  farm uuid := (p_plan->>'farm')::uuid;
  actor uuid := (p_plan->>'actor')::uuid;
  person uuid := (p_plan->>'person')::uuid;
  today date := (p_plan->>'today')::date;
  trays boolean := (p_plan->>'trays')::boolean;
  seen jsonb := p_plan->'snapshot';
  crop uuid := (seen->'item'->>'id')::uuid;
  planting_count integer := jsonb_array_length(p_plan->'plantings');
  task_count integer := jsonb_array_length(p_plan->'tasks');
  current_rows jsonb;
  recipe uuid;
  written integer;
begin
  if farm is null or actor is null or person is null or crop is null or trays is null
    or today is distinct from (clock_timestamp() at time zone 'America/Los_Angeles')::date
    or task_count is null or task_count not between 1 and 500
    or planting_count is null or planting_count not between 0 and 100
    or trays <> (planting_count = 0) then
    return false;
  end if;

  perform 1 from public.profiles p where p.id = actor and p.role = 'admin' and p.is_active for share;
  if not found then return false; end if;
  perform 1 from public.profiles p where p.id = person and p.is_active
    and (p.role = 'admin' or (not trays and p.role in ('harvester', 'head_farmhand'))) for share;
  if not found then return false; end if;

  select jsonb_build_object('id', i.id, 'name', i.name, 'category', i.category,
    'unit_type', i.unit_type, 'seasonal_months', i.seasonal_months, 'standard_tasks', i.standard_tasks,
    'recurring_sow_active', i.recurring_sow_active, 'recurring_sow_interval_days', i.recurring_sow_interval_days,
    'recurring_sow_anchor_date', i.recurring_sow_anchor_date)
    into current_rows from public.items i where i.id = crop and i.farm_id = farm and not i.is_archived for share;
  if current_rows is null or current_rows is distinct from seen->'item' then return false; end if;
  lock table public.microgreen_crops in share mode;
  select coalesce(jsonb_agg(to_jsonb(c) order by c.id), '[]'::jsonb) into current_rows from (
    select id, name, variety from public.microgreen_crops where farm_id = farm and item_id = crop and is_active
  ) c;
  if current_rows is distinct from seen->'recipes' or jsonb_array_length(current_rows) <> trays::integer then
    return false;
  end if;

  -- Serialize only while comparing the exact inputs used to choose beds or
  -- check tray commitments and inserting the batch. Ordinary reads continue.
  if trays then
    recipe := (current_rows->0->>'id')::uuid;
    lock table public.microgreen_batches in share mode;
    lock table public.farm_tasks in share row exclusive mode;
    select coalesce(jsonb_agg(to_jsonb(b) order by b.id), '[]'::jsonb) into current_rows from (
      select id, crop_id, sow_date from public.microgreen_batches where sow_date >= today
    ) b;
    if current_rows is distinct from seen->'batches' then return false; end if;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into current_rows from (
      select id, microgreen_crop_id, due_date from public.farm_tasks where farm_id = farm
        and type = 'sow' and microgreen_crop_id is not null and status in ('open','snoozed','completed')
        and due_date >= today
    ) t;
    if current_rows is distinct from seen->'trayTasks' then return false; end if;
    if exists (
      select 1 from public.farm_tasks t
      join jsonb_array_elements(p_plan->'tasks') j on (j->>'due_date')::date between t.starts_on and t.due_date
      where t.farm_id = farm and t.microgreen_crop_id = recipe and t.type = 'sow'
        and t.status in ('open','snoozed','completed')
    ) then return false; end if;
  else
    lock table public.plantings in share row exclusive mode;
    perform 1 from public.farm_settings s where s.farm_id = farm and s.key = 'field_layout'
      and s.value is not null and s.value = seen->>'layout' for share;
    if not found then return false; end if;
    select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]'::jsonb) into current_rows from (
      select id,crop_name,item_id,variety,status,sow_date,transplant_date,harvest_start,harvest_end,termination_date,
        bed_feet,quantity,quantity_unit,location_place,location_quadrant,location_rows,harvest_size
        from public.plantings where farm_id = farm and (status is null or status not in ('terminated','cancelled'))
    ) p;
    if current_rows is distinct from seen->'fields' then return false; end if;

    -- A manual or recurring sow job can exist before its planting. Include
    -- those jobs in the locked comparison so a new task invalidates review.
    lock table public.farm_tasks in share row exclusive mode;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into current_rows from (
      select id, due_date from public.farm_tasks where farm_id = farm and item_id = crop
        and type = 'sow' and status in ('open','snoozed','completed') and due_date >= today
    ) t;
    if current_rows is distinct from seen->'fieldTasks' then return false; end if;
    if exists (
      select 1 from public.farm_tasks t
      join jsonb_array_elements(p_plan->'plantings') p on (p->>'sow_date')::date between t.starts_on and t.due_date
      where t.farm_id = farm and t.item_id = crop and t.type = 'sow'
        and t.status in ('open','snoozed','completed')
    ) then return false; end if;

    insert into public.plantings (id, farm_id, item_id, crop_name, variety, category, status, season, planting_stock,
      growing_location, sow_date, transplant_date, harvest_start, harvest_end, termination_date, harvest_size,
      days_to_maturity, quantity, quantity_unit, bed_feet, location_place, location_quadrant, location_rows,
      tasks_on, task_assignee_ids, notes)
    select p.id, farm, crop, p.crop_name, p.variety, p.category, 'planned', p.season, 'seeds',
      'in_ground', p.sow_date, p.transplant_date, p.harvest_start, p.harvest_end, p.termination_date, p.harvest_size,
      p.days_to_maturity, p.quantity, 'row_ft', p.bed_feet, 'farm', p.location_quadrant, p.location_rows,
      true, array[person], p.notes
    from jsonb_populate_recordset(null::public.plantings, p_plan->'plantings') p
    where p.farm_id = farm and p.item_id = crop and p.sow_date >= today and p.harvest_start > p.sow_date
      and p.harvest_end >= p.harvest_start and p.termination_date = p.harvest_end
      and p.location_quadrant between 1 and 20 and p.location_rows ~ '^[1-9][0-9]?$'
      and p.quantity = p.bed_feet and p.bed_feet > 0
      and exists (select 1 from jsonb_array_elements(p_plan->'tasks') j
        where j->>'planting_id' = p.id::text and j->>'planting_step' = 'sow' and j->>'due_date' = p.sow_date::text);
    get diagnostics written = row_count;
    if written <> planting_count then raise exception 'Invalid sowing batch'; end if;
  end if;

  insert into public.farm_tasks (farm_id, title, title_es, description, description_es, type, source, source_ref,
    generator_key, due_date, priority, status, item_id, location_place, location_quadrant, location_rows,
    planting_id, planting_step, microgreen_crop_id, assignee_ids, assigned_to)
  select farm, t.title, t.title_es, t.description, t.description_es, t.type, t.source, coalesce(t.source_ref, '{}'::jsonb),
    t.generator_key, t.due_date, t.priority, 'open', crop, t.location_place, t.location_quadrant, t.location_rows,
    t.planting_id, t.planting_step, t.microgreen_crop_id, array[person], person
  from jsonb_populate_recordset(null::public.farm_tasks, p_plan->'tasks') t
  where t.farm_id = farm and t.item_id = crop and t.due_date >= today and
    ((trays and t.source = 'manual' and t.type = 'sow' and t.microgreen_crop_id = recipe and t.planting_id is null)
    or (not trays and t.source = 'planting' and t.microgreen_crop_id is null and exists (
      select 1 from jsonb_array_elements(p_plan->'plantings') p where p->>'id' = t.planting_id::text)));
  get diagnostics written = row_count;
  if written <> task_count then raise exception 'Invalid sowing jobs'; end if;
  return true;
end;
$$;

revoke all on function public.approve_sowing_plan_v1(jsonb) from public, anon, authenticated;
grant execute on function public.approve_sowing_plan_v1(jsonb) to service_role;
