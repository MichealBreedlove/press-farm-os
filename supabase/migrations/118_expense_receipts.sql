-- 118_expense_receipts.sql
--
-- Receipts on expenses (2026-12-07). A receipt is a photo or a downloaded
-- file (PDF / image) kept with its expense, and sent to purchasing once a
-- month after Micheal confirms.
--
--   farm_expenses.receipt_path   where the file is in the PRIVATE `receipts`
--                                bucket ("2026-12/home-depot-1765…​.pdf")
--   farm_expenses.receipt_name   the file's own name, for the email
--   farm_expenses.receipt_type   its media type
--   farm_expenses.receipt_send   ticked = this receipt goes in the month's
--                                email. On by default; Micheal unticks a
--                                purchase that is not to be sent.
--
-- The older `receipt_url` (a link typed into a CSV) is left as it is.
--
-- The bucket is private and has NO storage policies: only the service-role
-- client reads or writes it, behind admin-gated routes. Receipts never go
-- in the public `item-photos` bucket.
--
-- Who the receipts go to is farm_settings `receipts_recipient` (set on the
-- site, not here). A month that was sent is recorded as farm_settings
-- `receipts_sent:<YYYY-MM>`.
--
-- Rollback:
--   alter table farm_expenses drop column if exists receipt_path,
--     drop column if exists receipt_name, drop column if exists receipt_type,
--     drop column if exists receipt_send;
--   (empty the bucket in the dashboard before removing it)

alter table farm_expenses
  add column if not exists receipt_path text check (receipt_path is null or char_length(receipt_path) <= 200),
  add column if not exists receipt_name text check (receipt_name is null or char_length(receipt_name) <= 200),
  add column if not exists receipt_type text check (receipt_type is null or char_length(receipt_type) <= 60),
  add column if not exists receipt_send boolean not null default true;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts', 'receipts', false, 15728640,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
)
on conflict (id) do nothing;

comment on column farm_expenses.receipt_path is 'Path of the receipt file in the private receipts bucket. Read only through admin-gated routes.';
