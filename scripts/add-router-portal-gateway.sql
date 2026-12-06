-- Miroir de la migration embarquée 0041_router_portal_gateway (src/lib/db/migrations.ts).
alter table routers add column if not exists portal_gateway text;
