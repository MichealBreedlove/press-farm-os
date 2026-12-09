-- 122 — DATA FIX: planter-box production values brought down to realistic picks
--
-- Micheal, 2026-12-09: the planter-box numbers are too high ("I don't think we
-- brought in two thousand dollars worth of lemon basil from that one plant").
-- Chefs do pick from the boxes constantly, but not more than the farm delivers.
-- The 2026-09-28 re-rate (081 + 082) assumed a SM (or LG) from every plant four
-- days a week: $77,008 for 2026 against $88,701 delivered by the whole farm.
--
-- New model: start from the ORIGINAL per-plant estimate of 2026-09-26 (one pick
-- a week, before the flat x2.5 — still in each note as "(was $X)"), then one
-- multiplier by what the kitchen uses from the plant (Micheal, 2026-12-09):
--   fruit   x1.5  tomatoes, currant tomatoes, cucumbers, squash, pumpkins —
--                 the fruit a plant sets, plus leaves and tendrils
--   two     x3    perennial herbs and flowers, annual flowers — leaves AND flowers
--   one     x2    basil, annual leaves (Summer Savory, New Zealand Spinach,
--                 Purple Stardust) — leaves only
--   star    x1    Star Flower + Bidens — flowers only; Micheal's own $200 a week
--                 across the seven plantings (never had the x2.5)
-- The multipliers are estimates, not measurements.
--
-- Per planting: new = current x (9/26 value / 9/28 full-season value) x m / 2.5
-- (/ 1 for Star Flower + Bidens). Working from the CURRENT value keeps the
-- proration of plantings that were pulled early (085, 092, 103).
--
-- 2026 total: $77,008.30 -> $40,140.13 (-47.9%). By group:
--   fruit $19,655.70 -> $6,305.57 | two $40,398.75 -> $25,826.68
--   basil $5,413.28 -> $1,353.32  | leaves $2,256.00 -> $1,128.00
--   star $9,284.57 -> $5,526.56
-- Untouched: the four table grapes (first crop 2027) and the $0 winter plantings.
--
-- Idempotent: only rows whose notes still start 'Est. 2026-09-28:' change.
-- The old value is kept in the note: rollback =
--   UPDATE planter_box_plantings
--   SET value_amount = replace(substring(notes from 'was \$([0-9.,]+); migration 122'), ',', '')::numeric,
--       notes = substring(notes from 'Prev: (.*)$')
--   WHERE notes LIKE 'Est. 2026-12-09:%migration 122%';

WITH c AS (
  SELECT id, value_amount AS old_v, notes AS old_notes,
    replace(substring(notes from 'was \$([0-9.,]+)\)'), ',', '')::numeric AS v926,
    coalesce(replace(substring(notes from 'was \$([0-9.,]+) thr'), ',', '')::numeric, value_amount) AS v928,
    CASE WHEN notes ILIKE '%$200/wk combined%' THEN 'star'
         WHEN name ~* '(tomato|cucumber|squash|pumpkin)' THEN 'fruit'
         WHEN name ~* 'basil' THEN 'one'
         WHEN name IN ('Summer Savory', 'New Zealand Spinach', 'Purple Stardust') THEN 'one'
         ELSE 'two' END AS grp
  FROM planter_box_plantings
  WHERE value_amount > 0
    AND notes LIKE 'Est. 2026-09-28:%'
), f AS (
  SELECT id, old_v, old_notes, grp,
    v926 / v928 * (CASE grp WHEN 'star' THEN 1
                            WHEN 'fruit' THEN 1.5 / 2.5
                            WHEN 'two' THEN 3 / 2.5
                            ELSE 2 / 2.5 END) AS factor
  FROM c
  WHERE v926 IS NOT NULL AND v928 > 0
)
UPDATE planter_box_plantings p
SET value_amount = round(f.old_v * f.factor, 2),
    notes = 'Est. 2026-12-09: realistic picks per Micheal — '
            || (CASE f.grp WHEN 'star' THEN 'flowers only, $200/wk across the seven plantings'
                           WHEN 'fruit' THEN 'fruit plus leaves and tendrils, 1.5x the one-pick-a-week estimate'
                           WHEN 'two' THEN 'leaves and flowers, 3x the one-pick-a-week estimate'
                           ELSE 'leaves only, 2x the one-pick-a-week estimate' END)
            || ' (was $' || f.old_v::text || '; migration 122). Prev: ' || f.old_notes
FROM f
WHERE p.id = f.id;
