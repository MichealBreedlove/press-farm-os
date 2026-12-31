-- Keep historical work intact and publish each generated schedule as one transaction.
-- Apply before deploying the task and cut handlers.
alter table public.seed_sowings
  drop constraint seed_sowings_seed_id_fkey,
  add constraint seed_sowings_seed_id_fkey foreign key (seed_id) references public.seeds(id) on delete restrict;
alter table public.seed_germination_tests
  drop constraint seed_germination_tests_seed_id_fkey,
  add constraint seed_germination_tests_seed_id_fkey foreign key (seed_id) references public.seeds(id) on delete restrict;
alter table public.planting_harvests
  drop constraint planting_harvests_planting_id_fkey,
  add constraint planting_harvests_planting_id_fkey foreign key (planting_id) references public.plantings(id) on delete restrict;

create or replace function public.protect_seed_usage()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  -- Serialize with the FK checks of new sowings.
  perform 1 from public.seeds where id = old.id for update;
  if exists (select from public.seed_sowings where seed_id = old.id) then
    raise exception 'The unit is fixed after the first sowing.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.protect_seed_usage() from public, anon, authenticated;
create trigger preserve_seed_quantity_unit before update of quantity_unit on public.seeds
  for each row when (new.quantity_unit is distinct from old.quantity_unit)
  execute function public.protect_seed_usage();

create or replace function public.retire_deleted_planting_tasks()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  -- The FK clears planting_id on delete. Retire tasks first, inside
  -- that same transaction so a failed deletion rolls everything back.
  if exists (select from public.seed_sowings where planting_id = old.id) then
    raise exception 'This planting has seed use. Mark it terminated instead.' using errcode = '23503';
  end if;
  update public.farm_tasks set status = 'superseded', superseded_at = now(),
    superseded_reason = 'planting deleted', snoozed_until = null
  where planting_id = old.id and source = 'planting' and status in ('open', 'snoozed');
  return old;
end $$;
revoke all on function public.retire_deleted_planting_tasks() from public, anon, authenticated;
create trigger retire_deleted_planting_tasks before delete on public.plantings
  for each row execute function public.retire_deleted_planting_tasks();

create or replace function public.reconcile_growing_tasks(
  p_farm uuid, p_source text, p_rows jsonb, p_active uuid[]
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  added integer;
  retired integer;
  keys text[];
begin
  if p_farm is null or p_source is null or p_source not in ('microgreens-auto','recurring-item')
     or jsonb_typeof(p_rows) is distinct from 'array' or p_active is null then
    raise exception 'Invalid schedule';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_farm::text || '/' || p_source, 0));
  if exists (
    select from jsonb_populate_recordset(null::public.farm_tasks, p_rows) r
    where r.farm_id is distinct from p_farm or r.source::text is distinct from p_source
       or r.generator_key is null or r.status::text is distinct from 'open'
       or (p_source = 'microgreens-auto' and (r.generator_key not like 'mg:%'
          or not exists (select from public.microgreen_crops c where c.id = r.microgreen_crop_id and c.farm_id = p_farm)))
       or (p_source = 'recurring-item' and (r.generator_key not like 'rec:%'
          or not exists (select from public.items i where i.id = r.item_id and i.farm_id = p_farm)))
  ) then
    raise exception 'Task does not belong to this schedule';
  end if;
  keys := array(select v->>'generator_key' from jsonb_array_elements(p_rows) v);
  if cardinality(keys) <> (select count(distinct k) from unnest(keys) k)
    or exists (select from public.farm_tasks where generator_key = any(keys)
      and (farm_id <> p_farm or source::text <> p_source)) then
    raise exception 'Conflicting generated task key';
  end if;

  insert into public.farm_tasks(farm_id, title, description, type, source, source_ref, generator_key, due_date,
    priority, status, item_id, microgreen_crop_id, microgreen_batch_id, location_place, location_quadrant, location_rows)
  select r.farm_id, r.title, r.description, r.type, r.source, r.source_ref, r.generator_key, r.due_date,
    r.priority, r.status, r.item_id, r.microgreen_crop_id, r.microgreen_batch_id, r.location_place, r.location_quadrant, r.location_rows
  from jsonb_populate_recordset(null::public.farm_tasks, p_rows) r
  on conflict (generator_key) do nothing;
  get diagnostics added = row_count;

  -- Keep assignments, completion, manual cancellations and postponed dates.
  -- Reactivate only occurrences the generator itself previously retired.
  update public.farm_tasks t set
    status = 'open', superseded_at = null, superseded_reason = null,
    title = r.title, description = r.description,
    title_es = case when t.title is not distinct from r.title then t.title_es end,
    description_es = case when t.description is not distinct from r.description then t.description_es end,
    source_ref = t.source_ref || r.source_ref,
    due_date = case when t.snoozed_until is null and r.type = 'sow' then r.due_date else t.due_date end
  from jsonb_populate_recordset(null::public.farm_tasks, p_rows) r
  where t.farm_id = p_farm and t.source::text = p_source and t.generator_key = r.generator_key
    and (t.status = 'open' or (t.status = 'superseded' and t.superseded_reason in (
        'no longer in sow plan', 'sow plan empty', 'no longer in recurring schedule', 'no active recurring items')))
    and (t.status <> 'open' or t.title is distinct from r.title or t.description is distinct from r.description
      or t.source_ref is distinct from (t.source_ref || r.source_ref)
      or (t.snoozed_until is null and r.type = 'sow' and t.due_date <> r.due_date));

  update public.farm_tasks t set status = 'superseded', superseded_at = now(),
    superseded_reason = case when p_source = 'microgreens-auto' then 'no longer in sow plan'
      else 'no longer in recurring schedule' end
  where t.farm_id = p_farm and t.source::text = p_source and t.status = 'open'
    and t.generator_key <> all(keys)
    and not (p_source = 'recurring-item' and t.snoozed_until is not null and coalesce(t.item_id = any(p_active), false));
  get diagnostics retired = row_count;
  return jsonb_build_object('inserted', added, 'superseded', retired);
