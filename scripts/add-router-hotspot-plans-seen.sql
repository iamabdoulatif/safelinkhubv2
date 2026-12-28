-- Noms des forfaits MikHmon déjà repris : null = routeur existant, [] = nouveau routeur.
alter table routers add column if not exists hotspot_plans_seen jsonb;
alter table routers alter column hotspot_plans_seen set default '[]'::jsonb;
