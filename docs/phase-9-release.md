# Phase 9 release checks

Review the exact preview commit before merging. The preview can share its database with production. Use the fictional examples under `/about/phase-9` for practice. They reset on reload.

## Preview walkthrough

- In Planting & crew, review the smaller basil run, date checks and assignment. Simulate approval and check that the calendar and task summary agree. Return to Crew and review one unassigned job.
- In Trays & seed, jump to the first shelf shortage. Check whether the limiting stage has enough positions. Change packet size and lead time and check the order date.
- In Irrigation, select dry roots and enter zero measured inches, then enter 0.08. Compare the estimate with the outdoor beds and the covered greenhouse. Switching zones should clear both observations.
- In Soil & expansion, check nightshades on the first row, add a soil observation and change rows. Annotate a trial block and export the plan. Confirm no actual field dimensions change.
- In Weekly report, go back one week and download the CSV. Check dates, each restaurant and missing sign-offs. No mail or messages are sent.

## Operating limits

- Only approve a planting after checking actual row space, stock, dates and assigned work. Estimated demand remains optional. A proposed run alone reserves no space.
- Check usable shelf positions and current microgreen occupancy. The 42-day plan carries existing microgreen occupancy forward. Check unknown placements and counts before moving trays.
- Confirm packet quantities, delivery lead times and available stock. The purchase list is advisory. Crew time and days off are planning inputs. Assignments require confirmation and keep the actual due date.
- Calibrate outdoor application rate and efficiency and choose a crop coefficient for the current crop stage. Check moisture in person and enter only water that reached the roots today. The estimate does not control valves. Inspect the greenhouse separately.
- Review incomplete crop histories before deciding on a rotation. Export trial block notes before resizing or leaving. Trial dimensions are separate from measured rows.
- The manager report compares completed Monday–Sunday weeks in Pacific time. The scheduled job checks the two most recently closed weeks daily at 12:15 UTC and stores missing summaries only. The current-records view can reflect late corrections without rewriting an archived summary.

## Release and recovery

Require green type, lint, unit, database, browser and deployment checks and review of the sample version. No Phase 9 database migration is required. Verify the existing production cron secret is configured. Retain the prior production deployment for rollback.

After approval, check the deployed commit, verify the sample route is unavailable, check manager access and confirm the next scheduled archive in the logs and report. Keep all existing schedules, including Monday chef updates, in place. On a save conflict reload current values and review before retrying. On a failed weekly archive inspect the failed source query and allow the daily retry. Do not delete prior summaries. If a release fails, restore the previous deployment and verify scheduled jobs. Review any data entered since release separately before correcting records.
