# Phase 7 release and recovery

## Review the preview

Keep the draft branch separate from main until Micheal approves the preview. The Vercel preview shares the existing database. Open **/about/phase-7** for fictional records and local practice. That route returns 404 on production. Reload to discard practice changes.

1. In Planting, compare the 18 bunches requested with the 12 expected. Switch from Row 14 to Row 15. There is too little room on Row 15. Switch back, review the sowing and pull dates, choose an employee and simulate approval. Confirm that the separate draft download remains available.
2. In Forecast, open the weather and yield explanation. The December request is too close for a new sowing. The January example has time for a new planting. These quantities, dates and rows illustrate the workflow.
3. In Daily briefing, filter by crew, planting, harvest and deliveries. Distinguish a missing delivery log from an unsigned delivery. A forecast warning is separate from an actual shortage.
4. In Inventory, establish a physical count first. Add an amount sent into storage, use part and record a reason for waste. Check that an overdraw is rejected. Harvest and delivery totals are references and never automatically change storage.
5. Check Costs for kitchen value, direct costs, missing data and margins. Delivery value is internal. It cannot establish net cash profit. Hourly work and expense records can cover the same labor.
6. In First shift, select a kitchen, confirm it and change it. Confirm again. Try a Spanish harvest exercise. In Order practice, check one kitchen’s portion independently before checking the entire row.

7. In Harvest & packing, check the PRESS portion of basil. Understudy remains open. Expand PRESS to pack and deliver. Only the shared harvest sheet has pick checkboxes. In live orders, shortages and substitutions are edited on the kitchen's packing lines. The order cards contain notes, extras and order actions.

## Release after approval

- Verify the reviewed commit and all three checks on the draft PR, including a successful production build on the preview infrastructure. The GitHub Actions test databases contain synthetic records only. Their recovery checks do not replace a verified production backup.
- Take a fresh backup and verify the restore destination and recovery point before the migration window. Confirm the project is the single-farm installation, migration 126 is in place, the new objects are absent, and no later change has reused migration numbers 127 or 128.
- Apply **127_sowing_approval.sql** then **128_produce_inventory.sql** through the existing migration process before releasing the app. Verify that only the service role can invoke the two write functions through the API and that the two inventory tables have row-level security. Do not run test fixtures against the live database.
- Release the exact reviewed application through the existing main branch workflow. Keep the weekly update schedule and restaurant delivery settings unchanged. Check sign-in, Today, Planning, Produce inventory and the Operations report. Review real orders read-only. Use the test environment for submissions and email rehearsals.
- Open Planting calendar → Plan tools → Field → Change. Confirm the number of rows and measured lengths and save. Check the location on each active field planting. Until these are verified, use a downloadable draft. In Items, record the yield per row foot over the picking period and the matching unit, or use measured history when enough like-for-like plantings have finished. Verify the suggested amount and dates before approving.
- Microgreen sowing creates an owner task. Record the actual batch on the day of sowing. Field approvals create the calendar planting and its assigned tasks together.

## If a check fails

Stop before promoting a failing build. For a lost response, refresh the planting calendar and task list before retrying a sowing. In inventory use **Retry same entry** or verify the stock history first. Avoid a new count until the previous entry is reconciled.

If a release fails, restore the previously verified application deployment, keep the additive database objects intact and review any new entries. A code rollback does not reverse approved plantings or stock movements. Reconcile by planting ID, linked tasks, stock revision and movement history. Use the existing calendar correction workflow or a documented recount. Restore a backup to an isolated destination for comparison before considering any live data recovery.
