-- Miroir de la migration 0051_router_serial_blocked (src/lib/db/migrations.ts).
alter table routers add column if not exists serial_blocked text;
