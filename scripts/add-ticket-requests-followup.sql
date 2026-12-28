-- Suivi des demandes de tickets : alertes au responsable, réponse au client.
alter table ticket_requests add column if not exists step integer not null default 0;
alter table ticket_requests add column if not exists attempts integer not null default 0;
alter table ticket_requests add column if not exists client_notified_at timestamp;
