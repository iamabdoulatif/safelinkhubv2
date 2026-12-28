-- Ticket lié au numéro du client et à un code secret (45 jours).
create table if not exists ticket_protections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  router_id uuid not null references routers(id) on delete cascade,
  code text not null,
  phone text not null,
  secret_hash text not null,
  sms_hash text,
  sms_expires_at timestamp,
  created_at timestamp not null default now()
);
create unique index if not exists ticket_protections_router_code_idx on ticket_protections (router_id, code);
create index if not exists ticket_protections_org_phone_idx on ticket_protections (org_id, phone);
