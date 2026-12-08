# Press Farm OS — Claude Code Context

## What This Is

Farm-to-kitchen ordering and availability management system for Press Farm (Yountville, CA).
Replaces manual Excel order sheets with a mobile-first web app.

**Two user types:**
- **Admin (Micheal)** — iPhone-first. Manages availability, reviews orders, logs deliveries, tracks expenses + labor + crop plan, runs financial reports.
- **Chefs (Press + Under-Study)** — Magic link auth. Place orders the night before delivery (Thu/Sat/Mon schedule). Rotating staff.

Restaurants modeled: **Press**, **Under-Study**, plus an **Events** pseudo-restaurant whose items appear on Press + Under-Study order forms but save under the chef's own restaurant.

## Stack

| Layer | Tech |
|-------|------|
| Framework | Next.js 14 App Router + TypeScript (strict) |
| Database | Supabase (PostgreSQL 15), project ref `rxdfjaseilmjvcwamqyk` |
| Auth | Supabase Auth (magic link for chefs, email+password for admin) |
| Hosting | Vercel — auto-deploys from `main` |
| Email | Resend + React Email |
| Charts | Recharts |
| AI | Anthropic SDK (`@anthropic-ai/sdk`) — inbound-email task extraction, catalog audit, bulk item-content drafting, crop recommendations, Spanish task translation. Model IDs and the names pages show for them live in `src/lib/anthropic/models.ts` (no SDK import, so client components can read the labels; labels are derived from the IDs by `modelLabel`, never typed into a page). **Claude Opus 5.5** (`OPUS_MODEL`, since 2026-12-07) runs the catalog audit, crop recommendations (the "AI Recommendations" card on the Planting Calendar) and task translation. **Claude Haiku 5.5** (`HAIKU_MODEL`, since 2026-12-07; Haiku 4.5 before) runs the high-volume calls — email extraction, item drafting (single + bulk), weekly digest note; `scripts/ai-fill-items.ts` names the same ID itself (a test keeps the two in step). Haiku 5.5 thinks by default and thinking counts against `max_tokens`: the text / JSON calls send `output_config: { effort: "low" }` with raised limits, the extraction calls keep their forced `tool_choice` (still accepted; no thinking block then). Don't send `temperature` / `top_p` / `top_k`, an assistant prefill or a fixed `budget_tokens` to either model. The switch was checked against the API docs, tsc and the build — **not against live calls** (no API key in the build sandbox) |
| Excel/CSV | SheetJS (xlsx) for legacy formats; CSV is the round-trip format |
| Styling | Tailwind + custom `farm-*` and `pf-*` token namespaces |
| Tests | Vitest — suites in top-level `tests/` (`npm test`); Playwright smoke (`npm run test:smoke`, needs a running app + `SMOKE_BASE_URL`); CI in `.github/workflows/ci.yml` runs tsc + lint + vitest on push to `main` |
| Monitoring | Sentry (`@sentry/nextjs`) — inert until `NEXT_PUBLIC_SENTRY_DSN` is set in Vercel |

Repo: github.com/MichealBreedlove/press-farm-os
Local: `D:\LLM\LLM Projects\press-farm-os`

## Repo Structure

```
src/
  app/
    login/                       # Username/password + magic link login
    signup/                      # Public chef self-signup (open registration)
    order/                       # Chef portal — list / review (submit lands on /history/[orderId]?placed=1)
    events/                      # Chef event-request flow (advance orders for events)
    history/                     # Chef order history
    receiver/                    # Destination-side unpack / check-in (+ archive)
    harvest/                     # Harvester portal — combined pick list + add extras, EN/ES toggle
    about/                       # Public — partner restaurants, brand voice
    admin/
      dashboard/                 # Admin home (weather widget, stats)
      items/                     # Catalog list + [itemId] detail (+ data/, photos/, audit/)
      availability/              # /[date] editor: per-unit / size / color / variety toggles (+ offer-sheet)
      orders/                    # Dashboard + [date] detail + harvest list
      deliveries/                # Log + [date] detail + finalize (+ data/)
      expenses/                  # Farm expense log (+ data/)
      labor/                     # Time tracking + weekly timesheet email
      growing/                   # Hub: overview + shared tabs over crop-plan / planter-boxes / seeds / microgreens
      crop-plan/                 # Planting Calendar — Month / Rows / Crops / List / Walk views over `plantings`
      forecast/                  # Production forecasting
      seeds/                     # Seed inventory + sowings + germination tests
      microgreens/               # Microgreens production module (see What's Shipping)
      tasks/                     # Unified automated operations list (recurring sow / advance / harvest)
      inbox/                     # Inbound chef emails → AI-extracted task drafts (+ archived/)
      event-requests/            # Admin review of chef event requests
      foraging-calendar/         # Seasonal foraging reference calendar
      calendar/                  # Monthly grid with order/delivery/notify badges
      notes/                     # Farm notes
      reports/                   # income, expenses, items, yoy, executive, crops, labor-efficiency
      settings/                  # Users / data-check / emails / suggestions
      ui-kit/                    # Brand reference page
    api/
      orders/                    # Submit / update / shortage
      availability/              # Publish / duplicate / toggle / notify / ordering lock / forecast-email
      deliveries/                # Log / finalize / export
      expenses/, items/          # CRUD + export
      import/                    # items-csv, expenses-csv, deliveries-csv
      labor/                     # CRUD + send-timesheet
      ai/                        # Anthropic-backed: draft-item-content, catalog-audit, bulk-fill-items, crop-recommendations
      tasks/                     # Task CRUD + complete/snooze/reopen/cancel + draft confirm/dismiss
      inbound/                   # Resend inbound webhook (signature-verified) — chef email replies
      cron/                      # tasks-regenerate, receiver-notify, weekly-update-watchdog (Bearer CRON_SECRET, fail-closed)
      receiver/, seeds/, event-requests/, microgreens/
      plantings/, crop-plan/, notes/, photos/, suggestions/
      reports/                   # monthly, income, top-items, weekly-digest
      v1/                        # Public READ-ONLY (GET only) — items / orders / deliveries / expenses / availability / stats
      users/                     # CRUD + welcome email
      delivery-dates/, settings/, upload/, test-email/, test-emails-bulk/, email-status/
    auth/callback/               # Supabase auth redirect handler
  components/
    shared/                      # EditorialHero, FloralCorners, BottomNav, etc.
    order/                       # Multi-unit + multi-size + multi-color + multi-variety order form
    admin/                       # OrderCard, AvailabilityEditor, HarvestList, microgreens/, seeds/, etc.
  emails/                        # React Email templates
  lib/
    supabase/                    # client.ts (browser), server.ts, admin.ts (service role), middleware.ts
    resend/                      # client.ts + inbound.ts (HMAC signature verification)
    extraction/                  # AI parsing of inbound emails → item-requests / task-schedule
    tasks/                       # Recurring-task + microgreens regeneration, task queries
    forecasting/                 # Availability bucket + year-view forecasting
    microgreens/                 # Sow-plan algorithm, stages, seed data
    planting-calendar/           # Planting Calendar pure core: stages, milestones, row lanes, overlaps, supply gaps, input sanitizer; view.ts = weeks, bar dates, frost, filters, list sort + CSV; layout.ts = field layout, feet per row, over-length rows, rows with room; tasks.ts = which tasks a planting should have (pure); server.ts = keeps `farm_tasks` and `plantings` in step (service-role, NOT exported from index.ts); row.ts = `toPlantingRow`, the one place a database row becomes a calendar row; walk.ts = the field walk (what is in each row today, push / extend, "add what's here", notes per row)
    flower-images.ts             # name → /assets/pressfarm/flowers/*.png resolver
    api-auth.ts                  # validateApiKey (v1 shared-key gate)
    constants.ts                 # Categories, units, sizes, statuses (single source of truth)
    utils.ts                     # Date / currency formatting
  types/
    database.ts                  # DB types — regenerated; covers 37 tables + 4 views. Remaining `(as any)` casts are legacy, not required
    index.ts                     # App-level types + enriched join shapes
tests/                           # Vitest suites (microgreens, forecasting, tasks, harvest, api)
scripts/
  optimize-images.mjs            # Idempotent brand-image downsizer (npm run optimize:images)
  optimize-svg-logos.mjs         # Shrinks the base64 rasters EMBEDDED in logo SVGs (idempotent)
public/assets/pressfarm/
  logo/                          # Mandala (color/mono/gold/black), seal, lockups, app icon
  flowers/                       # ~38 hand-illustrated botanicals — used by flower-images.ts
supabase/migrations/             # Numbered NNN_*.sql (see table — 044/047/062 used twice, 069 three times)
```

## Database Migrations

