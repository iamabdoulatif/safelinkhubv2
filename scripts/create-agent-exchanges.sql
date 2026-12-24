-- Mémoire de Noura : questions et réponses de chaque utilisateur, gardées 90 jours.
create table if not exists agent_exchanges (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  question text not null,
  answer text not null,
  created_at timestamp not null default now()
);
create index if not exists agent_exchanges_user_created_at_idx on agent_exchanges (user_id, org_id, created_at);
