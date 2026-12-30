# Phase 7 release and recovery

## Review the preview

Keep the draft branch separate from main until Micheal approves the preview. The Vercel preview shares the existing database. Open **/about/phase-7** for fictional records and local practice. That route returns 404 on production. Reload to discard practice changes.

1. In Planting, compare the 18 bunches requested with the 12 expected. Switch from Row 14 to Row 15. There is too little room on Row 15. Switch back, review the sowing and pull dates, choose an employee and simulate approval. Confirm that the separate draft download remains available.
2. In Forecast, open the weather and yield explanation. The December request is too close for a new sowing. The January example has time for a new planting. These quantities, dates and rows illustrate the workflow.
3. In Daily briefing, filter by crew, planting, harvest and deliveries. Distinguish a missing delivery log from an unsigned delivery. A forecast warning is separate from an actual shortage.
4. In Inventory, establish a physical count first. Add an amount sent into storage, use part and record a reason for waste. Check that an overdraw is rejected. Harvest and delivery totals are references and never automatically change storage.
5. Check Costs for kitchen value, direct costs, missing data and margins. Delivery value is internal. It cannot establish net cash profit. Hourly work and expense records can cover the same labor.
6. In First shift, select a kitchen, confirm it and change it. Confirm again. Try a Spanish harvest exercise. In Order practice, check one kitchen’s portion independently before checking the entire row.
7. In Harvest & packing, check the PRESS portion of basil. Understudy remains open. Open More on the same crop to pack and deliver. Use Add extra to add mint for Understudy. Check the selected kitchen and quantity, then remove the new extra. Marking an ordered line as a bonus must never offer to delete the original order. On a signed kitchen, confirm the receiver name appears and editing is locked.
8. In Menus & demand, toggle one menu and confirm the others are unchanged. Open the suggested PRESS Monday target. Enter a second unit and save. Reload to reset the simulation. In real data, suggestions require at least two delivery dates and an unambiguous crop link. Only empty targets without a farm-wide target receive suggestions.

## Follow-up for counted transplants

Use the fictional basil example in **Planting**. Choose two weeks in trays and enter 24 planned starts for a single six-foot planting. Review both the sowing and plant-out instructions. Change the target to 30 bunches and the count to 60 with automatic row selection. Expect 50 starts on 25 feet and 10 on five feet. Review greenhouse capacity and spacing separately. A count covers the plants going into the field, excluding spares. Clearing the count keeps the existing footage-only schedule.

After approval, verify the deployed migration history through 133 and the recovery point. Apply only the pending **134_sowing_transplant_counts.sql** to that installation before deploying this update. Confirm that only the service role can call **approve_sowing_plan_v2** through the app. It reuses the locks and snapshot checks in v1. The previous application continues to call v1 and can read records with plant counts. If necessary, restore the previous application deployment and reconcile new planting IDs and tasks. Keep saved counts and the existing field layout intact.

The original release instructions below apply to earlier installations. Skip migrations already installed.

## Release after approval

- Verify the reviewed commit and all three checks on the draft PR, including a successful production build on the preview infrastructure. The GitHub Actions test databases contain synthetic records only. Their recovery checks do not replace a verified production backup.
- Take a fresh backup and verify the restore destination and recovery point before the migration window. Confirm the project is the single-farm installation with migrations through 131, including sowing, inventory and task windows. Check that migration numbers 132 and 133 are still available and capture the current definition and grants of approve_sowing_plan_v1.
- Apply **132_sowing_task_windows.sql** through the existing migration process before releasing the app. It updates the existing function to check for overlapping sowing work while holding the transaction locks. Verify that service role access is retained and public, anon and authenticated execution remain revoked. Do not replay earlier migrations or run fixtures against the live database.
- Run **133_demand_unit_index.sql** in order. It checks the existing per-unit demand index and leaves a matching installation unchanged. On a database rebuilt from the older migrations, it restores independent LG, SM and EA targets. It never seeds historical values. Stop if the existing key has an unexpected definition.
- Release the exact reviewed application through the existing main branch workflow. Keep the weekly update schedule and restaurant delivery settings unchanged. Check sign-in, Today, Planning, Produce inventory and the Operations report. Review real orders read-only. Use the test environment for submissions and email rehearsals.
- Open Planting calendar → Plan tools → Field → Change. Confirm the number of rows and measured lengths and save. Check the location on each active field planting. Keep the separately numbered Q3 Corn Field rows distinct from regular field rows. Until these are verified, use a downloadable draft. In Items, record the yield per row foot over the picking period and the matching unit, or use measured history when enough like-for-like plantings have finished. Verify the suggested amount and dates before approving.
- Microgreen sowing creates an owner task. Record the actual batch on the day of sowing. Field approvals create the calendar planting and its assigned tasks together.

## If a check fails

Stop before promoting a failing build. For a lost response, refresh the planting calendar and task list before retrying a sowing. In inventory use **Retry same entry** or verify the stock history first. Avoid a new count until the previous entry is reconciled.

If a release fails, restore the previously verified application deployment and review any new entries. The updated function accepts the previous input. If the function itself must be reverted, pause approvals and restore the saved definition and grants before resuming. A code rollback does not reverse approved plantings or stock movements. Reconcile by planting ID, linked tasks, stock revision and movement history. Use the existing calendar correction workflow or a documented recount. Restore a backup to an isolated destination for comparison before considering any live data recovery.
