-- Miroir de la migration embarquée 0057_router_internet_provider
-- (src/lib/db/migrations.ts), appliquée automatiquement au démarrage.
alter table routers add column if not exists internet_provider text;