Base schema + microgreens (045), seed inventory (046), inbound-email/inbox (060: `inbound_messages`, `inbox_task_drafts`), order accountability (058: `order_audit`), and farm tasks (062: `farm_tasks`). Numbers **044, 047, and 062 are each used by two files, and 069 by three** that all shipped (historical collisions; don't "fix" them). 064 confirmed applied — the live security advisors are clean; 066 + 067 + 068 applied via the Supabase MCP; 069–071 shipped with their features (production value, event orders, substitutions); 072 (variety selection), 073 (harvester role), 074 (lemon verbena), 075 (weekly update log), 076 + 077 (delivery backfill & top-up), and 078 (Press availability restore) applied via the Supabase MCP. **Next migration number is 116 (115 = field-walk notes — `farm_notes.location_place` / `location_quadrant` / `location_rows` / `planting_id` / `photo_urls` / `task_id`, applied 2026-12-07 via the Supabase MCP; 114 = planting tasks — `farm_tasks.planting_id` / `planting_step`, task source `planting`, `plantings.tasks_on` / `task_assignee_ids`, applied 2026-12-07 via the Supabase MCP; 113 = DATA load of the 14 plantings the task list records for 2026-11-21 → 2026-12-03 plus the 10/16 turnips — applied 2026-12-07 via the Supabase MCP, after that day's chef update went out at 3:30 PM (harvest windows feed that email); 112 = `plantings.location_place` / `location_quadrant` / `location_rows` for the Planting Calendar row map, applied 2026-12-07 via the Supabase MCP (the page still probes for the column, so it also runs against a database without it); 111 = carrot split corrected — January 2026 lines back to Oxheart, November lines Parisian at $1.20 each (20 per LG), Oxheart counted by the each, data-only, applied 2026-11-22; 110 = Parisian Carrots item + `Carrots` renamed `Oxheart Carrots` (its move of ALL 2026 lines was corrected by 111), data-only, applied 2026-11-22; 109 = open microgreen tasks → Greenhouse, data-only, applied 2026-11-21; 108 = location backfill for 11 open job-list / recurring tasks, data-only, applied 2026-11-21; 107 = `head_farmhand` role (Peter Jacobsen), applied 2026-11-21; 106 = task location — `farm_tasks.location_place` / `location_quadrant` / `location_rows`, applied 2026-11-21; 105 = `farm_tasks.assignee_ids uuid[]` — several people per task / per step, applied 2026-11-21; 104 = multi-step farm tasks — `farm_tasks.stage_group_id` / `stage_index` / `stage_offset_days`, applied 2026-11-21; 103 = `profiles.must_change_password` — forced password change at next sign-in, applied 2026-11-21; 102 = Microgreens category cleanup — 17 field-cut items moved to herbs_leaves, 2 duplicates archived, data-only, applied 2026-11-21; 101 = `farm_tasks.assigned_to` for task assignment, applied 2026-11-21; 100 = `liaison` added to the `profiles.role` CHECK for the Farm Liaison portal, applied 2026-11-20; 098 = `farm_tasks.photo_urls` / `title_es` / `description_es` / `completed_by` for the Farm Hand task list + 099 = Spanish backfill for the 18 open job-list tasks, both applied 2026-11-20; 097 = default_price $20 on Moonshadow / Red Frills / Golden Frills / Wasabina (had none; LG $20 / SM $10 unchanged), data-only, applied 2026-11-09; 096 = small-leaf size lists normalized to "Baby, Small, Medium, Large" (Moonshadow, Red Frills, Golden Frills, Wasabina, micro Kale Mix) + "Small. Medium" typo fixes (herbs Kale Mix, Tomatillo) + Wasabinia → Wasabina rename with a correct chef note, data-only, applied 2026-11-09; 095 = Shiso activated (ideal_harvest_day 26 → 27 so it sows Friday) + 1 tray weekly Thursday demand from 11/26, applied 2026-10-26; 094 = four bulk delivery lines (Carrots 1/25/26, Turnip Leaves 11/7/25, Patty Pan 8/10/26, Turnip 5/23/26) spread over the prior 4 weeks of deliveries, totals unchanged, applied 2026-10-25; 093 = Wasabinia + Moonshadow photos → square repo assets `/assets/pressfarm/items/{wasabina,moonshadow}.jpg`, applied 2026-10-12; 092 = U16 + U18 Squash set `removed`, end_date 2026-08-15, value prorated $1,080 → $752.02 each, applied 2026-10-11; 091 = Radish → Q1 rows 4-5, Turnip → Q1 rows 6-7 (French carrot task move to rows 8-9 still pending), applied 2026-10-11; 090 = Figs LG $5.65 → $20 / SM $2.83 → $8 ($8/lb), applied 2026-10-11; 089 = Figs green-bin price $33.90 → $120 (15 lb × $8/lb), applied 2026-10-11; 088 = Radish + Turnip recurring sow → every 14d, direct seed every ½" (job-list sow tasks superseded), applied 2026-10-11; 087 = microgreens restart after the 10/05 heat die-off, 085 + 086 = ST planter-box inventory refresh + corrections — all data-only, applied 2026-10-09; 083 = availability_items.published_at + 084 = Under-Study availability realignment, both applied 2026-10-05 via the Supabase MCP; 081 + 082 = planter-box daily-pick re-rating, data-only, applied 2026-09-28; 079 = planter_boxes.sort_order, applied 2026-09-26; 080 = order_items.notes, applied 2026-09-28 — both via the Supabase MCP).** Read latest first when scoping work.

> **Prod/repo migration drift:** Supabase's *tracked* migration history doesn't mirror this repo — most repo migrations were run untracked via the SQL editor, and prod additionally contains MCP-applied migrations with no repo file (a `reporting` schema with cron + vault jobs, `farmer_pay_rates`, mustard-consolidation data fixes, and a `prevent_role_escalation` trigger on `profiles` (fixed 2026-07-20 to exempt service-role/no-JWT writes — it originally blocked the app's own admin API from setting roles)). Treat the repo files as the schema source of truth for `public`, but check prod before assuming a name is free.

| # | File | What it added |
|---|------|---------------|
| 001 | initial_schema | farms, restaurants, profiles, items, availability_items, orders, order_items, delivery_dates |
| 002 | rls_policies | RLS + `is_admin()` + `user_restaurant_ids()` helpers |
| 003 | functions_triggers | `update_updated_at`, `handle_new_user`, `update_delivery_total` |
| 004 | seed_data | Press Farm + Press + Under-Study + initial items + delivery dates |
| 005 | delivery_tracking | price_history, price_catalog, deliveries, delivery_items |
| 006 | farm_expenses | farm_expenses table |
| 007 | notifications_views | notifications, `financial_periods`, `most_ordered_items` views |
| 008 | extend_seed | Additional seed data |
| 009 | phase2_features | Phase 2 scaffolding |
| 010 | crop_plan | Crop plan |
| 011 | plantings | Plantings table |
| 012 | farm_settings | Farm settings |
| 013 | expense_vendor | Expense vendor field |
| 014 | growing_data_tasks_uploads | Growing data + tasks + uploads |
| 015 | suggestions | Chef suggestions table |
| 016 | item_sizes | Item sizes (comma-separated free text) |
| 017 | farm_notes | Farm notes |
| 018 | storage_bucket | Supabase storage bucket |
| 019 | availability_sizes_colors | `available_sizes`, `available_colors` per availability_item |
| 020 | pack_manager | `pack_inventory` table — container on-hand tracking |
| 021 | multi_unit_items | `unit_type` becomes comma-separated; `available_units` override; `gb` (Green Bin) added |
| 022 | per_unit_pricing | `items.unit_prices` JSONB map; `default_price` is fallback |
| 023 | event_items | `is_event_item` flag — Events folded into Press/Under-Study order forms |
| 024 | receiver_role | Adds `receiver` role for destination-side unpack/check-in |
| 025 | receiver_notify_log | Logs each "Finish & Send to Receiver" send |
| 026 | storage_admin_only | Replaces broad storage policies with admin-only writes |
| 027 | order_item_multi_unit | `order_items.unit` so a single line can be SM+LG of same item |
| 028 | press_bar_items | `is_press_bar_item` flag on items |
| 029 | press_bar_restaurant | Adds Press Bar as a restaurant |
| 030 | show_in_regular_menu | Items can appear on Regular / Events / Press Bar menus simultaneously |
| 031 | parent_items | `parent_item_id` — group Squash → Blossoms/Tendrils/Leaves |
| 032 | items_unique_per_category | UNIQUE(farm_id, name, category) replaces UNIQUE(farm_id, name) |
| 033 | order_item_picked | `order_items.picked_at` for per-restaurant pick list |
| 034 | receiver_received | `order_items.received_at` + receiver close-out fields |
| 035 | shared_restaurant_accounts | Wires shared chef accounts after admin creates them in Auth |
| 036 | labor_clock_times | Time-of-day fields on `labor_entries` (in/lunch/out) |
| 037 | item_consolidation_and_parents | Manual cleanup from Micheal's 2026-05-11 audit |
| 038 | backfill_q1_q2_2026_deliveries | Imports 313 historical delivery rows (Mar 7 – May 4, 2026) |
| 039 | fix_nasturtium_leaves_price | Nasturtium Leaves: $0.40 EA (was $15 LG carry-over bug) |
| 040 | events_restaurant | Re-creates Events pseudo-restaurant for shared `events` account |
| 041 | event_requests | `event_requests` table — chef advance-order flow for upcoming events |
| 042 | event_request_groups | `event_group_id` column — multi-item event submissions |
| 043 | revoke_trigger_function_grants | Strips EXECUTE from PUBLIC/anon/auth on trigger functions |
| 044 | drop_unused_indexes | Drops 22 never-scanned indexes (see file for advisor-noise notes) |
| 044 | repricing_2026_05_18 | 37 UPDATE statements on `items.unit_prices` from Micheal's 2026-05-18 list (filename collision with 044_drop_unused_indexes — both shipped) |
| 045 | microgreens_module | `microgreen_crops`, `_demand`, `_batches`, `_trays`, `_harvests` + `microgreen_tray_status` enum |
| 046 | seed_inventory | `seeds`, `seed_sowings`, `seed_germination_tests` + `seeds_with_on_hand` view + `plantings.seed_id` FK |
| 047 | fix_nasturtium_leaves_miscategorization | Data fix — Nasturtium leaves category (collides with 047_microgreens_units) |
| 047 | microgreens_units | Unit-based yield + demand for microgreens (collides with 047_fix_nasturtium…) |
| 048 | fix_nasturtium_items | Nasturtium catalog cleanup (data-only) |
| 049 | nasturtium_leaf_palm_size | Adds "Palm" size to Nasturtium leaves |
| 050 | delivery_item_size | `delivery_items` size descriptor for drop-off logging |
| 051 | delivery_data_cleanup | Historical delivery data corrections |
| 052 | item_name_casing | Item name casing + consolidation |
| 053 | fill_unpriced_items | Fill unpriced items + consolidate Bean→Beans |
| 054 | plant_part_grouping | Fennel parts, Nasturtium capers, plant-part grouping |
| 055 | bucket_b_plant_parts | Bucket B plant-part splits |
| 056 | fix_nasturtium_flower_price | Nasturtium Flowers price fix |
| 057 | order_item_menu_section | `order_items` menu-section provenance (which menu the line came from) |
| 058 | order_accountability | `order_audit` table + who-placed / who-last-edited tracking on orders |
| 059 | items_seasonal_months | `items.seasonal_months` array |
| 060 | inbound_replies | `inbound_messages` + `inbox_task_drafts` — chef email replies → AI task drafts |
| 061 | fix_lg_qty_outliers | Targeted delivery + catalog corrections |
| 062 | farm_tasks | `farm_tasks` — unified automated operations list (recurring sow/advance/harvest) |
| 062 | microgreen_harvest_stage | `harvest_stage` enum + one-time timing bump (collides with 062_farm_tasks) |
| 063 | seed_puff_ball_marigold | Adds Puff Ball Marigold to catalog, published AVAILABLE |
| 064 | security_advisor_fixes | `seeds_with_on_hand` → security_invoker; revoke `match_inbound_sender` from anon/authenticated; pin `slide_recurring_anchor` search_path (DDL-only, no code change) |
| 065 | microgreen_demand_interval | `microgreen_demand.interval_weeks` (1=weekly default, 2=biweekly, …; anchored to `effective_from` or a fixed epoch) so demand can recur on a multi-week cadence; also drops the stale `target_oz > 0` CHECK that 047 left behind (it silently rejected unit-based inserts) |
| 066 | submit_order_rpc | `submit_order_with_items()` — atomic order submission (order upsert + item replace/merge in one transaction, SECURITY INVOKER so chef RLS applies; raises `ORDER_LOCKED` if status moved past chef-editable). POST `/api/orders` calls it via `.rpc()` |
| 067 | order_idempotency_and_submitted_at | Adds `orders.last_submission_token` + a `p_idempotency_key` arg to `submit_order_with_items()` (drops the 8-arg 066 overload): a retry carrying the same token is a no-op, so a lost-response retry can't re-merge and double an order. Also fixes 066 clobbering `submitted_at` on every edit — `ON CONFLICT` now `COALESCE`s it so the original submission time survives (edits live in `last_edited_*`) |
| 068 | submit_order_ordering_open_guard | `submit_order_with_items()` re-checks `delivery_dates.ordering_open` inside the transaction (raises `ORDERING_CLOSED`), closing the TOCTOU window where an admin closing the date between the route's JS pre-check and the write could still let a submission land. Signature unchanged from 067 (CREATE OR REPLACE) |
| 069 | item_size_prices | `items.size_prices` JSONB — per-SIZE pricing tier, most specific: size_prices[size] → unit_prices[unit] → default_price (collides with the other two 069s) |
| 069 | order_event_date | `orders.event_date` + `orders.event_name` — Events-team orders carry the event's own date distinct from delivery_date |
| 069 | production_value | `planter_boxes`, `planter_box_plantings`, `planter_box_activity` + `microgreen_crops.value_per_tray` — self-harvested production value stream, separate from `delivery_items` |
| 070 | orders_multiple_event_orders_per_date | One-order-per-(restaurant, date) becomes a PARTIAL unique index — Events orders (event_date NOT NULL) may repeat per date; chef orders stay unique |
| 071 | order_item_substitution | `order_items.replacement_item_id` FK + `replacement_label` / qty / unit — shortage substitution recorded on the shorted line |
| 072 | variety_selection | `availability_items.available_varieties` + `order_items.variety_key` — varieties become a selectable dimension like sizes/colors (admin per-cycle toggle → chef picker → line-level key through harvest/receiver/history); `submit_order_with_items()` learns the new column (signature unchanged from 070) |
| 073 | harvester_role | Adds `harvester` role (CHECK constraint + `private.is_harvester()` + read-only RLS) for the /harvest field-crew portal. NOTE: prod's role helpers (is_admin/is_receiver/user_restaurant_ids) live in an untracked `private` schema — is_harvester matches that pattern |
| 074 | lemon_verbena | Adds Lemon Verbena to the catalog (data-only, modeled on Lemon Balm) — applied live 2026-07-26 via the Supabase MCP |
| 075 | weekly_update_log | `weekly_update_log` table — durable record of every chef-weekly-update send attempt (cron or manual, success/failure/skip), powering the watchdog cron |
| 076 | backfill_missing_deliveries_jul_aug_2026 | DATA FIX — recreates 13 deliveries (61 lines, $4,122.50) for Jul 11 – Aug 20 dates closed via "Mark Fulfilled" (which never wrote the finance paper trail; code fix: shared `src/lib/materialize-deliveries.ts` now runs on BOTH close-out paths). Only touches (date, restaurant) pairs with NO deliveries row; re-run is a no-op; rollback = delete rows whose notes match 'Backfilled…(migration 076)'. Applied 2026-08-21 via the Supabase MCP |
| 077 | top_up_underlogged_deliveries_jul_aug_2026 | DATA FIX (companion to 076) — fills `quantity_fulfilled`, closes the window's in_progress orders, and tops up 13 hand-logged deliveries with 69 order lines ($2,548.70) missing from `delivery_items`. Overlap guard: skips any item+unit the delivery already holds (hand logs used different size labels / variety items for the same goods, e.g. 8/8 tomatoes). Touched deliveries carry a '(migration 077)' notes marker. Applied 2026-08-21 via the Supabase MCP |
| 078 | restore_press_availability_2026_08_29 | DATA FIX — restores 25 Press availability rows for 2026-08-29 that the editor's truncated fetch clobbered to unavailable (Supabase's silent 1,000-row cap on the date-wide select; 4 restaurants × 293 items = 1,172 rows). Restored from Press's 08-27 statuses (else Under-Study's 08-29) only where Under-Study is orderable. Code fix: `src/lib/fetch-all.ts` paginates the editor/list/calendar reads. Applied 2026-08-29 via the Supabase MCP |
| 079 | planter_boxes_sort_order | `planter_boxes.sort_order` — walking-order sort (U1–U23 → ST1–ST22 → G1–G4) for the planter-box list. Applied 2026-09-26 via the Supabase MCP |
| 080 | order_item_notes | `order_items.notes` — the chef's per-line "Add a note..." text, which the order form always showed but never saved. `submit_order_with_items()` inserts it (merge updates append; absent = keep). Shown on admin order detail, flagged on the orders list, and in the admin new-order email. Applied 2026-09-28 via the Supabase MCP |
| 081 | planter_box_daily_pick_values | DATA FIX — re-rates planter-box production values: chefs pick ~4 days/wk, a SM each (LG for basil + currant tomatoes), replacing the 9/26 once-a-week ×2.5 estimates (~$53K → ~$79K season). Grapes, pumpkins, lb/wk tomatoes and the Star Flower + Bidens figure untouched. Old value kept in each note (rollback in file). Applied 2026-09-28 via the Supabase MCP |
| 082 | planter_box_daily_pick_values_rest | DATA FIX (companion to 081) — same model for Star Flower + Bidens (7 × $1,412.57), Tomatoes (3 × $900) and Pumpkins (3 × $660). Table grapes deliberately left on their season totals (bulk fruit; a pick-rate model would lower them). Applied 2026-09-28 via the Supabase MCP |
| 083 | availability_published_at | `availability_items.published_at` — set by an editor Save (POST /api/availability); NULL = carried over (chef-page materialization, Copy last cycle). A Save now re-syncs every later carried-over date for that restaurant up to the next published one, and pushes just the items the Save CHANGED (`diffAvailabilityPayload` vs the date's prior rows / its carry-over source) into every later date from the next published one onward (`planCarryForward` → `{carried, published}`; 2026-10-08: a bouquet marked unavailable on Thursday stays off Saturday/Monday until changed again on a later date). Rollover / copy-last-cycle / editor carry-over prefer the latest PUBLISHED date (`findRolloverSourceDate`). Fixes publishes "not sticking": early-materialized future dates were frozen snapshots. Backfilled for past full-catalog sets. Applied 2026-10-05 via the Supabase MCP |
| 084 | align_understudy_availability_2026_10_05 | DATA FIX — Under-Study 10/05+ carried a stale late-Sept snapshot (10 extra items available: 23–24 vs the intended 13); set to Press's status per item/date. Applied 2026-10-05 via the Supabase MCP |
| 085 | planter_box_st_inventory_2026_10_09 | DATA FIX — ST1–ST22 brought to Micheal's 10/09 walk: same-crop relabels renamed in place (Egyptian Star Flower → pink & red / white & red, Basil Mixture → Lemon Basil, Gem Marigold colors, currant tomato colors…); gone plantings (cucumbers, pumpkins, fennel, extra Bidens/basil, ST12 + ST17 now empty, ST22 kumquat only) set `removed` with end_date 10/09 and annual totals prorated to days grown (realized value unchanged). Old name/value in notes; activity row per box. Applied 2026-10-09 via the Supabase MCP |
| 086 | planter_box_st_corrections_2026_10_09 | DATA FIX (companion to 085) — ST19 Orange Currant Tomatoes re-valued $900 → $1,800 to match the other currant tomatoes; ST4 Bronze Fennel and ST6 (Hummingbird) Mint Hyssop restored (still growing in the back). Applied 2026-10-09 via the Supabase MCP |
| 087 | restart_microgreens_after_die_off_2026_10_09 | DATA FIX — restarts microgreens after the 10/05 greenhouse heat die-off (all 44 trays lost): each fall demand row's `effective_from` moves to the first delivery a sow from 10/10 can reach (delivery − `ideal_harvest_day`; Mustard/Pea/Kale 10/26, Marigold 10/29, Borage/Fava 10/31, Chervil 11/02, Nasturtium 10/22 biweekly), and the 17 unreachable overdue sow tasks are superseded. First sows 10/11–10/13, generated by the nightly tasks cron. Old dates in demand notes. Applied 2026-10-09 via the Supabase MCP |
| 088 | radish_turnip_sow_every_two_weeks | DATA FIX — Radish + Turnip recurring sow 25d → 14d with "direct seed one seed every ½ inch (no broadcasting)" notes (EN/ES); anchors set (Radish 09/28, Turnip 10/05) so they stop sliding to "today" nightly and line up with the job list; the open "Sow the radishes/turnips" job-list tasks are superseded so the recurring tasks are the single source. Applied 2026-10-11 via the Supabase MCP |
| 089 | fig_green_bin_price | DATA FIX — Figs `unit_prices.gb` $33.90 → $120.00 (a green bin holds ~15 lb; $8/lb is the correct price). lbs/lg/sm/ea and past delivery lines untouched. Applied 2026-10-11 via the Supabase MCP |
| 090 | fig_lg_sm_price | DATA FIX (companion to 089) — Figs LG $5.65 → $20.00 (2.5 lb) and SM $2.83 → $8.00 (1 lb) at $8/lb. Past delivery lines untouched. Applied 2026-10-11 via the Supabase MCP |
| 091 | radish_turnip_sow_quadrant_1 | DATA FIX — Radish recurring sow → Quadrant 1 rows 4-5, Turnip → rows 6-7 (were Q2); notes + open tasks rewritten, cadence/method from 088 unchanged. The tiny French carrot task's move to rows 8-9 is NOT in it (apply cancelled; pending). Applied 2026-10-11 via the Supabase MCP |
| 092 | planter_box_squash_removed_mid_august | DATA FIX — U16 + U18 Squash were pulled mid-August but still `active` through 11/22: set `removed`, end_date 2026-08-15, annual value prorated to days grown ($1,080.00 → $752.02 each). Old value in notes; activity row per box. Applied 2026-10-11 via the Supabase MCP |
| 093 | wasabina_moonshadow_square_photos | DATA FIX — Wasabinia + Moonshadow carried tall (about 1:2) uploads that the order form's square `object-cover` thumbnail cropped to the middle (looked zoomed in). Same photos padded to a white 768px square, shipped as repo assets, `image_url` repointed. Old storage URLs in the file. Applied 2026-10-12 via the Supabase MCP |
| 094 | spread_bulk_harvest_lines | DATA FIX — four real but lumped delivery lines (several unrecorded harvests logged on one date) spread evenly, whole units, across the same restaurant's deliveries from 28 days before through the logged date: Carrots Press 1/25/26 (3,000 ea → 14 dates, 428 into Dec 2025), Turnip Leaves Press 11/7/25 (100 lg → 17), Patty Pan Press 8/10/26 (25 ea → 13), Turnip Under-Study 5/23/26 (2,000 ea → 6). Totals unchanged ($227,290.20 all-time); FY2025 +$1,498, FY2026 −$1,498. Touched deliveries carry a '(migration 094…)' notes marker. Applied 2026-10-25 via the Supabase MCP |
| 112 | planting_location | `plantings.location_place` ('farm' / 'greenhouse' / 'press' / 'understudy'), `location_quadrant` (1-20), `location_rows` (text, ≤ 40) — the same three fields 106 gave `farm_tasks`, so a planting sits on the Planting Calendar's row map. The older free-text `location` stays for ground outside the numbered rows ("Garlic field"). Additive; table was empty. Applied 2026-12-07 via the Supabase MCP |
| 113 | load_recent_plantings_2026_12_07 | DATA — the 14 plantings Micheal asked to have loaded ("Load 14", 2026-12-07): the sowings / transplants the task list shows finished 2026-11-21 → 2026-12-03 plus the 10/16 turnip sowing. Rows built through `sanitizePlantingInput` + `deriveDates` (28 days in trays and a 30-day harvest by default; first harvest from the catalog's days to maturity; none for Broccoli / Fioretto). Catalog items looked up by name + category (12 of the 14 matched; the two Fioretto rows have no catalog item). Notes marker '(migration 113)' = re-run guard and rollback key. Applied 2026-12-07 via the Supabase MCP, after that day's chef update was sent |
| 114 | planting_tasks | A planting puts its own steps on the task list: `farm_tasks.planting_id` (FK → plantings, ON DELETE SET NULL) + `planting_step` ('sow' / 'transplant' / 'pull') + partial index; enum `farm_task_source` gains `planting`; `plantings.tasks_on` (default **false** — rows loaded by SQL such as 113 must not sprout tasks that double the hand-made ones; the calendar's form turns it on) and `plantings.task_assignee_ids uuid[]` ('{}' = the farm owner). Additive. Applied 2026-12-07 via the Supabase MCP |
| 115 | farm_note_place_photos | Field walk: a farm note stays with the row it was taken in (`location_place` / `location_quadrant` / `location_rows`, same checks as 106 / 112), may be about one planting (`planting_id` → plantings, ON DELETE SET NULL), carries pictures (`photo_urls text[]`, public URLs under `item-photos/notes/`) and remembers the task made from it (`task_id` → farm_tasks, ON DELETE SET NULL). Additive; RLS unchanged. Applied 2026-12-07 via the Supabase MCP |
| 111 | carrot_split_by_month | DATA FIX (corrects 110) — the 19 January 2026 carrot lines go back to `Oxheart Carrots` ($10,824.00, untouched); the two November lines stay `Parisian Carrots` re-priced to $1.20 each (20 carrots per $24 LG): 11/05 Press $28.80 → $72.00, 11/12 Under-Study $1,074.50 → $368.40. Parisian gets `unit_prices.ea` 1.20; Oxheart is counted by the each (`ea` first unit, default_price $3.50). Applied 2026-11-22 via the Supabase MCP |
| 110 | parisian_carrots | DATA — every 2026 carrot was Parisian: new fruit_veg `Parisian Carrots` (LG $24 / SM $12), the 21 delivery lines of 2026 ($11,927.30) re-pointed to it with quantities and dollars untouched, and fruit_veg `Carrots` renamed `Oxheart Carrots` (keeps 2024–2025 history). Superseded in part by 111. Applied 2026-11-22 via the Supabase MCP |
| 109 | microgreen_tasks_greenhouse | DATA — the 26 open microgreen tasks get `location_place = 'greenhouse'`; new ones get it from the generator. Applied 2026-11-21 via the Supabase MCP |
| 108 | backfill_task_locations | DATA — copies "Where: …" text into the location fields for 11 open tasks (greenhouse tray sows, radish Q1 4-5, turnip Q1 6-7, Salanova transplant Q3 5-6, garlic rows 1-14, frost cloth). Recurring sow tasks now take theirs from the item notes via `parseLocationFromText`. Applied 2026-11-21 via the Supabase MCP |
| 107 | head_farmhand_role | `profiles_role_check` gains `'head_farmhand'`. Portal `/farm-tasks` only. Applied 2026-11-21 via the Supabase MCP |
| 106 | farm_task_location | Where a task happens: `location_place` ('farm' / 'greenhouse' / 'press' / 'understudy'), `location_quadrant` (1-20), `location_rows` (text, ≤ 40). Optional, per step. Applied 2026-11-21 via the Supabase MCP |
| 105 | farm_task_multiple_assignees | `farm_tasks.assignee_ids uuid[]` (default '{}', backfilled from `assigned_to`) — the source of truth for who a task belongs to; `assigned_to` is kept = first assignee. Applied 2026-11-21 via the Supabase MCP |
| 104 | farm_task_stages | Multi-step tasks: `stage_group_id` (shared by the steps of one chain), `stage_index` (1-based), `stage_offset_days` ("N days after the previous step is finished"; NULL = fixed date) + partial index. Applied 2026-11-21 via the Supabase MCP |
| 103 | profile_must_change_password | `profiles.must_change_password` (default false). When true the account is redirected to `/set-password` (bilingual) from `/` and `/harvest` until `POST /api/account/password` sets a new one (≥ 8 chars) and clears the flag. Set by SQL for now (Luis, starter password) — there is no admin UI toggle yet. Applied 2026-11-21 via the Supabase MCP |
| 102 | microgreens_category_cleanup | DATA — `micros_leaves` (now labelled "Microgreens") keeps only tray-grown crops: 15 field leaves / tendrils (Fennel, Squash Tendril, Ornamental Kale…) moved to `herbs_leaves` and Brussel Sprouts to `fruit_veg` (the micros `Onions` row stays, renamed `Onion Micro` — it is the tray-onion placeholder; field onions are fruit_veg `Onion` (thumb-sized) and `Spring Onion`), the micros `Lovage` + `Carrots` duplicates archived, an archived herbs `Fennel` renamed out of the way. Ids unchanged. Full lists + rollback in file. Applied 2026-11-21 via the Supabase MCP |
| 101 | farm_task_assignee | `farm_tasks.assigned_to` → profiles (ON DELETE SET NULL). NULL is resolved in code: automated tasks fall to the farm owner (admin), a manual task with nobody picked is for anyone. Applied 2026-11-21 via the Supabase MCP |
| 100 | liaison_role | `profiles_role_check` gains `'liaison'` (Farm Liaison). Nothing else: ordering rides the existing membership-based chef RLS (the users API links a liaison to Press), and the /liaison pages read through the service-role client behind a server role gate. Applied 2026-11-20 via the Supabase MCP |
| 098 | farm_task_photos_and_spanish | `farm_tasks.photo_urls text[]` (pictures Micheal attaches; public URLs under `item-photos/tasks/`), `title_es` / `description_es` (Spanish for the crew, auto-translated, editable; NULL = English fallback), `completed_by` → profiles (who finished it). No new RLS — farm hands go through role-gated routes + the server page. Applied 2026-11-20 via the Supabase MCP |
| 099 | backfill_open_task_spanish | DATA — full Spanish title + Where/How detail for the 18 tasks open on 2026-11-20 (they only had a one-line inline `ES:` note). Rollback in file. Applied 2026-11-20 via the Supabase MCP |
| 097 | small_leaf_default_prices | DATA FIX — Moonshadow, Red Frills Mustard, Golden Frills Mustard, Wasabina get `default_price` $20 (= their LG price; they had NULL, so the catalog list showed no price). Both Kale Mix rows are kept on purpose: micros_leaves = tray-grown microgreen (not orderable since 2026-11-21), herbs_leaves = field kale (the orderable one). Applied 2026-11-09 via the Supabase MCP |
| 096 | small_leaf_sizes_cleanup | DATA FIX — companion to the leaf-size inch guide (`src/lib/leaf-sizes.ts`): size lists for Moonshadow, Red Frills Mustard, Golden Frills Mustard, Wasabina and the micros Kale Mix normalized to "Baby, Small, Medium, Large" (were out of order); "Small. Medium" period typos fixed on the herbs Kale Mix and Tomatillo (the picker showed them as one size); Wasabinia renamed Wasabina with a chef note that actually describes the mustard (the old one described an ornamental perennial). Rollback in file. Applied 2026-11-09 via the Supabase MCP |
| 095 | shiso_weekly_microgreen_sow | DATA — Shiso (generic library row) activated and added to the weekly sow list: 1 tray (1 LG) every Thursday delivery, farm-wide, from 2026-11-26 (first sow Fri 10/30). ideal_harvest_day 26 → 27 (inside its 21–31 window) so the sow lands on Friday. Code: `PLAN_HORIZON_DAYS` 21 → 35 — the sow plan dropped any delivery past the horizon, so crops growing > 21 days never got sow tasks. Applied 2026-10-26 via the Supabase MCP |

## Auth Model

- **Admin**: Supabase email+password. Bypasses RLS via `is_admin()` helper.
- **Chefs**: Supabase magic link (or username/password for shared accounts). RLS scopes them to their restaurant via `user_restaurant_ids()`.
- **Receiver**: `receiver` role for destination-side unpack/check-in.
- **Farm Hand** (DB role still `harvester` — don't rename it): field crew (Luis + other farm hands) — sees ONLY `/harvest`, bilingual EN/ES toggle, two tabs — **Tasks first and the default** (Micheal 2026-11-21: farm hands mainly work the task list; Harvest is for the days they cover the pick, `?tab=harvest`): Tasks and Harvest (combined pick list + add-extra) (every open farm task with photos; they can mark a task finished / undo). No restaurant assignment needed. Shown as "Farm Hand" in /admin/settings/users.
- **Farm Liaison**: `liaison` role (2026-11-20) — restaurant-side liaison. Portal `/liaison` (home with three doors + microgreens), `/liaison/production` (delivered product in quantity and $ — this month / last month / YTD, by restaurant, 6-month bars, top items, latest drop-offs; pure core `src/lib/liaison/production.ts`, tested; loaders + `requireLiaisonPage()` in `src/lib/liaison/server.ts`), `/liaison/tasks` (read-only task board). Ordering = the normal chef `/order` flow under Press: the users API auto-links a liaison to Press in `restaurant_users`, and the order/history/calendar/events layouts swap `ChefNav` for `LiaisonNav` when `gateChefPortal()` returns `liaison`. Microgreens are SELF-HARVEST (Micheal 2026-11-21): nobody orders them — they are on the availability list only to track value — so the liaison's Microgreens card shows just "ready to pick" / "growing" trays and never mentions the order form. A liaison SEES dollar figures for ALL restaurants (confirmed by Micheal 2026-11-20), unlike farm hands / receivers.
- **Receiver** also gets `/receiver/tasks` — the same read-only board (`TaskBoardView` + `loadTaskBoard` in `src/lib/tasks/board.ts`) with `bilingual` (English plus the Spanish the farm hands read — he is the crew's translator) and `farmHandsOnly`: only tasks assigned to a farm hand or left for anyone; Micheal's own tasks and all microgreen work are hidden (Micheal 2026-11-21).
- **Head Farm Hand**: `head_farmhand` role (2026-11-21, Peter Jacobsen) — ONE page, `/farm-tasks`: the task board, same options as the receiver board (`farmHandsOnly`, `currentStageOnly`, `bilingual`) plus the "Who has what" summary and Finished / Undo buttons (`canComplete` → `TaskActionButton`): since 2026-11-21 the Head Farm Hand may complete / reopen tasks (`requireTaskWorker`, same limits as farm hands — never microgreens) and is assignable (`listTaskPeople`); the page has an Everyone's (default) / My tasks toggle (`?show=mine`, mine = on it or anyone's). `/` and the chef-portal gate send the role there. **He can add a task for HIMSELF only** (2026-11-22): the "Add a task for myself" card at the top of `/farm-tasks` (`AddMyTask` — one text box, Today / Tomorrow / Pick another day (native date input, today to a year out), one button; built for an 80-year-old, keep it that plain) → `POST /api/tasks/mine`, which always assigns the signed-in person (`buildOwnTask` in `src/lib/tasks/own.ts`, tested; any assignee in the body is ignored). The translate route accepts him only for such a task (`isOwnTask`). Everything else about creating / editing tasks stays admin-only.
- `profiles` extends `auth.users` with `role` and `is_active`.
- `restaurant_users` join table maps users to restaurants.
- Service-role key (`createAdminClient`) is **server-only**. Never expose to browser.
- **Open signup**: `/signup` + `/api/auth/signup` let anyone self-register against any restaurant (auto-confirmed). This is intentional per Micheal — do **not** lock it down without an explicit ask. Each API route self-gates on `profiles.role` — most via the shared `requireAdmin()` / `requireRole()` / `requireUser()` helpers in `src/lib/api-auth.ts` (`src/lib/tasks/auth.ts` wraps the same gate); a minority still inline the `getUser()` → fetch role → compare block.
- **Deactivated accounts are refused everywhere** (2026-10-27): `requireUser` and `requireRole` 403 when `profiles.is_active = false` by default. Before, Deactivate only changed the badge.
- **Cron routes** use `requireCronSecret(request)` from `api-auth.ts`: constant-time compare, fails closed in production when `CRON_SECRET` is unset, lets local dev through. Don't hand-roll the Bearer check again.
- **Chefs can't re-open a closed date** — `/api/order/open-date` only creates new custom rows for non-admins (Business Rule 3).
- **Order lines are validated server-side** (`src/lib/order-line-validation.ts`, tested): `unit_type` / `size_label` / `color_key` / `variety_key` must be options the availability row really offers (per-cycle override ∩ item master) before the price tier is frozen. Both `/api/orders` and `/api/events/order` call it.

## Key Business Rules

1. Delivery schedule: **Thursday, Saturday, Monday**.
2. One chef order per restaurant per delivery date — partial unique index on `(restaurant_id, delivery_date) WHERE event_date IS NULL` (migration 070). A second plain submission for the same date **merges** into the existing order (matching lines sum; the form shows a "You already have N items on this date" banner and the button reads "Add to order"); an explicit edit (`editing_order_id`) replaces. Events orders (`event_date` set) may repeat per date.
3. Ordering locked when admin closes a date → `delivery_dates.ordering_open = false`.
4. **Financial source of truth = `deliveries` + `delivery_items`**, NOT `order_items`. `materializeDeliveryItems()` (pure core `planDeliveryRows()` in `src/lib/materialize-deliveries.ts`, 27 tests) now returns `{created, failed, error?, warning?}`; the fulfil / send-to-receiver routes materialize FIRST and refuse to flip the status when it fails. `POST /api/deliveries` inserts new lines before deleting the replaced ones. Any `delivery_items` read that can exceed ~1,000 rows (all-time, a year, this_year) MUST go through `fetchAllRows` — Crop Revenue, Item Performance and the Orders explorer were silently truncated until 2026-10-27.
5. Q1 2026 benchmark: $21,633 production / $1,536 expenses / $12K farmer pay.
6. Items support multi-unit (comma-separated `unit_type`) with optional per-unit pricing in `unit_prices` JSONB and `default_price` fallback.
7. Order-form quantity keys (don't break — review/submit code expects this):
   - `availId__unit:UNIT__SIZE` — multi-unit + size
   - `availId__unit:UNIT` — multi-unit only
   - `availId__SIZE` — size only
   - `availId` — plain

## Brand & Design System

The brand is built out — **do not redesign without an explicit ask**.

- **Logo**: mandala (color/mono/gold/black), circular seal, horizontal/stacked/wordmark, app icon. Live under `public/assets/pressfarm/logo/`.
- **Flowers**: ~38 hand-illustrated botanicals at `public/assets/pressfarm/flowers/`. Auto-resolve via `src/lib/flower-images.ts`. Don't rename/delete files without checking `flowerImageForName()` callers and `FLOWER_NAME_MAP`. Legacy alias `"fairyvetch"` exists for the old Hairy Vetch misspelling.
- **Images in the app go through `next/image`** (local `/assets/*` and the project's Supabase storage host, which is listed in `next.config.js` `images.remotePatterns`; use `isOptimizableImage()` from `src/lib/flower-images.ts` before rendering an arbitrary URL). CSS-background decorations use the 128/256px variants under `flowers/small/` + `logo/png/small/`, generated idempotently by `npm run optimize:images`. `pf-master-gold` is a real Tailwind token since 2026-10-27 (it never was before — ~134 usages rendered nothing); use `text-pf-gold-700` for small gold TEXT (AA on cream), brass `pf-master-gold` for rules/dots.
- **Image weights**: brand PNGs are downsized to 768px (flowers) / 1024px (logos) — originals were 2048–3000px (141MB → 47MB). Keep new assets web-sized; run `npm run optimize:images` (idempotent, in-place, preserves PNG + filename + alpha) after adding art. Logos stay PNG because some email clients can't render WebP. The logo **SVGs** embed the mandala as a base64 raster — `node scripts/optimize-svg-logos.mjs` (idempotent) caps those embedded rasters at 1024px (was 30MB across 8 files, now ~5MB); run it if new logo SVGs are added. **Emails** use `pressfarm-mandala-240.png` (240px truecolor RGBA — NOT a palette/indexed PNG, Outlook drops those) via `MANDALA_URL` in `src/emails/_shared.ts` — never point email `<Img>` tags at the 1024px/1.5MB masters; Outlook-type clients skip images that large.
- **Typography**: Bank Gothic LT (wordmark + tagline, local woff2), Baskervville (`font-display`), Roboto (body / `font-sans` / `pf-sans`), Cormorant Garamond (`pf-serif`, 400 + 600 only, not preloaded). Inter and JetBrains Mono were dropped 2026-10-27 (unused); `pf-mono` is the system mono stack.
- **Tokens**: prefer `pf-*` (`--pf-master-blue`, `--pf-master-orange`, `--pf-master-violet`) for new work. `farm-green / farm-cream / farm-dark / farm-muted` are core legacy and still used everywhere — don't remove.
- **Status palette**: blue-700/100 = info/update, amber-700/800 = soft warn, red-700/800 = error, farm-green = success. Match `badge-blue/gold/red/green` tone families. **No ad-hoc colors.**
- **Mobile-first**: 375px primary breakpoint. Touch targets ≥ 44×44px. Admin uses bottom-nav, chefs use two screens. PWA at `/manifest.json`.

## Established UI Patterns

- **EditorialHero** (`src/components/shared/EditorialHero.tsx`) — magazine-cover hero block on most admin pages. Pass `eyebrow / title / subtitle / flower / backHref`. Use this for any new resource page.
- **FloralCorners** — global subtle decorative flower corners.
- **Per-resource Import/Export pages** at `/admin/{resource}/data` (items, expenses, deliveries). Pattern: server-component + EditorialHero + stat strip + tab switcher (Export | Import) + drop zone + preview/result cards. CSV is the round-trip format; `id` or `name` is the upsert key. `items-csv` auto-detects KEY-tab XLSX, `deliveries-csv` auto-detects DELIVERY TRACKER XLSX. Legacy `/admin/settings/import` is **deleted** — never recreate.
- **Order form** (`src/components/order/`) — multi-unit + multi-size + multi-color + multi-variety, key conventions above. Colors and varieties are multi-select per line (stored as `order_items.color_key` / `variety_key`), NOT part of the quantity key.

## Environment Variables

```bash
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=        # server only, bypasses RLS
RESEND_API_KEY=                   # server only
NEXT_PUBLIC_APP_URL=              # https://pressfarm.io or localhost:3000
RESEND_FROM_*                     # optional per-purpose sender overrides (orders/availability/digest/timesheet/noreply)
NEXT_PUBLIC_SENTRY_DSN            # optional — Sentry error capture stays OFF until set
SENTRY_ORG / SENTRY_PROJECT / SENTRY_AUTH_TOKEN  # optional — only for build-time source-map upload
UPSTASH_REDIS_REST_URL           # optional — rate limiting for /api/contact + /api/auth/signup
UPSTASH_REDIS_REST_TOKEN         # optional — both must be set; fail-open + inert until then (src/lib/ratelimit.ts). The Vercel↔Upstash Marketplace integration instead injects KV_REST_API_URL / KV_REST_API_TOKEN, which ratelimit.ts also reads.
```

## Conventions

**Commits**
- Conventional prefixes: `feat:`, `fix:`, `refactor:`, `docs:`, `chore:`.
- Multi-line bodies via heredoc.
- Trailer: `Co-Authored-By: <the Claude model you are running as> <noreply@anthropic.com>`.
- Push to `origin/main` triggers Vercel deploy. No PRs — push when work is solid.

**Migrations**
- Numbered sequentially in `supabase/migrations/NNN_description.sql`. Next is **116**. (044/047/062 each collide across two files and 069 across three — don't add to those numbers. Check `ls supabase/migrations/ | tail` before numbering — CLAUDE.md's "next" note can lag sessions that shipped in parallel.)
- The user does NOT have `supabase` CLI linked. Apply migrations via the Supabase MCP (`apply_migration`, project `rxdfjaseilmjvcwamqyk`) when it's available in the session; otherwise present the SQL to Micheal — he runs it in the web SQL editor at `https://supabase.com/dashboard/project/rxdfjaseilmjvcwamqyk/sql/new`.
- Schema-dependent SELECTs will fail page loads with "column does not exist" until the migration runs. Either ship migration + code together OR ship code first without referencing the new column and re-enable after Micheal confirms the migration ran. **We've been bitten by this twice — be careful.**
- **Expected advisor noise:** Supabase's `unindexed_foreign_keys` linter will flag ~15 FK columns on `event_requests`, `farm_expenses`, `farm_notes`, `labor_entries`, `plantings`, `price_history`, `receiver_notify_log`, `restaurant_users`, `restaurants`, `suggestions`, `crop_plan_entries`. These indexes were intentionally dropped in migration 044 — the tables are single-tenant or tiny (≤549 rows) so the planner prefers seq scans. **Don't re-add them without checking row counts first.** Rollback statements are commented at the bottom of `044_drop_unused_indexes.sql` if a regression appears.

**Build**
- Always `npm run build` before committing — auto-deploy means a broken push goes straight to prod.
- The build **enforces** TypeScript and ESLint (`next.config.js` no longer ignores either). A type or lint *error* fails the build by design; warnings (e.g. `<img>` usage) don't. `tsc --noEmit`, `next lint`, and `vitest run` should all be clean before pushing.
- TypeScript strict; `(supabase as any)` casts are acceptable only where `database.ts` doesn't cover a table (currently `planter_box_*` and `pack_inventory`). Note: `next build` validates route files — `app/api/**/route.ts` may only export HTTP handlers + recognized route config, never helper functions.
- **Never write-then-refetch with the same query inside one server-component render.** React memoizes identical `fetch` GETs (same URL + headers) for the whole render, and supabase-js selects are GETs — the "refetch" replays the pre-write result without touching the network. This is what shipped prior-date availability ids to chefs on every first load of a rolled-over date (2026-09-03; `materializeRollover` now returns the target-date rows instead). Use the write's returned rows, or a query the render hasn't issued yet.

## Source Data (legacy import targets)

**Daily Delivery Tracking Sheet (DO NOT MODIFY).xlsx** — `C:\Users\mikej\Downloads\OneDrive_1_3-19-2026 (1)\All Recipes + Kitchen Documents\1.9 - Farm & Preservation\`

- **KEY** tab — 289 items (Item Name, Unit, Price Per Unit) → `items-csv` importer auto-detects.
- **DELIVERY TRACKER** tab — historical deliveries → `deliveries-csv` importer auto-detects.
- **Farm Expenses** tab — expense history → `expenses-csv` importer (CSV preferred).

## What's Currently Shipping

- Auth: admin email+pw + chef magic link.
- Chef order portal (list / review / confirmed) with multi-unit + size + color + variety.
- **Planter beds on the order sheet** — `/order` and `/events/order` show a collapsed "In the Planter Beds" card (under the greenhouse strip) listing what is growing in each restaurant planter box, bed by bed, so chefs pick it themselves instead of ordering. Reads active `planter_box_plantings` through the service-role client (names + box numbers only — never notes or values), hides plantings outside their `seasonal_months`, groups ST → G → U (Under-Study chefs see U first). Pure grouping in `src/lib/planter-beds/group.ts`, loader in `src/lib/planter-beds/server.ts`, card in `src/components/shared/PlanterBedsBanner.tsx`. To change what chefs see, edit the plantings in Growing → planter boxes.
- Chef order history.
- **Category label** (2026-11-21): `micros_leaves` is shown as **"Microgreens"** (was "Micros & Leaves"; the key is unchanged). Microgreens are self-harvest and are not meant to be orderable. Microgreen item names end in " Micro" (or say Sprout / Shoots) so they can't be confused with field items — name new ones the same way. There are two kale mixes on purpose: `micros_leaves` **Kale Mix Micro** = the tray-grown microgreen (kept for value tracking, NOT orderable) and `herbs_leaves` = the field greens (the orderable one — availability was moved onto it for Press 11/21–11/28 and Under-Study's 11/19 anchor on 2026-11-21).
- **Leaf-size inch guide** (`src/lib/leaf-sizes.ts`, tested) — for `herbs_leaves` / `micros_leaves` items the generic size words carry Micheal's leaf-length scale wherever a size label is read: Baby 1–2", Small 2–4", Medium 4–6", Large 6–10" (order form size rows + collapsed pills, review, history, admin order lines, harvest grid). Display-only: `items.size` / `order_items.size_label` / `available_sizes` / `size_prices` keys stay the bare word, and non-leaf categories (a "Baby" carrot) get no hint. Change the scale in `LEAF_SIZE_INCHES`.
- **Harvest pick list splits by size** (2026-11-09) — `aggregateHarvest` rows key on item × unit × **size** × color × variety, so a Baby and a Large order of the same leaf are separate picks (they used to merge into one count with no size shown). `/harvest` selects `size_label`.
- Admin dashboard with weather widget.
- Item catalog list + detail with multi-unit and per-unit pricing.
- Availability editor with per-unit / size / color overrides.
- Orders dashboard, per-date detail, harvest list, shortage workflow.
- Delivery log, per-date detail, EOM finalize.
- Per-resource Import/Export for items, expenses, deliveries (CSV round-trip + auto-detect XLSX).
- Reports: income, expenses, items, YoY, executive, crop revenue ranking, labor cost per delivery.
- Labor tracking + weekly timesheet email (React Email).
- Forecast page.
- **Planting Calendar** (built 2026-12-05, **live 2026-12-07** — it went live empty and the first 14 plantings were loaded that afternoon by migration 113; `/admin/crop-plan`, Growing tab "Planting Calendar" — replaces the old crop-plan Gantt) — plan and track every sowing. Field rows are 30 inches wide; the rows on the left (Quadrants 1 and 3) are about 25 ft long and the rows on the right (2 and 4) about 28 ft (Micheal 2026-12-07). The row COUNTS (12 / 12 / 13 / 18) are still the unconfirmed ones the calendar went live with. Agreed next builds and their order are in the Press Farm project doc "Build proposal — Planting Calendar and the 14 builds (2026-12-07)"; when planting-linked tasks are built they are assigned to Micheal for now (his call, 2026-12-07). One `plantings` row = one sowing of one crop in one place; its five dates (sow, transplant, first harvest, last harvest, pull out) are read as stages: trays (blue) → growing (green) → harvest (gold) → still in the row (grey). Five views over the same rows — Month, Rows, Crops, List and Walk (one search-and-filter bar narrows the first four; the tiles, Coming up and the shared-row notice always describe the whole farm): **Month** (milestones per day, plus the open sow / transplant / pull-out tasks from `farm_tasks` for reference — picked by `isPlantingTask`, by type OR by title, because tasks made on the task form are mostly typed `custom`), **Rows** (the field as a timeline, one lane per numbered row of each quadrant — rows per quadrant and row length come from farm_settings `field_layout` (JSON, `parseFieldLayout`; `DEFAULT_FIELD_LAYOUT` in `src/lib/planting-calendar/layout.ts` until it is saved; edited by `FieldLayoutSettings` under the Rows timeline); empty runs fold into one line unless "Every row" is on; tapping a row's name starts a planting there) **Crops** (each crop's sowings on one lane, with breaks in harvest between sowings flagged — the days the kitchen would need the substitute) and **List** (`PlantingList`: every planting as a row — sort, tick several and move them N days (`shiftPlanting`, one PATCH each, after a confirm), CSV (`plantingsCsv`), print; the print CSS is scoped by `.planting-list-print`, so the other views print as before). Above the views: "Coming up" (each planting's next step that is late or due in 14 days; **Done** records the real date and `applyMilestone` moves every later date by the same slip) and a "shared rows" notice (two DIFFERENT crops in one numbered row on the same days — sowings of the same crop sharing a row are successions and are not flagged). The add / edit sheet works its dates forward from the sow date (`replan`; days to first harvest count from the transplant date for tray starts, Johnny's convention), pre-fills timing from the catalog item (`days_to_maturity`, `sow_method`, `indoor_start_weeks`), and can create a run of sowings in one save (`repeat: { everyDays, count }` → `expandSuccession`). **Build-out 2026-12-07** (after a second look at Tend's calendar — builds 15–18 and the frost band of build 9 in the project doc): the sheet has **Plan from** — sow date / transplant / first harvest. `PlanDraft.anchor` makes `replan` work the earlier dates BACK from the held date (`planFromAnchor`), and the sheet warns when the sow date that results is already past; the choice is remembered for plantings started from the Add button. The timelines print, under every bar, the date each stage starts and the last day (`barDateLabels`; a bar whose end is only a drawing default prints none — `hasKnownEnd`), ISO week numbers under the months (`weekTicks`), and a pale **frost band** (`frostSpans`; farm_settings `frost_first` / `frost_last` written MM-DD, edited by `FrostSettings` under the timeline; defaults 11-26 / 03-03 are the values in Micheal's Tend settings, not confirmed as current). `PlantingFilters`: search (crop, variety, place, notes) plus stage (including Late) / place / type / year — choosing a year turns the timelines to Jan–Dec of it. All of this is pure code in `src/lib/planting-calendar/view.ts` (`tests/lib/planting-calendar-view.test.ts`). **Feet per row (build 2, 2026-12-07)** — `src/lib/planting-calendar/layout.ts` (`tests/lib/planting-calendar-layout.test.ts`): a planting takes `bed_feet` feet of EACH of its rows (the sheet's "Feet of each row"; an amount in `row_ft` is read the same way; empty = the whole row). A row's name shows "5 of 25 ft" for today (`rowUseOn`). The amber notice and outline now mean MORE FEET BOOKED THAN THE ROW HAS (`findRowOverflows`, which replaced the two-crops-same-days rule; with no feet entered a planting is the whole row, same-crop sowings with no feet count once, and a quadrant with no length on record keeps the old rule). The sheet's "Find a row with room" lists rows free for the planting's days (`rowsWithRoom`). The green band under each quadrant's ruler is how full its rows are week by week (`quadrantFill` — build 22). The sheet's backdrop carries `!mt-0`: the calendar's `space-y-6` used to push it 24px down and left a tappable strip of the page above an open sheet. **A planting makes its own tasks (build 1, 2026-12-07, migration 114)** — with "Task list" ticked on the sheet (`plantings.tasks_on`; on by default for a planting made on the form and remembered, OFF for rows loaded by SQL) every save runs `syncPlantingTasks` (`src/lib/planting-calendar/server.ts`; the decisions are `planPlantingTasks` in `tasks.ts`, pure): one `farm_tasks` row per step — sow, transplant, pull out (first harvest is not a task) — with source `planting`, `planting_id` + `planting_step`, generator key `planting:<id>:<step>`, English + Spanish title, the amount as detail (never the planting's notes), the planting's place (a tray sowing is in the Greenhouse). The planting is the record: a moved date moves the task, a step marked done on the calendar finishes its task, a step that loses its date or a planting with tasks turned off RETIRES its tasks (status `superseded`), and deleting a planting retires them first. A task **cancelled on the task list stays cancelled** (that is a decision; the generator key stays taken, so it is never re-added). Text and people changed by hand on the task are kept: what the calendar last wrote is remembered in `source_ref.gen` and only still-untouched fields are rewritten. Tasks go to the farm owner (Micheal, 2026-12-07: "planting tasks me for now") — `planting` is an automated source, so `effectiveAssigneeIds` resolves an empty list to the owner; "Tasks go to" on the sheet (`plantings.task_assignee_ids`) hands them to someone else. The other direction: `POST /api/tasks/[id]/complete` calls `afterTaskCompleted` — finishing a planting's task records today (Pacific) on the planting through `applyMilestone`, so later dates and tasks move by the slip, and the planting's dates before that are kept in the task's `source_ref.before`; `/reopen` calls `afterTaskReopened`, which restores them, but only while that step is still the latest thing recorded (otherwise the task is finished again, and the response carries the task as it ended up). **Recurring sows**: finishing a `recurring-item` sow task ("Sow Radish (recurring every 14d)") puts that sowing on the calendar as a planting — direct-seeded today, where the task said, feet read from "How much: 5 feet of row", harvest from the catalog's days to maturity lasting one interval, `tasks_on` false (a crop the catalog starts in trays instead gets a transplant date, no row yet, and `tasks_on` true so its transplant and pull-out reach the task list) — or ties the task to a planting of the same item sown within three days. It becomes a planting when it is DONE, not when it is scheduled (the build proposal said "created"): the nightly job drops a missed sowing the next night, and turnip sowings are scheduled but not being sown, so scheduled-but-unsown plantings would have shown chefs harvests that are not coming. Undoing the finish removes a planting made this way. The Month view's reference tasks leave out tasks with `planting_id` (the step is already there as the planting's own milestone). The task edit form says when a task belongs to a planting. Tests: `tests/lib/planting-tasks.test.ts`, `tests/api/planting-tasks.test.ts`. **Field walk (build 7, 2026-12-07, migration 115)** — a fifth view, **Walk** (`PlantingWalk.tsx`; pure code in `src/lib/planting-calendar/walk.ts`, `tests/lib/planting-calendar-walk.test.ts`): the farm in walking order, every numbered row of every quadrant (empty ones too), then named ground that has something in it. It is always the whole farm as it stands today — the search and filters are hidden on it. A row lists what is in the ground today, or has a step late or due within 14 days (`isOnTheWalk`), with its stage (`stageOn`) and feet in use. One tap records the next step as done today — **Sowed / Transplanted / First harvest / Pulled** (`applyMilestone`; offered only when the step is late or within 30 days) — and **Push a week** / **Extend a week** move what has not happened yet (`pushDates`, `extendHarvest`: counted from today when the step or the last harvest day is already past). Every tap is one PATCH through the calendar's `savePatch`, so the planting's tasks follow (build 1), and each leaves an **Undo** under the row that puts the old dates and status back. **Add what's here** on a row takes a crop (catalog suggestions), roughly when it was sown (chips or a date) and feet, and POSTs `plantingFoundOnWalk`: sown where it stands, `tasks_on` false, harvest window from the catalog's days to maturity (30 days; when that window would already be over, it runs two weeks from today; no days to maturity = no harvest dates) — this is how ground that is already planted gets onto the calendar, since Tend's data is old. **Notes**: "Note" on a row saves a `farm_notes` row with the row's place (or the planting, for ground outside the rows) and up to 4 pictures (`TaskPhotoField` with `uploadNotePhoto` → `/api/upload/sign` folder `notes`; URLs checked by `sanitizeNotePhotoUrls`); the page loads the last six months of placed notes and `notesForStop` hangs them on their row. **Make it a task** → `POST /api/notes/[id]/task` (`taskFromNote` in `src/lib/notes.ts`): first sentence as the title, same place, same pictures, a hand-made task for anyone, made once (`farm_notes.task_id`; a second call answers 409 with the task). `/admin/notes` shows a note's row and pictures and uses the same route. Tests: `tests/api/notes.test.ts`. Pure core + tests: `src/lib/planting-calendar/` (`tests/lib/planting-calendar.test.ts`, `tests/api/plantings.test.ts`). Saves update local state from the API response — no `router.refresh()`. **`POST /api/plantings` now looks up `farm_id` itself**: the column whitelist used to drop the client's `farm_id` with nothing replacing it, so every insert failed the NOT NULL check and the old form's Save silently did nothing (why the table was empty on 2026-12-05). The page is admin-only, but a planting's **harvest window is not private**: `src/lib/forecasting` reads `plantings` for the admin calendar's Harvest layer, the Growing hub, the chef `/calendar`, the forecast email, the weekly update's "incoming" section and the partner report.
- Calendar (monthly grid with order/delivery/notify badges).
- Notes, suggestions, photos manager.
- Offer sheet (printable/shareable PDF-style view per delivery date).
- Public About page with partner restaurants + logos.
- Resend email pipelines (React Email templates + 2 raw HTML).
- **Chef Weekly Update** (`/api/reports/weekly-update`, `src/emails/weekly-update.tsx`) — Monday-afternoon, **3:30 PM Pacific year-round**: Vercel crons are UTC-fixed, so the route fires hourly at :30 from Mon 22:30 UTC to Tue 06:30 UTC and only the fire that lands on the Pacific-clock slot sends (`weeklyUpdateCronDecision`; before 2026-11-09 the cron was pinned to 22:30 UTC and went out at 2:30 PM once PST began) "what's going on at the farm" email sent ONLY to a hand-picked recipient list (chef checkboxes + free-form addresses — chefs are NOT auto-included), as ONE email with every recipient on the To line so the chefs share a single thread (since 2026-11-16; it was one separate email per recipient before, groups of 50 if the list ever outgrows Resend's cap): general note, farm tasks (done / on the list — built by `buildWeeklyTaskLines` from `farm_tasks`: finished in the last 7 days, and everything still open that is due in the update week. Overdue / unfinished tasks from earlier weeks are deliberately NOT in the email — internal only, per Micheal 2026-11-20. A SAVED draft is passed through `reconcileTaskLines` on page load and at send time, so a task finished after the draft was saved moves from "on the list" to "done" while every other edit is kept), incoming timeline (Available Now + Gaps/Limited sections removed 2026-10-09; Restaurant Planter Beds removed 2026-10-11 — it moves to the order sheet, placement TBD; saved drafts that still carry `planterBeds` have it dropped by the sanitizer). Managed on its own page `/admin/weekly-update`, where EVERY section of the email is editable pre-send: the page loads a live-built draft (or this week's saved edits), rows can be added/removed/changed, "Save Draft" persists to `weekly_update_draft` (JSON envelope `{weekOf, data}`, builder/sanitizer in `src/lib/weekly-update.ts`), and both Send Now and the Monday cron send the same-week draft verbatim (live build only as fallback). A manual send stamps `weekly_update_last_sent_week` so the cron skips that week. **Test send:** the Send card has a "Send a test to one address" field (POST body `testTo`) — goes only to that address with a `[TEST]` subject and writes no log row or sent-week stamp, so the real send is unaffected. **Send later / Skip:** the card at the top of `/admin/weekly-update` can push this week's automatic send to a later hourly slot (`weekly_update_send_after`, an ISO slot time) or skip the week (`weekly_update_postponed_week`). Slots are Pacific clock times (3:30 PM default, then hourly to 10:30 PM); the same hourly cron fires serve them and do nothing on fires that aren't the chosen slot; the watchdog gets a second run (Tue 06:45 UTC) and waits for a delayed send. Slot math + decisions are pure in `src/lib/weekly-update-schedule.ts` (keep in sync with vercel.json). Both settings only apply to the week they name; Send Now always works. Other settings keys: `weekly_update_general_note` / `weekly_update_recipients`. **Every attempt — cron or manual, success, failure or skip — writes a `weekly_update_log` row**, and a watchdog (`/api/cron/weekly-update-watchdog`, `30 0 * * 2` = 4:30 PM PST / 5:30 PM PDT, after the send) emails `ADMIN_EMAIL` if that week's Monday has no `sent`/`partial` row, stamping `weekly_update_alert_sent_week` so it alerts at most once per week. This exists because the 2026-08-17 update silently failed: the last-sent stamp is only written on success, so "send failed" and "cron never fired" were indistinguishable and nothing surfaced either. The admin dashboard shows an amber reminder banner until the note has been saved since last Monday (or while the recipient list is empty). The internal financial weekly digest similarly supports a recipient list via `weekly_digest_recipients`.
- **Partner / Chef Phil report** (`/api/reports/partner-report`, `src/emails/partner-report.tsx`) — monthly (1st), quarterly (quarter end) and **year-end** (`type=annual`, cron Jan 2 17:00 UTC → the previous calendar year) to `farm_settings.email_partner_report`. The annual report adds year-over-year (same span last year), month-by-month bars, by-category totals and self-harvest (planter boxes + microgreens from `getProductionValue`, year-scoped). Pure helpers in `src/lib/partner-report.ts`. Admin sends live on Settings → Email Settings; `preview: true` sends ONLY to `email_admin` with a `[PREVIEW]` subject, and the current year can only be previewed (year-to-date). Reads are paginated via `fetchAllRows` (a year of `delivery_items` exceeds the 1,000-row cap).
- Public **read-only** (GET-only) `/api/v1/*` endpoints — gated by a single shared `PRESSFARM_API_KEY`. Write verbs were removed; mutations go through authenticated `/api/*` routes.
- Editorial brand system + UI Kit reference page.
- `/admin/microgreens` — production module: variety library, demand targets, sow plan dashboard, tray ops (soaking→blackout→light→harvesting→terminated), harvest event log, calendar.
- `/admin/seeds` — seed inventory, sowings, germination tests (`seeds_with_on_hand` view).
- `/admin/tasks` — unified automated operations list; a nightly cron (`/api/cron/tasks-regenerate`) generates recurring sow/advance/harvest tasks; complete/snooze/reopen/cancel.
- `/admin/inbox` — chef email replies arrive via the Resend inbound webhook (`/api/inbound/reply`, HMAC-verified), get parsed by the Anthropic SDK (`src/lib/extraction/`) into task drafts you confirm or dismiss.
- `/admin/event-requests` + chef `/events` — advance event-order flow.
- `/admin/foraging-calendar` — seasonal foraging reference.
- Individual-account order accountability (`order_audit`, migration 058).
- `/receiver` — destination-side unpack / check-in.
- **Farm Hand task list** (2026-11-20) — `/harvest` Tasks tab (`src/app/harvest/FarmTasks.tsx`): due-now (incl. overdue) / next 14 days / finished in the last 7, loaded server-side with the service-role client and trimmed to a `FarmHandTask` shape (no source refs or notes). Farm hands may ONLY complete an open task and reopen a completed one (`requireTaskWorker()` in `src/lib/tasks/auth.ts`; create/edit/snooze/cancel stay admin). Spanish text: `localizeTaskTitle/Description` in `src/lib/tasks/localize.ts` (tested) — `title_es`/`description_es` → template translation of cron-generated titles → inline `ES:` tail → English. New/edited tasks are translated by `POST /api/tasks/[id]/translate` (Anthropic, best-effort, fired un-awaited by the forms so saving is instant). **Task photos**: `TaskPhotoField` on the new/edit task forms (Take photo = phone camera, up to 4) → `uploadTaskPhoto()` → `/api/upload/sign` with `folder: "tasks"`; URLs validated by `sanitizeTaskPhotoUrls`.
- **Task assignment** (2026-11-21) — "Assign to" chips on the new/edit task forms (`AssigneePicker`; people = the admin + active farm hands, `src/lib/tasks/people.ts`). **Several people per task** (migration 105, `assignee_ids`; multi-select chips). `effectiveAssigneeIds()` in `src/lib/tasks/assign.ts` (tested) is the single rule: explicit `assignee_ids` → else legacy `assigned_to` → else automated sources (anything not `manual`) belong to the farm owner → else [] = anyone. `isForPerson()` = theirs or anyone's. Each step of a multi-step task has its OWN people (step picker defaults to "Same as step 1"). **Every step is editable at any time** from the task's edit page (`StepListEditor`, 2026-11-21): title, details, when (days after previous → `PATCH stage_offset_days`, re-dated by `dueFromPreviousStep`; or a fixed date), who, mark done / not done, move up/down (`POST /api/tasks/[id]/move` → `moveStage`), remove (DELETE/cancel → `detachAndRenumber` closes the gap); the API validates every id via `resolveAssignees` (`src/lib/tasks/people.ts`). The workload summary counts a shared task once per person. The generators are NOT changed and never set the column. Shown as a chip on `/admin/tasks` (plus a per-person filter), the Farm Hand Tasks tab (default "My tasks" = mine + anyone's, toggle to "Everyone's"; the tab badge counts mine), the receiver board and the liaison board, which also gets a "Who has what" summary (`summarizeWorkload`). Any farm hand can still finish any task — **except microgreen tasks** (`isMicrogreenTask`: source `microgreens-auto` or a linked crop/batch), which are Micheal's alone (2026-11-21): hidden from the Farm Hand portal entirely (`loadTaskBoard` `hideMicrogreens`), refused by complete/reopen for the harvester role, and not assignable to a farm hand (form + API).
- **Multi-step tasks** (2026-11-21, migration 104) — e.g. "sow in a 50-cell tray" → "21 days later transplant to the field". Each step is its own `farm_tasks` row in a chain (`stage_group_id`, `stage_index`). Created from the "Next steps" section of the new-task form (`StagesEditor`, POST `/api/tasks` `stages[]`) or appended on the edit page (POST `/api/tasks/[id]/stages`, `appendStages` in `src/lib/tasks/stage-server.ts`; a plain task becomes step 1). Offset steps get a provisional date; finishing the previous step re-dates them from today Pacific (`scheduleNextStage`, called by the complete route). The Farm Hand portal and the receiver board pass `currentStageOnly` to `loadTaskBoard`, so they see ONE step at a time (`currentStagesOnly` in `src/lib/tasks/stages.ts`, tested); admin and liaison see every step, labelled "Step n of m".
- **Task location** (2026-11-21, migration 106) — "Where" on every task and every step (`LocationPicker`: Farm / Greenhouse / Press / Under-Study; Farm adds quadrant chips 1–4 + a rows text box; later steps default to "Same as step 1"). `formatLocation()` in `src/lib/tasks/location.ts` (tested) renders "Farm · Quadrant 3 · Rows 5-6" / "Granja · Cuadrante 3 · Hileras 5-6" (a rows box holding a name with no row number — "Corn Field" — is shown as written, not "Rows Corn Field"; 2026-12-06); shown in green on farm-hand cards, both languages on the receiver board. **Every microgreen task is in the Greenhouse** (Micheal 2026-11-21): the microgreens generator sets `location_place: "greenhouse"` on each row, and a hand-made task linked to a microgreen crop defaults to it.
- `/harvest` — Farm Hand portal (harvester role): the combined cross-restaurant pick list (shared roll-up in `src/lib/harvest.ts`) + add-extra-items flow, with a persisted English/Spanish toggle (`src/lib/i18n/harvest.ts`). Harvester accounts are created in /admin/settings/users (role: Harvester).
- Vitest suites in `tests/` — concentrated on the microgreens algorithm, forecasting, tasks, production value, the order-submit pure cores (pricing precedence, line-merge planning, availability resolution, v1 API-key gate), and the event-request accept flow. (The route-level financial flows — deliveries logging, reports — still have thin automated coverage.)
- Sentry error monitoring wired (`sentry.*.config.ts` + `withSentryConfig`) — **inactive until `NEXT_PUBLIC_SENTRY_DSN` is set in Vercel** (optionally `SENTRY_ORG/PROJECT/AUTH_TOKEN` for source maps). `withSentryConfig` is only applied when a DSN / auth token is set, so the client SDK isn't bundled while it's off.
- **Service worker v6** (`public/sw.js`): precaches only static URLs, never caches `/admin/*` or redirected responses, purges on sign-out (`purgeServiceWorkerCache()`), and the post-update reload waits for page hide so a chef is never reloaded mid-order. Bump `CACHE_NAME` on behavioural changes.
- **Email**: `sendOrLog` sends the plain-text part and returns `{ok, id?, error?}`; cron senders count real successes. Weekly-update stamps its sent-week BEFORE sending (idempotency) — the watchdog therefore trusts only `weekly_update_log` rows, never the stamp.

## Open Follow-ups (Prioritized)

1. ~~P&L PDF export~~ — **Done.** `/admin/reports/executive` has a "Download PDF" button (`PrintButton` → `window.print()`); the `@media print` block in `globals.css` scopes `.exec-report` to a one-page letter-portrait P&L (nav/decoration hidden via `.print-hide`). No PDF dependency — browser print-to-PDF.
2. **"Financial fixes" backlog** — placeholder for any pricing / margin / line-total bugs Micheal surfaces during use. No concrete items currently.

**Audit follow-ups (codebase audit, 2026-06-01):**
3. **Remove stale `(supabase as any)` / `(admin as any)` casts** — `database.ts` was regenerated (37 tables + 4 views) but ~248 casts remain, most on tables that ARE typed, silently discarding coverage. Only `planter_box_*` and `pack_inventory` genuinely lack types. Strip casts incrementally with `tsc` as the guard; don't write new ones. (The old requireAdmin-extraction half of this item is done — shared helper in `src/lib/api-auth.ts`, shadow copies removed 2026-07-04.)
4. ~~Reports full-table JS aggregation~~ — **Largely done.** The big scan (`delivery_items`, 3.7k rows, fastest-growing) is now SQL via the `report_item_revenue` view (migration 065). The residual month/year rollup over `deliveries` (~403) + `farm_expenses` (~132) is intentionally left in JS — tiny bounded tables, and a new view would couple `main`'s auto-deploy to a manual migration for negligible gain. Revisit only if `deliveries` grows into the tens of thousands.
5. List queries are bounded (history paginated, labor 1000, notes 500, event-requests 300) except the items catalog, which stays unbounded on purpose — it's the full-catalog admin view (~300 rows).
6. Still manual: enable leaked-password protection in the Supabase Auth dashboard.
8. **Activate Sentry** — create a free sentry.io project and set `NEXT_PUBLIC_SENTRY_DSN` in Vercel; the SDK is already wired and ships inert without it.
9. **Next 15 / `@supabase/ssr` 0.12 upgrade** — `next@14.2.x` sits inside several published advisories (image optimizer, RSC cache poisoning); deferred to its own session. `docs/code-review-2026-10-27.md` has the full list; everything else from that review shipped 2026-10-27.
10. `text-pf-master-gold` → `text-pf-gold-700` on any remaining small-text sites you touch; `id="main"` on the chef/admin page `<main>`s for the skip link (it falls back to the first `<main>` today); `no-floating-promises` has 17 call sites to clean before it can be enabled.

Pack manager is descoped (Micheal 2026-05-15) — do not build `src/app/admin/packs/`. The `pack_inventory` table from migration 020 stays unused.

Calendar (`/admin/calendar`), offer sheet (`/admin/availability/[date]/offer-sheet`), labor tracker (`/admin/labor`), photos (`/admin/items/photos`), forecast (`/admin/forecast`), crop revenue (`/admin/reports/crops`), and labor efficiency (`/admin/reports/labor-efficiency`) all ship. Every React Email template in `src/emails/` has a sender wired at its flow point.

## How to Operate

**Safe autonomously** (just push):
- Bug fixes, UI polish in brand palette, additive columns + matching migration, perf, refactors, docs, tests.

**Check in first**:
- New top-level pages or nav restructuring, new external deps, anything touching auth/RLS, pricing or financial-calculation logic, chef-facing email content, schema drops/renames.

**Never**:
- `git push --force` on `main`, skip pre-commit hooks, commit `.env.local` or service-role keys, delete migrations, recreate `/admin/settings/import`, make UI more "dashboardy" (the brand is editorial, mobile-first, restrained).

## When Stuck

1. Read this file, the latest migration, and `src/lib/constants.ts`.
2. Search nearby code — most problems have a precedent.
3. Schema change needed? Write the migration, ask Micheal to run it.
4. Brand voice unclear? Check `src/app/admin/ui-kit/page.tsx` and `src/app/about/page.tsx`.
5. Fully blocked? Leave a `// TODO(openclaw):` and surface it in your status update.

## Status Reporting

After each work session, if peer-bus is reachable from your session, post to it under 200 words; otherwise put the same summary in your final reply:
- What changed (commit SHA + 1 line per change)
- What's deployed
- What needs Micheal's attention (migrations to run, decisions)
- What's next
