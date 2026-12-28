-- Demandes de tickets envoyées au responsable depuis le portail captif (Noura).
create table if not exists ticket_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  router_id uuid not null references routers(id) on delete cascade,
  mac text not null,
  typed_code text,
  message text not null,
  phone text,
  status text not null default 'open',
  code text,
  decided_by uuid references users(id) on delete set null,
  decided_at timestamp,
  created_at timestamp not null default now()
);
create index if not exists ticket_requests_org_idx on ticket_requests (org_id, status, created_at);
create index if not exists ticket_requests_phone_idx on ticket_requests (router_id, mac, status);
