-- 120_oxheart_carrots_year_and_season_split.sql
-- DATA FIX — Oxheart Carrots, logged numbers re-split by year and season
-- (Micheal, 2026-12-09).
--
-- Before: of the $16,828.00 of Oxheart Carrots logged in 2025 + 2026,
-- $10,824.00 (64%) sat in January 2026.
--
-- Asked for: 25% of the 2025 + 2026 total in 2026, 75% in 2025; the 2025
-- carrots 65% in the fall and 35% in the winter.
--
-- How it is done (the grand total does not change — carrots only move):
--   * Only the by-the-each lines at $3.50 for Press move (4,237 carrots).
--     The LG-bag lines, the six $0.60 lines of January 2026 and everything
--     logged February–August 2025 ($1,139.00) stay exactly as they are and
--     count toward their own year.
--   * January 2026: the 14 lines are scaled down in place, 3,072 → 1,181
--     carrots. 2026 becomes $4,205.50 (25.0%).
--   * Fall 2025 (Sep 1 – Nov 30): 1,546 carrots added, spread evenly, whole
--     carrots, over Press's deliveries in that stretch (one new line each).
--     Fall becomes $7,464.50.
--   * December 2025: 345 carrots added the same way. December becomes
--     $4,019.00.
--   * 2025 becomes $12,622.50 (75.0%); fall : December = 65 : 35.
--
-- Touched deliveries carry a '(migration 120: …)' notes marker, which is
-- also the re-run guard. The block raises (and rolls back) if the item's
-- total changes.
--
-- Rollback:
--   delete from delivery_items di using deliveries d
--    where d.id = di.delivery_id
--      and di.item_id = (select id from items where name = 'Oxheart Carrots' and category = 'fruit_veg')
--      and di.unit = 'ea' and di.unit_price = 3.50
--      and d.delivery_date between '2025-09-01' and '2025-12-31'
--      and di.created_at >= '2026-12-09';
--   January 2026 quantities before, by delivery date:
--     01-02 214, 01-04 214, 01-05 214, 01-09 214, 01-10 214, 01-12 214,
--     01-15 214, 01-17 214, 01-19 215, 01-22 215, 01-24 215, 01-25 215,
--     01-30 500   (plus the untouched 20 @ $0.60 lines)

DO $$
DECLARE
  v_item   uuid;
  v_press  uuid;
  v_before numeric;
  v_after  numeric;
  v_jan    numeric;
BEGIN
  SELECT id INTO v_item  FROM items WHERE name = 'Oxheart Carrots' AND category = 'fruit_veg';
  SELECT id INTO v_press FROM restaurants WHERE name = 'Press';
  IF v_item IS NULL OR v_press IS NULL THEN
    RAISE EXCEPTION 'Oxheart Carrots or Press not found';
  END IF;

  IF EXISTS (SELECT 1 FROM deliveries WHERE notes LIKE '%(migration 120:%') THEN
    RAISE NOTICE 'migration 120 already applied — nothing done';
    RETURN;
  END IF;

  SELECT sum(line_total) INTO v_before FROM delivery_items WHERE item_id = v_item;

  SELECT sum(di.quantity) INTO v_jan
    FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id
   WHERE di.item_id = v_item AND di.unit = 'ea' AND di.unit_price = 3.50
     AND d.restaurant_id = v_press
     AND d.delivery_date BETWEEN '2026-01-01' AND '2026-01-31';
  IF v_jan IS DISTINCT FROM 3072 THEN
    RAISE EXCEPTION 'January 2026 carrots are % (expected 3072) — data changed, stopping', v_jan;
  END IF;

  -- Mark the deliveries that are about to change.
  UPDATE deliveries d
     SET notes = concat_ws(' ', nullif(d.notes, ''),
                 '(migration 120: Oxheart Carrots re-split 25% 2026 / 75% 2025, fall 65 / winter 35)')
   WHERE d.restaurant_id = v_press
     AND (d.delivery_date BETWEEN '2025-09-01' AND '2025-12-31'
          OR d.id IN (SELECT di.delivery_id FROM delivery_items di
                       JOIN deliveries d2 ON d2.id = di.delivery_id
                      WHERE di.item_id = v_item AND di.unit = 'ea' AND di.unit_price = 3.50
                        AND d2.delivery_date BETWEEN '2026-01-01' AND '2026-01-31'));

  -- January 2026: 3,072 → 1,181, in place, largest remainders first.
  WITH j AS (
    SELECT di.id,
           floor(di.quantity * 1181 / 3072) AS f,
           row_number() OVER (
             ORDER BY (di.quantity * 1181 / 3072) - floor(di.quantity * 1181 / 3072) DESC,
                      d.delivery_date, di.id) AS rn
      FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id
     WHERE di.item_id = v_item AND di.unit = 'ea' AND di.unit_price = 3.50
       AND d.restaurant_id = v_press
       AND d.delivery_date BETWEEN '2026-01-01' AND '2026-01-31'
  ), t AS (SELECT 1181 - sum(f) AS rem FROM j)
  UPDATE delivery_items di
     SET quantity = j.f + CASE WHEN j.rn <= t.rem THEN 1 ELSE 0 END
    FROM j, t
   WHERE di.id = j.id;

  -- Fall 2025: +1,546 over Press's deliveries of Sep 1 – Nov 30.
  INSERT INTO delivery_items (delivery_id, item_id, quantity, unit, unit_price)
  SELECT s.id, v_item,
         floor(1546 / s.n) + CASE WHEN s.rn <= 1546 % s.n THEN 1 ELSE 0 END,
         'ea', 3.50
    FROM (SELECT d.id,
                 row_number() OVER (ORDER BY d.delivery_date, d.id) AS rn,
                 count(*) OVER () AS n
            FROM deliveries d
           WHERE d.restaurant_id = v_press
             AND d.delivery_date BETWEEN '2025-09-01' AND '2025-11-30') s;

  -- December 2025: +345 over Press's December deliveries.
  INSERT INTO delivery_items (delivery_id, item_id, quantity, unit, unit_price)
  SELECT s.id, v_item,
         floor(345 / s.n) + CASE WHEN s.rn <= 345 % s.n THEN 1 ELSE 0 END,
         'ea', 3.50
    FROM (SELECT d.id,
                 row_number() OVER (ORDER BY d.delivery_date, d.id) AS rn,
                 count(*) OVER () AS n
            FROM deliveries d
           WHERE d.restaurant_id = v_press
             AND d.delivery_date BETWEEN '2025-12-01' AND '2025-12-31') s;

  SELECT sum(line_total) INTO v_after FROM delivery_items WHERE item_id = v_item;
  IF v_after IS DISTINCT FROM v_before THEN
    RAISE EXCEPTION 'Oxheart Carrots total changed: % → % — rolled back', v_before, v_after;
  END IF;
END $$;
