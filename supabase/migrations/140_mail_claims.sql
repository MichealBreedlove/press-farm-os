-- A provider request is scoped to one scheduled occurrence and recipient group.
-- Keep uncertain sends reserved until a manager reconciles the provider result.
create table if not exists public.farm_mail_claims (
  occurrence text primary key,
  recipients text[] not null,
  provider_id text,
  manifest text,
  claimed_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (cardinality(recipients) > 0),
  check ((provider_id is null) = (accepted_at is null))
);
alter table public.farm_mail_claims enable row level security;
revoke all on public.farm_mail_claims from public, anon, authenticated;
grant select, insert, update, delete on public.farm_mail_claims to service_role;
