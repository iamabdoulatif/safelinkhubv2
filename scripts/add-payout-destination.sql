-- Miroir de la migration embarquée 0039_payout_destination (src/lib/db/migrations.ts).
alter table org_payouts
  add column if not exists provider text not null default 'genius_pay',
  add column if not exists country_code text not null default 'CI',
  add column if not exists currency text not null default 'XOF';
