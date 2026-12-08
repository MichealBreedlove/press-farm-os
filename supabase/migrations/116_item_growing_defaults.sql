-- 116_item_growing_defaults.sql
--
-- Growing defaults per crop (Planting Calendar build 4, 2026-12-07). A
-- catalog item carries how the crop is grown here, so a planting starts from
-- them instead of the form's generic numbers. Additive only; every new field
-- is empty until someone enters it — nothing is guessed.
--
--   items.days_to_maturity_baby  days from going in the ground to a baby-size
--                                harvest (days_to_maturity stays full size)
--   items.harvest_window_days    how long a planting is picked
--   items.yield_per_row_ft       what one foot of row gives over the harvest,
--   items.yield_unit             in this order unit (lg / sm / ea / lbs / …)
--   items.seeds_per_row_ft       seed a foot of row takes (direct sowing)
--   items.seeds_per_cell         seed a tray cell takes (tray starts)
--   items.plant_family           for rotation (build 21): brassica, allium, …
--   items.standard_tasks         the jobs every planting of the crop needs:
--                                [{ id, title, title_es, day, from }] — `day`
--                                days after `from` ('sow' / 'transplant')
--   plantings.harvest_size       'baby' / 'full' — which days to maturity the
--                                planting was planned on (NULL = full)
--   farm_tasks.planting_step     may now also be 'care': a task made from one
--                                of the crop's standard jobs. It belongs to a
--                                planting but is not a step of it — finishing
--                                it records nothing on the calendar.
--
-- Rollback:
--   update farm_tasks set status = 'cancelled' where planting_step = 'care' and status = 'open';
--   update farm_tasks set planting_step = null where planting_step = 'care';
--   alter table farm_tasks drop constraint farm_tasks_planting_step_check;
--   alter table farm_tasks add constraint farm_tasks_planting_step_check
--     check (planting_step is null or planting_step in ('sow', 'transplant', 'pull'));
--   alter table plantings drop column if exists harvest_size;
--   alter table items
--     drop column if exists standard_tasks, drop column if exists plant_family,
--     drop column if exists seeds_per_cell, drop column if exists seeds_per_row_ft,
--     drop column if exists yield_unit, drop column if exists yield_per_row_ft,
--     drop column if exists harvest_window_days, drop column if exists days_to_maturity_baby;

alter table items
  add column if not exists days_to_maturity_baby integer,
  add column if not exists harvest_window_days integer,
  add column if not exists yield_per_row_ft numeric,
  add column if not exists yield_unit text,
  add column if not exists seeds_per_row_ft numeric,
  add column if not exists seeds_per_cell numeric,
  add column if not exists plant_family text,
  add column if not exists standard_tasks jsonb not null default '[]'::jsonb;

alter table plantings
  add column if not exists harvest_size text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'items_days_to_maturity_baby_check') then
    alter table items add constraint items_days_to_maturity_baby_check
      check (days_to_maturity_baby is null or days_to_maturity_baby between 1 and 730);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'items_harvest_window_days_check') then
    alter table items add constraint items_harvest_window_days_check
      check (harvest_window_days is null or harvest_window_days between 1 and 730);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'items_yield_per_row_ft_check') then
    alter table items add constraint items_yield_per_row_ft_check
      check (yield_per_row_ft is null or (yield_per_row_ft > 0 and yield_per_row_ft <= 100000));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'items_seeds_per_row_ft_check') then
    alter table items add constraint items_seeds_per_row_ft_check
      check (seeds_per_row_ft is null or (seeds_per_row_ft > 0 and seeds_per_row_ft <= 100000));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'items_seeds_per_cell_check') then
    alter table items add constraint items_seeds_per_cell_check
      check (seeds_per_cell is null or (seeds_per_cell > 0 and seeds_per_cell <= 1000));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'items_plant_family_check') then
    alter table items add constraint items_plant_family_check
      check (plant_family is null or plant_family in
        ('brassica', 'allium', 'legume', 'nightshade', 'cucurbit', 'umbel', 'beet', 'aster', 'mint', 'grass', 'other'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'items_standard_tasks_check') then
    alter table items add constraint items_standard_tasks_check
      check (jsonb_typeof(standard_tasks) = 'array');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'plantings_harvest_size_check') then
    alter table plantings add constraint plantings_harvest_size_check
      check (harvest_size is null or harvest_size in ('baby', 'full'));
  end if;
end $$;

alter table farm_tasks drop constraint if exists farm_tasks_planting_step_check;
alter table farm_tasks add constraint farm_tasks_planting_step_check
  check (planting_step is null or planting_step in ('sow', 'transplant', 'pull', 'care'));

comment on column items.days_to_maturity_baby is 'Days from going in the ground to a baby-size harvest. days_to_maturity is full size.';
comment on column items.harvest_window_days is 'How many days a planting of this crop is picked.';
comment on column items.yield_per_row_ft is 'What one foot of row gives over the harvest, in yield_unit.';
comment on column items.yield_unit is 'Order unit the yield is counted in (lg, sm, ea, lbs, …).';
comment on column items.seeds_per_row_ft is 'Seed a foot of row takes when sown where it grows.';
comment on column items.seeds_per_cell is 'Seed a tray cell takes when started in trays.';
comment on column items.plant_family is 'Plant family, for rotation: brassica, allium, legume, nightshade, cucurbit, umbel, beet, aster, mint, grass, other.';
comment on column items.standard_tasks is 'Jobs every planting of the crop needs: [{id, title, title_es, day, from}], day = days after from (sow / transplant).';
comment on column plantings.harvest_size is 'baby / full — which days to maturity the planting was planned on. NULL = full.';
comment on column farm_tasks.planting_step is 'sow / transplant / pull — a step of the planting — or care: one of the crop''s standard jobs.';
