-- Carnet ticket ↔ téléphone (45 jours), et ticket probable d'une demande.
create table if not exists ticket_devices (
  router_id uuid not null references routers(id) on delete cascade,
  mac text not null,
  code text not null,
  name text,
  first_seen_at timestamp not null default now(),
  last_seen_at timestamp not null default now(),
  primary key (router_id, mac, code)
);
create index if not exists ticket_devices_code_idx on ticket_devices (router_id, code);
create index if not exists ticket_devices_name_idx on ticket_devices (router_id, name);
create index if not exists ticket_devices_seen_idx on ticket_devices (last_seen_at);
alter table ticket_requests add column if not exists device text;
alter table ticket_requests add column if not exists suggested_code text;
alter table ticket_requests add column if not exists matched_at timestamp;
