-- 121_oxheart_carrots_fall_65_of_2025.sql
-- DATA FIX (follows 120) — Micheal, 2026-12-09: "Make fall 65% of all of 2025".
--
-- After 120, fall (Sep–Nov 2025) was 65% of fall + December, which is 59% of
-- the whole of 2025 because $1,139.00 is logged February–August. This moves
-- 211 carrots ($738.50) from December 2025 into fall 2025:
--
--   fall 2025      $7,464.50 → $8,203.00   (65.0% of 2025)
--   December 2025  $4,019.00 → $3,280.50   (26.0%)
--   Feb–Aug 2025   $1,139.00   untouched    ( 9.0%)
--   2025 total     $12,622.50  unchanged    (75% of 2025 + 2026)
--   2026           $4,205.50   unchanged    (25%)
--
-- Only the lines migration 120 added are changed (Press, by the each, $3.50,
-- created 2026-12-09 or later): the 51 fall lines each gain 4 carrots (the
-- first 7 gain 5), the 12 December lines go from 28–29 to 11 (the first 2 to
-- 12). The block raises, and rolls back, if those lines are not as 120 left
-- them or if the item's total changes — so a second run stops with an error.
--
-- Rollback: fall lines of 120 back to 30 (first 16 by date: 31); December
-- lines of 120 back to 28 (first 9 by date: 29).

DO $$
DECLARE
  v_item   uuid;
  v_press  uuid;
  v_before numeric;
  v_after  numeric;
  v_n      int;
  v_sum    numeric;
BEGIN
  SELECT id INTO v_item  FROM items WHERE name = 'Oxheart Carrots' AND category = 'fruit_veg';
  SELECT id INTO v_press FROM restaurants WHERE name = 'Press';
  IF v_item IS NULL OR v_press IS NULL THEN
    RAISE EXCEPTION 'Oxheart Carrots or Press not found';
  END IF;

  SELECT sum(line_total) INTO v_before FROM delivery_items WHERE item_id = v_item;

  SELECT count(*), sum(di.quantity) INTO v_n, v_sum
    FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id
   WHERE di.item_id = v_item AND di.unit = 'ea' AND di.unit_price = 3.50
     AND di.created_at >= '2026-12-09' AND d.restaurant_id = v_press
     AND d.delivery_date BETWEEN '2025-09-01' AND '2025-11-30';
  IF v_n <> 51 OR v_sum <> 1546 THEN
    RAISE EXCEPTION 'fall lines of migration 120 are % lines / % carrots (expected 51 / 1546) — stopping', v_n, v_sum;
  END IF;

  SELECT count(*), sum(di.quantity) INTO v_n, v_sum
    FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id
   WHERE di.item_id = v_item AND di.unit = 'ea' AND di.unit_price = 3.50
     AND di.created_at >= '2026-12-09' AND d.restaurant_id = v_press
     AND d.delivery_date BETWEEN '2025-12-01' AND '2025-12-31';
  IF v_n <> 12 OR v_sum <> 345 THEN
    RAISE EXCEPTION 'December lines of migration 120 are % lines / % carrots (expected 12 / 345) — stopping', v_n, v_sum;
  END IF;

  -- Fall: +211 (4 each, 5 on the first 7 by date).
  WITH f AS (
    SELECT di.id, row_number() OVER (ORDER BY d.delivery_date, d.id) AS rn
      FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id
     WHERE di.item_id = v_item AND di.unit = 'ea' AND di.unit_price = 3.50
       AND di.created_at >= '2026-12-09' AND d.restaurant_id = v_press
       AND d.delivery_date BETWEEN '2025-09-01' AND '2025-11-30'
  )
  UPDATE delivery_items di
     SET quantity = di.quantity + 4 + CASE WHEN f.rn <= 7 THEN 1 ELSE 0 END
    FROM f WHERE di.id = f.id;

  -- December: 345 → 134 (11 each, 12 on the first 2 by date).
  WITH w AS (
    SELECT di.id, row_number() OVER (ORDER BY d.delivery_date, d.id) AS rn
      FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id
     WHERE di.item_id = v_item AND di.unit = 'ea' AND di.unit_price = 3.50
       AND di.created_at >= '2026-12-09' AND d.restaurant_id = v_press
       AND d.delivery_date BETWEEN '2025-12-01' AND '2025-12-31'
  )
  UPDATE delivery_items di
     SET quantity = 11 + CASE WHEN w.rn <= 2 THEN 1 ELSE 0 END
    FROM w WHERE di.id = w.id;

  SELECT sum(line_total) INTO v_after FROM delivery_items WHERE item_id = v_item;
  IF v_after IS DISTINCT FROM v_before THEN
    RAISE EXCEPTION 'Oxheart Carrots total changed: % → % — rolled back', v_before, v_after;
  END IF;
END $$;
