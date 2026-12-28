-- 131_planter_box_calendar.sql
--
-- The planter boxes get a planting calendar like the quadrants' (Micheal,
-- 2026-12-28: "set up the calendar the same way for all of the planter boxes").
--
--   planter_box_plantings.sow_date       day it is sown in trays; empty = it
--                                        goes straight into the box.
--   planter_box_plantings.harvest_start  first pick
--   planter_box_plantings.harvest_end    last pick
--   status 'planned'                     not in the box yet. Chefs' "In the
--                                        Planter Beds", the planter box map and
--                                        production value leave these out.
--
-- planted_date stays the day it goes into the box, end_date the day it is out.
-- Additive; no row changes. Rollback (after removing planned rows):
--   alter table planter_box_plantings drop column if exists sow_date,
--     drop column if exists harvest_start, drop column if exists harvest_end;
--   alter table planter_box_plantings drop constraint planter_box_plantings_status_check;
--   alter table planter_box_plantings add constraint planter_box_plantings_status_check
--     check (status in ('active', 'removed'));

alter table planter_box_plantings
  add column if not exists sow_date date,
  add column if not exists harvest_start date,
  add column if not exists harvest_end date;

alter table planter_box_plantings drop constraint if exists planter_box_plantings_status_check;
alter table planter_box_plantings add constraint planter_box_plantings_status_check
  check (status in ('planned', 'active', 'removed'));

alter table planter_box_plantings drop constraint if exists planter_box_plantings_dates_check;
alter table planter_box_plantings add constraint planter_box_plantings_dates_check check (
  (sow_date is null or sow_date <= planted_date)
  and (harvest_start is null or harvest_start >= planted_date)
  and (harvest_end is null or (harvest_start is not null and harvest_end >= harvest_start))
);
