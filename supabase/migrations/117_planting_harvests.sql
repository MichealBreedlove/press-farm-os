-- 117_planting_harvests.sql
--
-- Harvest record (Planting Calendar build 3, 2026-12-07): what each planting
-- has actually given. A row is written when a pick-list line is ticked as
-- picked — the ordered amount, against the planting of that crop that is in
-- harvest — or entered by hand on the planting. Additive: one new table.
--
-- Deliveries stay the money record. Nothing here feeds a dollar figure.
--
--   planting_harvests.planting_id    the planting it came from (rows go with
--                                    the planting if it is deleted)
--   planting_harvests.harvested_on   the day it was picked
--   planting_harvests.quantity/unit  the amount, in an order unit (ea, lg, …)
--   planting_harvests.source         'pick' (from the pick list) / 'manual'
--   planting_harvests.order_item_id  the pick-list line it came from. UNIQUE:
--                                    one record per line, so ticking twice
--                                    never counts twice. The record goes with
--                                    the line when the line is deleted (an
--                                    order edit replaces its lines).
--
-- RLS: admin only, like every other farm-side table. The app reads and writes
-- it through the service-role client behind role-gated routes.
--
-- Rollback:
--   drop table if exists planting_harvests;

create table if not exists planting_harvests (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farms(id) on delete cascade,
  planting_id uuid not null references plantings(id) on delete cascade,
  harvested_on date not null,
  quantity numeric not null check (quantity > 0 and quantity <= 1000000),
  unit text not null check (char_length(unit) between 1 and 12),
  source text not null default 'manual' check (source in ('pick', 'manual')),
  order_item_id uuid references order_items(id) on delete cascade,
  notes text check (notes is null or char_length(notes) <= 500),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists planting_harvests_order_item_key
  on planting_harvests (order_item_id)
  where order_item_id is not null;

create index if not exists planting_harvests_planting_idx
  on planting_harvests (planting_id);

alter table planting_harvests enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where tablename = 'planting_harvests' and policyname = 'Admin full access to planting_harvests'
  ) then
    create policy "Admin full access to planting_harvests"
      on planting_harvests for all
      using (private.is_admin())
      with check (private.is_admin());
  end if;
end $$;

drop trigger if exists update_planting_harvests_updated_at on planting_harvests;
create trigger update_planting_harvests_updated_at
  before update on planting_harvests
  for each row execute function update_updated_at();

comment on table planting_harvests is 'What each planting has given: one row per pick (from the pick list or entered by hand). Not a money record.';
comment on column planting_harvests.order_item_id is 'The pick-list line this record came from; unique, so a line is counted once.';
