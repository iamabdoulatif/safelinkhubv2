-- Miroir de la migration 0046_router_devices_per_profile (src/lib/db/migrations.ts).
alter table routers add column if not exists devices_per_profile jsonb;
