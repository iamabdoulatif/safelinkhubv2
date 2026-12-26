-- Miroir de la migration 0049_router_winbox_credentials (src/lib/db/migrations.ts).
alter table routers add column if not exists factory_password_encrypted text;
alter table routers add column if not exists admin_password_encrypted text;
alter table routers add column if not exists admin_password_changed_at timestamp;
