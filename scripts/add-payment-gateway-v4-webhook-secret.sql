-- Miroir de la migration embarquée 0035_payment_gateway_v4_webhook_secret (src/lib/db/migrations.ts).
alter table payment_gateways add column if not exists webhook_secret_v4_encrypted text;
