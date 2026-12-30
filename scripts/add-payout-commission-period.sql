-- Taux de commission sur une période, bornes incluses, à l'heure d'Abidjan (UTC). Hors période : commission_bps.
alter table payout_settings add column if not exists period_bps integer check (period_bps between 0 and 2000);
alter table payout_settings add column if not exists period_from date;
alter table payout_settings add column if not exists period_to date;
alter table payout_settings drop constraint if exists payout_settings_period_check;
alter table payout_settings add constraint payout_settings_period_check check (
  (period_bps is null and period_from is null and period_to is null)
  or (period_bps is not null and period_from is not null and period_to is not null and period_to >= period_from)
);
