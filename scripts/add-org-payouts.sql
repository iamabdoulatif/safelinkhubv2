-- Miroir de la migration embarquée 0036_org_payouts (src/lib/db/migrations.ts).
alter table payment_gateways add column if not exists payout_key_encrypted text;
create table if not exists org_payouts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  amount_fcfa integer not null,
  fee_fcfa integer,
  phone text not null,
  operator text not null,
  beneficiary_name text,
  status text not null default 'submitting',
  provider_payout_id text,
  failure_reason text,
  requested_by uuid references users(id) on delete set null,
  created_at timestamp not null default now(),
  updated_at timestamp not null default now(),
  completed_at timestamp
);
create index if not exists org_payouts_org_created_idx on org_payouts (org_id, created_at);
