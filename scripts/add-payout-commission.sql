-- Commission de la plateforme sur les retraits, en centièmes de pour cent. 0 : retraits gratuits.
create table if not exists payout_settings (
  id integer primary key default 1 check (id = 1),
  commission_bps integer not null default 0 check (commission_bps between 0 and 2000),
  updated_by uuid references users(id) on delete set null,
  updated_at timestamp not null default now()
);
insert into payout_settings (id) values (1) on conflict (id) do nothing;
alter table org_payouts add column if not exists commission_fcfa integer not null default 0;
alter table org_payouts add column if not exists parent_id uuid references org_payouts(id) on delete set null;
create unique index if not exists org_payouts_parent_idx on org_payouts (parent_id);
