-- 112: Where a planting is — the same three fields farm_tasks got in 106
--
--   location_place     'farm' | 'greenhouse' | 'press' | 'understudy'
--   location_quadrant  field quadrant number (farm)
--   location_rows      free text, e.g. "5-6" or "4, 7"
--
-- All optional. They put a planting on the row map of the Planting Calendar
-- (/admin/crop-plan): one lane per numbered row, so free rows and two crops
-- booked into the same row both show. The older free-text `location` column
-- stays, for ground outside the numbered rows ("Garlic field", "Back wall").
-- Row parsing and the lanes live in src/lib/planting-calendar/.
-- Additive; `plantings` held no rows when this was written.
-- Rollback: ALTER TABLE plantings DROP COLUMN location_place,
--   DROP COLUMN location_quadrant, DROP COLUMN location_rows;

ALTER TABLE plantings
  ADD COLUMN IF NOT EXISTS location_place text CHECK (location_place IS NULL OR location_place IN ('farm','greenhouse','press','understudy')),
  ADD COLUMN IF NOT EXISTS location_quadrant smallint CHECK (location_quadrant IS NULL OR location_quadrant BETWEEN 1 AND 20),
  ADD COLUMN IF NOT EXISTS location_rows text CHECK (location_rows IS NULL OR char_length(location_rows) <= 40);
