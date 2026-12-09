-- Miroir de la migration 0044_router_wifi_ssid (src/lib/db/migrations.ts).
alter table routers add column if not exists wifi_ssid text;
