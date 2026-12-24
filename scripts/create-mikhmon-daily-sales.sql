-- Miroir de la migration 0050_mikhmon_daily_sales (src/lib/db/migrations.ts).
create table if not exists mikhmon_daily_sales (
  router_id uuid not null references routers(id) on delete cascade,
  day date not null,
  sales integer not null,
  amount integer not null,
  online_sales integer not null,
  online_amount integer not null,
  primary key (router_id, day)
);
alter table routers add column if not exists mikhmon_sales_read_at timestamp;
