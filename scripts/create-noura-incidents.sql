-- Veille de Noura : miroir de la migration 0056_noura_incidents (src/lib/db/migrations.ts).
create table if not exists noura_suivi (
  router_id uuid primary key references routers(id) on delete cascade,
  etat jsonb not null
);
create table if not exists noura_incidents (
  id uuid primary key default gen_random_uuid(),
  router_id uuid not null references routers(id) on delete cascade,
  kind text not null,
  measures jsonb not null,
  advice jsonb,
  attempts integer not null default 0,
  claimed_at timestamp,
  fix text,
  fixed_at timestamp,
  opened_at timestamp not null default now(),
  last_seen_at timestamp not null default now(),
  closed_at timestamp
);
create unique index if not exists noura_incidents_open_idx on noura_incidents (router_id, kind) where closed_at is null;
create index if not exists noura_incidents_kind_idx on noura_incidents (kind, closed_at);
