-- Miroir de la migration embarquée 0038_sales_to_payout_wallet (src/lib/db/migrations.ts).
alter table payment_gateways add column if not exists sales_to_payout_wallet boolean not null default false;
