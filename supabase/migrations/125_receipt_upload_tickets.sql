-- 125_receipt_upload_tickets.sql
--
-- One-time tickets that let Claude attach a receipt Micheal drops in a chat
-- to an expense. Read by the `attach-receipt` Edge Function only.
--
-- A ticket is good for ONE exact file (size + SHA-256), on ONE expense, for a
-- few minutes, once. Only a hash of its token is kept. A ticket can add a
-- receipt; it can never read, list, replace or send one.
--
-- RLS is on with NO policies and the API roles hold no grants, so nobody
-- signed in to the site (or signed out) can see or make a ticket.
--
-- Rollback:
--   drop table if exists public.receipt_upload_tickets;
--   (and delete the attach-receipt Edge Function)

create table if not exists public.receipt_upload_tickets (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expense_id uuid not null references public.farm_expenses(id) on delete cascade,
  receipt_path text not null check (receipt_path ~ '^[0-9]{4}-(0[1-9]|1[0-2])/[a-z0-9-]{1,70}\.(jpg|png|webp|heic|pdf)$'),
  receipt_name text not null check (char_length(receipt_name) between 1 and 200),
  receipt_type text not null check (receipt_type in ('image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf')),
  bytes integer not null check (bytes > 0 and bytes <= 15728640),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes'
    check (expires_at <= created_at + interval '1 hour'),
  used_at timestamptz
);

alter table public.receipt_upload_tickets enable row level security;
revoke all on table public.receipt_upload_tickets from public, anon, authenticated;
grant select, update on table public.receipt_upload_tickets to service_role;

comment on table public.receipt_upload_tickets is 'One-time tickets for the attach-receipt Edge Function. No policies on purpose: service role only.';
