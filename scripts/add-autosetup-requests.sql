-- Auto-setup autonome : brouillon par routeur, configuration figée et suivi par demande.
alter table routers add column if not exists setup_draft text;
alter table auto_setup_authorizations add column if not exists setup_request text;
alter table auto_setup_authorizations add column if not exists install_status text;
alter table auto_setup_authorizations add column if not exists install_error text;
alter table auto_setup_authorizations add column if not exists install_attempts integer not null default 0;
alter table auto_setup_authorizations add column if not exists install_next_at timestamp;
alter table auto_setup_authorizations add column if not exists install_job_id uuid;
create index if not exists auto_setup_authorizations_install_idx on auto_setup_authorizations (install_next_at) where install_status in ('queued', 'waiting_router', 'starting', 'installing', 'dualwan');
