-- Miroir de la migration 0048_remote_access_expiry_notice (src/lib/db/migrations.ts).
alter table router_port_forwards add column if not exists expiry_notified_at timestamp;
