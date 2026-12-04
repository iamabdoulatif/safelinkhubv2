-- Espace « compte » (identifiant + mot de passe) du portail « package »,
-- affiché à côté du formulaire code d'accès, + son titre personnalisable.
-- Injectés dans {{ACCOUNT_LOGIN_HTML}} au rendu. Miroir de la migration
-- embarquée 0033_captive_template_account_login (voir src/lib/db/migrations.ts).
alter table captive_templates
  add column if not exists package_account_login boolean not null default false,
  add column if not exists package_account_login_title text;
