-- 114_planting_tasks.sql
--
-- A planting puts its own steps on the task list (Planting Calendar build 1,
-- 2026-12-07). Additive only: two columns on farm_tasks, two on plantings,
-- one new task source.
--
--   farm_tasks.planting_id    the planting a task belongs to (NULL = none)
--   farm_tasks.planting_step  which step of it: 'sow' / 'transplant' / 'pull'
--   farm_task_source          gains 'planting' — tasks the calendar makes.
--                             Like every automated source they fall to the
--                             farm owner unless people are named
--                             (effectiveAssigneeIds, src/lib/tasks/assign.ts).
--   plantings.tasks_on        true = keep this planting's steps on the task
--                             list. Default FALSE on purpose: rows loaded by
--                             SQL (migration 113) must not sprout tasks that
--                             double the hand-made ones; the app turns it on
--                             for plantings saved through the calendar.
--   plantings.task_assignee_ids  who the planting's tasks go to ('{}' = the
--                             farm owner).
--
-- A recurring sow task (source 'recurring-item') gets planting_id + step
-- 'sow' when it is FINISHED: that sowing then exists as a planting. A sowing
-- that is skipped never becomes one, so chefs are never shown a harvest
-- window for seed that did not go in the ground.
--
-- Rollback:
--   update farm_tasks set status = 'cancelled' where source = 'planting' and status = 'open';
--   drop index if exists farm_tasks_planting_idx;
--   alter table farm_tasks drop column if exists planting_step, drop column if exists planting_id;
--   alter table plantings drop column if exists task_assignee_ids, drop column if exists tasks_on;
--   (the enum value 'planting' cannot be dropped; unused, it is harmless)

alter type farm_task_source add value if not exists 'planting';

alter table farm_tasks
  add column if not exists planting_id uuid references plantings(id) on delete set null,
  add column if not exists planting_step text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'farm_tasks_planting_step_check') then
    alter table farm_tasks
      add constraint farm_tasks_planting_step_check
      check (planting_step is null or planting_step in ('sow', 'transplant', 'pull'));
  end if;
end $$;

create index if not exists farm_tasks_planting_idx
  on farm_tasks (planting_id)
  where planting_id is not null;

alter table plantings
  add column if not exists tasks_on boolean not null default false,
  add column if not exists task_assignee_ids uuid[] not null default '{}';

comment on column farm_tasks.planting_id is 'The planting this task is a step of (Planting Calendar). NULL = not tied to one.';
comment on column farm_tasks.planting_step is 'sow / transplant / pull — which step of the planting.';
comment on column plantings.tasks_on is 'true = the calendar keeps this planting''s sow / transplant / pull-out on the task list.';
comment on column plantings.task_assignee_ids is 'Who the planting''s tasks go to; empty = the farm owner.';
