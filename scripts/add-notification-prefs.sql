-- Miroir de la migration 0042_notification_prefs (src/lib/db/migrations.ts).
alter table organizations add column if not exists notification_prefs jsonb;
