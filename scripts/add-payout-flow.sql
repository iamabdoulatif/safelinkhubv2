-- Miroir de la migration embarquée 0037_payout_flow (src/lib/db/migrations.ts).
alter table org_payouts
  add column if not exists risk_score integer,
  add column if not exists risk_reasons jsonb,
  add column if not exists mfa_verified_at timestamp,
  add column if not exists decided_by uuid references users(id) on delete set null,
  add column if not exists decided_at timestamp,
  add column if not exists release_at timestamp;
create index if not exists org_payouts_status_release_idx on org_payouts (status, release_at);
create table if not exists payout_events (
  id uuid primary key default gen_random_uuid(),
  payout_id uuid not null references org_payouts(id) on delete cascade,
  org_id uuid not null references organizations(id) on delete cascade,
  actor_user_id uuid references users(id) on delete set null,
  event text not null,
  detail jsonb,
  created_at timestamp not null default now()
);
create index if not exists payout_events_payout_idx on payout_events (payout_id, created_at);
