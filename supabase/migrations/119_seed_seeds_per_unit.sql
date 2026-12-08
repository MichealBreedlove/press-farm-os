-- 119_seed_seeds_per_unit.sql
--
-- Seed lots by weight (2026-12-07). Micheal weighs what is left of a lot in
-- grams. To set that against a plan counted in seeds, a lot records how many
-- seeds are in ONE of its unit — seeds per gram for a lot kept in grams,
-- seeds per packet for one kept in packets.
--
--   seeds.seeds_per_unit   seeds in one `quantity_unit`. Empty until entered:
--                          nothing is guessed, and a lot without it still
--                          reads "compare by hand" on the seed order.
--
-- Additive. Rollback:
--   alter table seeds drop column if exists seeds_per_unit;

alter table seeds
  add column if not exists seeds_per_unit numeric check (seeds_per_unit is null or (seeds_per_unit > 0 and seeds_per_unit <= 1000000));

comment on column seeds.seeds_per_unit is 'Seeds in one quantity_unit (seeds per gram, per packet…). Null = not known; the lot cannot be set against a need counted in seeds.';
