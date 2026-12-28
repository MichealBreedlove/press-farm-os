-- 130_task_due_kind.sql
--
-- A task can be due on a day, any time in a week, or by the end of a month
-- (Micheal, 2026-12-28).
--
--   farm_tasks.due_kind    'day' | 'week' | 'month'. due_date stays the LAST
--                          day the task can be done on time (the day itself,
--                          the last day of the week, the last of the month),
--                          so "late" is still due_date < today everywhere.
--   farm_tasks.starts_on   the first day it belongs on the to-do list, worked
--                          out by the database from the two fields above.
--
-- Additive; every existing task is 'day'. Weeks start on Thursday: see
-- src/lib/tasks/due.ts. Rollback:
--   alter table farm_tasks drop column if exists starts_on, drop column if exists due_kind;

alter table farm_tasks
  add column if not exists due_kind text not null default 'day'
    constraint farm_tasks_due_kind_check check (due_kind in ('day', 'week', 'month'));

alter table farm_tasks
  add column if not exists starts_on date not null generated always as (
    case due_kind
      when 'week' then due_date - 6
      when 'month' then due_date - (extract(day from due_date)::int - 1)
      else due_date
    end
  ) stored;

comment on column farm_tasks.due_kind is 'day = on due_date; week = any day of the week ending due_date; month = by the end of the month, due_date is its last day.';
comment on column farm_tasks.starts_on is 'Generated: first day the task is on the to-do list.';
