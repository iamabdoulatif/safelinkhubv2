-- Miroir de la migration embarquée 0034_payment_gateway_v4_key (src/lib/db/migrations.ts).
alter table payment_gateways add column if not exists api_key_v4_encrypted text;
