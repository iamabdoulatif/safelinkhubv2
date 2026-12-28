-- Offres de l'auto-setup : prix modifiables par le super-admin, offre et tarif figés sur la demande.
create table if not exists auto_setup_prices (
  id integer primary key default 1 check (id = 1),
  mobile_money_fcfa integer not null default 15000,
  simple_fcfa integer not null default 12000,
  dual_wan_fcfa integer not null default 25000,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamp not null default now()
);
insert into auto_setup_prices (id) values (1) on conflict (id) do nothing;
alter table auto_setup_authorizations add column if not exists offer text;
alter table auto_setup_authorizations add column if not exists dual_wan boolean;
alter table auto_setup_authorizations add column if not exists price_fcfa integer;
