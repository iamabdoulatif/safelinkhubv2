-- Miroir de la migration 0043_voucher_batch_code (src/lib/db/migrations.ts).
alter table vouchers add column if not exists batch_code text;
create index if not exists vouchers_org_batch_idx on vouchers (org_id, batch_code);