end $$;
revoke all on function public.reconcile_growing_tasks(uuid,text,jsonb,uuid[]) from public, anon, authenticated;
grant execute on function public.reconcile_growing_tasks(uuid,text,jsonb,uuid[]) to service_role;

-- A client request identifies a single cut, even if its response is lost.
alter table public.microgreen_harvests add column cut_request_id uuid;
create unique index microgreen_cut_request on public.microgreen_harvests (tray_id, cut_request_id)
  where cut_request_id is not null;

create or replace function public.record_microgreen_cut(
  p_tray uuid, p_quantity numeric, p_unit text, p_delivery uuid, p_restaurant uuid, p_notes text, p_request uuid
) returns public.microgreen_harvests language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  current_tray public.microgreen_trays;
  continuous boolean;
  cut public.microgreen_harvests;
begin
  if p_quantity is null or p_quantity <= 0 or p_quantity = 'NaN'::numeric or nullif(btrim(p_unit), '') is null then
    raise exception 'Enter a positive quantity and unit.' using errcode = '22023';
  end if;
  select * into current_tray from public.microgreen_trays where id = p_tray for update;
  if not found then raise exception 'Tray not found.' using errcode = 'P0002'; end if;

  if p_request is not null then
    select * into cut from public.microgreen_harvests where tray_id = p_tray and cut_request_id = p_request;
    if found then
      if (cut.yield_oz, cut.unit, cut.delivery_id, cut.restaurant_id, cut.notes)
        is distinct from (p_quantity, p_unit, p_delivery, p_restaurant, p_notes) then
        raise exception 'This cut was already saved with different values. Reload the harvest log.' using errcode = '23505';
      end if;
      return cut;
    end if;
  end if;

  select c.is_continuous_harvest into continuous from public.microgreen_batches b
    join public.microgreen_crops c on c.id = b.crop_id where b.id = current_tray.batch_id;
  if continuous is null or current_tray.status not in ('light','blackout','harvesting')
     or (not continuous and exists (select from public.microgreen_harvests where tray_id = p_tray)) then
    raise exception 'This tray is unavailable or already cut. Refresh the harvest log.' using errcode = '23514';
  end if;
  insert into public.microgreen_harvests(tray_id, yield_oz, unit, delivery_id, restaurant_id, notes, harvested_at, cut_request_id)
    values(p_tray, p_quantity, p_unit, p_delivery, p_restaurant, p_notes, now(), p_request)
    returning * into cut;
  update public.microgreen_trays set status = case when continuous then 'harvesting'::public.microgreen_tray_status
    else 'terminated'::public.microgreen_tray_status end,
    harvesting_start = coalesce(harvesting_start, now()), terminated_at = case when not continuous then now() end
  where id = p_tray;
  if not found then raise exception 'Could not update tray.'; end if;
  return cut;
end $$;
revoke all on function public.record_microgreen_cut(uuid,numeric,text,uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.record_microgreen_cut(uuid,numeric,text,uuid,uuid,text,uuid) to service_role;
