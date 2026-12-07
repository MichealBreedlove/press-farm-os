-- 113: DATA — the 14 plantings of the last three weeks, from the task list
--
-- The Planting Calendar went live empty on 2026-12-07. These are the sowings
-- and transplants the task list records as finished between 2026-11-21 and
-- 2026-12-03, plus the 2026-10-16 turnip sowing — the rows Micheal reviewed in
-- the 2026-12-06 screenshots and asked to have loaded ("Load 14", 2026-12-07).
--
-- Each row was passed through the API's own sanitizer (sanitizePlantingInput)
-- and date maths (deriveDates): tray starts with no transplant on record get
-- the add sheet's default 28 days in trays; first harvest = the catalog's days
-- to maturity from the field date; harvest runs the sheet's default 30 days.
-- Broccoli and the two Fioretto rows carry no harvest dates: the catalog has
-- no usable days to maturity for them (Broccoli reads 12).
--
-- A planting's harvest window is read by the chef calendar and the Monday
-- update's "incoming" list (src/lib/forecasting), so this is applied AFTER the
-- 2026-12-07 update has gone out.
--
-- Catalog items are looked up by name + category, never by id.
-- Re-run is a no-op (guard on the notes marker).
-- Rollback: DELETE FROM plantings WHERE notes LIKE '%(migration 113)%';

WITH f AS (SELECT id FROM farms LIMIT 1),
rows (farm_id, crop_name, variety, category, item_id, status, planting_stock,
      sow_date, transplant_date, harvest_start, harvest_end, days_to_maturity,
      quantity, quantity_unit, location_place, location_quadrant, location_rows,
      notes, season) AS (
  SELECT f.id, 'Radish', NULL, 'fruit', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Radish' AND i.category = 'fruit_veg' AND i.is_archived = false LIMIT 1), 'planted', 'seeds', '2026-11-23'::date, NULL::date, '2026-12-21'::date, '2027-01-20'::date, 28::int, 5::int, 'row_ft', 'farm', 1::smallint, '4-5', 'Direct seed, one seed every 1/2 inch. Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Turnip', NULL, 'fruit', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Turnip' AND i.category = 'fruit_veg' AND i.is_archived = false LIMIT 1), 'planted', 'seeds', '2026-10-16'::date, NULL::date, '2026-11-25'::date, '2026-12-25'::date, 40::int, 5::int, 'row_ft', 'farm', 1::smallint, '6-7', 'Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Lettuce', 'Salanova', 'herbs', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Lettuce' AND i.category = 'herbs_leaves' AND i.is_archived = false LIMIT 1), 'growing', 'transplants', NULL::date, '2026-11-21'::date, '2027-01-05'::date, '2027-02-04'::date, 45::int, 2::int, 'trays', 'farm', 3::smallint, '5-6', 'Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Lettuce', 'Salanova', 'herbs', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Lettuce' AND i.category = 'herbs_leaves' AND i.is_archived = false LIMIT 1), 'planted', 'transplants', '2026-11-22'::date, '2026-12-07'::date, '2027-01-21'::date, '2027-02-20'::date, 45::int, 2::int, 'trays', 'farm', 3::smallint, '5-6', '128-cell trays, about 250 plants. Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Broccoli', 'De Cicco & Bella Verde', 'fruit', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Broccoli' AND i.category = 'fruit_veg' AND i.is_archived = false LIMIT 1), 'planted', 'transplants', '2026-11-22'::date, '2026-12-20'::date, NULL::date, NULL::date, NULL::int, 6::int, 'trays', 'farm', 2::smallint, '1-2', '50-cell trays. Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Cauliflower', 'Romanesco, white & purple', 'fruit', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Cauliflower' AND i.category = 'fruit_veg' AND i.is_archived = false LIMIT 1), 'planted', 'transplants', '2026-11-22'::date, '2026-12-20'::date, '2027-02-28'::date, '2027-03-30'::date, 70::int, 6::int, 'trays', 'farm', 3::smallint, 'Corn Field', 'Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Lettuce', 'Breen', 'herbs', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Lettuce' AND i.category = 'herbs_leaves' AND i.is_archived = false LIMIT 1), 'planted', 'transplants', '2026-11-27'::date, '2026-12-25'::date, '2027-02-08'::date, '2027-03-10'::date, 45::int, 2::int, 'trays', 'greenhouse', NULL::smallint, NULL, 'Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Lettuce', 'Dragoon', 'herbs', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Lettuce' AND i.category = 'herbs_leaves' AND i.is_archived = false LIMIT 1), 'planted', 'transplants', '2026-11-27'::date, '2026-12-25'::date, '2027-02-08'::date, '2027-03-10'::date, 45::int, 2::int, 'trays', 'greenhouse', NULL::smallint, NULL, 'Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Lettuce', 'Truchas', 'herbs', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Lettuce' AND i.category = 'herbs_leaves' AND i.is_archived = false LIMIT 1), 'planted', 'transplants', '2026-11-27'::date, '2026-12-25'::date, '2027-02-08'::date, '2027-03-10'::date, 45::int, 2::int, 'trays', 'greenhouse', NULL::smallint, NULL, 'Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Broccoli', 'Calabrese', 'fruit', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Broccoli' AND i.category = 'fruit_veg' AND i.is_archived = false LIMIT 1), 'planted', 'transplants', '2026-11-27'::date, '2026-12-25'::date, NULL::date, NULL::date, NULL::int, 2::int, 'trays', 'greenhouse', NULL::smallint, NULL, 'Replant after earwigs killed many of the broccoli starts. Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Broccoli', 'De Cicco', 'fruit', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Broccoli' AND i.category = 'fruit_veg' AND i.is_archived = false LIMIT 1), 'planted', 'transplants', '2026-11-27'::date, '2026-12-25'::date, NULL::date, NULL::date, NULL::int, 2::int, 'trays', 'greenhouse', NULL::smallint, NULL, 'Replant after earwigs killed many of the broccoli starts. Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Fioretto', NULL, 'other', NULL::uuid, 'planted', 'transplants', '2026-11-27'::date, '2026-12-25'::date, NULL::date, NULL::date, NULL::int, 2::int, 'trays', 'greenhouse', NULL::smallint, NULL, 'Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Murasaki Fioretto', NULL, 'other', NULL::uuid, 'planted', 'transplants', '2026-11-27'::date, '2026-12-25'::date, NULL::date, NULL::date, NULL::int, 2::int, 'trays', 'greenhouse', NULL::smallint, NULL, 'Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
  UNION ALL
  SELECT f.id, 'Fava', NULL, 'herbs', (SELECT i.id FROM items i WHERE i.farm_id = f.id AND i.name = 'Fava' AND i.category = 'herbs_leaves' AND i.is_archived = false LIMIT 1), 'planted', 'seeds', '2026-12-03'::date, NULL::date, '2027-01-22'::date, '2027-02-21'::date, 50::int, 2::int, 'rows', 'farm', 3::smallint, 'Corn Field', 'Two lines of seed per row, each seed 18 inches apart. Loaded 2026-12-07 from the task list (migration 113).', 2026::int FROM f
)
INSERT INTO plantings (farm_id, crop_name, variety, category, item_id, status, planting_stock,
      sow_date, transplant_date, harvest_start, harvest_end, days_to_maturity,
      quantity, quantity_unit, location_place, location_quadrant, location_rows,
      notes, season)
SELECT * FROM rows
WHERE NOT EXISTS (SELECT 1 FROM plantings WHERE notes LIKE '%(migration 113)%');
