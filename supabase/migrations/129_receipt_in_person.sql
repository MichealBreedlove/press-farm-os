-- 129_receipt_in_person.sql
--
-- Receipts handed over in person (2026-12-26). Micheal sometimes gives
-- purchasing the paper receipt himself. That expense needs no file and does
-- not go in the month's email.
--
--   farm_expenses.receipt_in_person   true = purchasing already has it.
--                                     receipt_send is left as it was, so
--                                     unticking puts the expense back.
--
-- Additive. Rollback:
--   alter table farm_expenses drop column if exists receipt_in_person;

alter table farm_expenses
  add column if not exists receipt_in_person boolean not null default false;

comment on column farm_expenses.receipt_in_person is 'True = the receipt was handed to purchasing in person: never emailed, never counted as missing.';
