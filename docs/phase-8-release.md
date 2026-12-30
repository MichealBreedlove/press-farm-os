# Phase 8 review and recovery

Micheal reviews the preview before production. Use the preview deployment at `/about/phase-8`. Each screen uses fictional records and resets on reload. The sample route returns 404 in production. The original Phase 8 release needed no migration. For the counted transplant update, follow the migration 134 instructions in [Phase 7 release and recovery](phase-7-release.md).

## Review with sample records

1. In **Farm outlook**, expand Suggested rows. A recurring six-bunch basil shortfall takes three sowings. Choose **Practice scheduling**, review the calendar, assign Sam and simulate three plantings with six tasks. A suggested row is a trial. Only the authenticated planting approval reserves space and creates linked work.
2. In **Crew**, change Avery's week to two hours and Sam's to one. Week one has 22 hours of work and a 19-hour shortfall. Edit task duration estimates before using these totals for staffing. Overdue work is included in week one. Future blocked stages are excluded.
3. In **Expansion**, vary usable area, path spacing, row length, cycles and labor. Output stays blank until a yield is chosen. Each run models a single crop on all usable rows. These assumptions are local to the screen.
4. In **Ask the farm**, ask what needs harvesting tomorrow. Check for four bunches of basil for PRESS. The preview uses the local guide. In production, an administrator may optionally send just the typed question to Claude for classification if configured. All figures come from the site. No action is executed.
5. In **Field map**, enter 25 feet for the four regular Q3 rows, review and save. Inspect the first regular row and the first Corn Field lane separately. Switch dates to see bookings.
6. In **Yield & stock**, compare measured cuts with unconfirmed marks. Use one LG of Golden Frills Mustard and check the balance falls from four to three. Reload to reset.
7. In **Supplies**, receive six bags of potting mix. Its reorder suggestion clears and the seed requirement stays. No purchase is placed.

In **Sowings**, open **Check seed use**. The sample lettuce lot needs review and stays out of the preparation totals. Select **All dates** and look for the separate 36-start planting with 12 feet reserved for the field. The sowings CSV keeps those feet separate from direct seeding.

## First live use after approval

- Confirm the deployed revision and open Growing as a manager. Check that chef and harvest views remain role appropriate. Keep repeat submissions, both kitchens, individual picks, extras, substitutions, receipt names and the Monday 4 PM Pacific update intact.
- Confirm field lengths and any unresolved locations before relying on available space. Start each storage unit with a physical count. Verify seed units, lot counts and desired restock levels.
- Record actual cuts against their planting. A checkmark alone is an estimate. Learning requires three comparable completed plantings with known lengths and confirmed quantities. Inspect the pack unit, harvest size, variety and site before comparing rates.
- Reconciliation compares the saved movements to the balance. Field picks and restaurant deliveries are shown separately because produce can go straight to the restaurant. A manager confirms corrections. Do not subtract those deliveries a second time.

- Seed checks cover the existing planning range, from 14 days ago through the coming year. Investigate missing usage for a selected lot, unusable amounts and mismatched lots in the planting calendar and seed history. Check the physical count before correcting an entry. Affected order quantities stay under review. There is no historical backfill.

## Verification and recovery

Use the CI checks on the reviewed revision for type checking, lint, unit and scale tests, isolated browser interactions, concurrent orders, approval rollback, inventory retries and restoration into fresh PostgreSQL databases. The scale exercise covers 300 crops, 300 measured rows and 10,000 open jobs. It measures calculation time, excluding network and database time.

If an update is interrupted, reload and compare the latest field layout, supply revision, movement or planting and linked tasks before retrying. Pause changes on any discrepancy. Restore the previous verified Vercel production deployment if needed. The Phase 7 baseline is `d5b5599827e8eb92c63c37fcb2f42370b880901f`. Recheck the live alias and user access. A code rollback leaves saved farm data in place. Compare backups in an isolated database and reconcile affected records before resuming changes.
