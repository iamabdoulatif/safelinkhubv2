-- Apprentissages de Noura : une ligne « durable » est une consigne retenue, sans limite de 90 jours.
alter table agent_exchanges add column if not exists durable boolean not null default false;
