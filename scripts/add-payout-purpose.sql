-- Miroir de la migration embarquée 0040_payout_purpose (src/lib/db/migrations.ts).
alter table org_payouts add column if not exists purpose text not null default 'withdrawal';
