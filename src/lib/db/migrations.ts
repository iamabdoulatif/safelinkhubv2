/**
 * Migrations de schéma appliquées AU DÉMARRAGE du serveur (voir
 * src/instrumentation.ts → src/lib/db/migrate.ts).
 *
 * Pourquoi ici, et pas un fichier .sql lu sur le disque : l'image Docker est un
 * build Next « standalone » qui ne copie PAS scripts/*.sql. Le SQL doit donc
 * voyager DANS le bundle — d'où ces chaînes. Chaque entrée est rejouée au plus
 * une fois par base (table de suivi `_slh_migrations`), et le SQL lui-même est
 * idempotent (`add column if not exists`) : rejouable sans risque.
 *
 * RÈGLE : on n'édite jamais une migration déjà publiée (son id est « consommé »
 * sur les bases de prod). Un changement = une NOUVELLE entrée à la fin.
 *
 * Le miroir humain de chaque entrée vit dans scripts/*.sql (documentation +
 * application manuelle de secours). Un test vérifie que les deux ne divergent
 * pas (migrations.test.ts).
 */
export type Migration = { id: string; sql: string };

export const MIGRATIONS: Migration[] = [
  {
    // Contrôle de consommation : type de lien (fibre/starlink) + quota total du
    // WAN + quota/débit par zone VLAN. Miroir : scripts/add-link-usage.sql.
    id: "0001_link_usage",
    sql: `
alter table routers
  add column if not exists link_type text,
  add column if not exists wan_quota_mb integer,
  add column if not exists billing_cycle_day integer not null default 1,
  add column if not exists wan_throttle_kbps integer,
  add column if not exists wan_used_bytes bigint not null default 0,
  add column if not exists wan_last_raw bigint not null default 0,
  add column if not exists wan_cycle_started_at timestamp,
  add column if not exists wan_quota_alerted_at timestamp,
  add column if not exists wan_throttled_at timestamp;

alter table bridges
  add column if not exists zone_quota_mb integer,
  add column if not exists zone_cap_kbps integer,
  add column if not exists zone_used_bytes bigint not null default 0,
  add column if not exists zone_last_raw bigint not null default 0,
  add column if not exists zone_cycle_started_at timestamp;
`.trim(),
  },
  {
    // Débit individuel par client de zone (PCQ). Miroir : scripts/add-zone-per-client.sql.
    id: "0002_zone_per_client",
    sql: `
alter table bridges
  add column if not exists zone_per_client_kbps integer;
`.trim(),
  },
  {
    // MAC précédemment liées à un compte roaming, à effacer plus tard.
    // Miroir : scripts/add-roaming-previous-macs.sql.
    id: "0003_roaming_previous_macs",
    sql: `
create table if not exists roaming_device_bindings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  voucher_id uuid not null references vouchers(id) on delete cascade,
  mac_address text not null,
  bound_at timestamp not null default now(),
  updated_at timestamp not null default now(),
  revoked_at timestamp,
  unique (voucher_id)
);

create table if not exists roaming_device_binding_routers (
  id uuid primary key default gen_random_uuid(),
  binding_id uuid not null references roaming_device_bindings(id) on delete cascade,
  router_id uuid not null references routers(id) on delete cascade,
  status text not null default 'PENDING',
  attempts integer not null default 0,
  last_error text,
  last_attempt_at timestamp,
  synced_at timestamp,
  unique (binding_id, router_id),
  check (status in ('PENDING', 'SYNCED', 'ERROR'))
);

create index if not exists roaming_device_bindings_org_voucher_idx
  on roaming_device_bindings (org_id, voucher_id);
create index if not exists roaming_device_binding_routers_router_status_idx
  on roaming_device_binding_routers (router_id, status);

alter table roaming_device_bindings
  add column if not exists previous_macs text[] not null default '{}';
`.trim(),
  },
  {
    // Localisation physique d'une zone (routeur).
    // Miroir : scripts/add-router-location.sql.
    id: "0004_router_location",
    sql: `
alter table routers
  add column if not exists latitude numeric(9,6),
  add column if not exists longitude numeric(9,6),
  add column if not exists location_street text,
  add column if not exists location_neighbourhood text,
  add column if not exists location_commune text,
  add column if not exists location_country text;
`.trim(),
  },
  {
    // Garde-fou quota autonome : mémo du réglage posé sur le routeur
    // (script + scheduler + file de bridage). La vérité reste le routeur ;
    // ce mémo sert de repli hors ligne. Voir lib/mikrotik/quota-guard.ts.
    // Miroir : scripts/add-quota-guard.sql.
    id: "0005_router_quota_guard",
    sql: `
alter table routers
  add column if not exists quota_guard jsonb;
`.trim(),
  },
  {
    // Réglage de filtrage de contenu mémorisé par routeur (catégories +
    // options). La vérité reste le routeur — chaque entrée posée porte le
    // commentaire de sa catégorie — ; ce mémo est le repli hors ligne et le
    // seul endroit où survivent les options, sans trace attribuable sur la
    // box. Voir lib/mikrotik/content-filter-actions.ts.
    // Miroir : scripts/add-router-content-filter.sql.
    //
    // Cette colonne avait été livrée dans drizzle/0012 et appliquée À LA MAIN
    // en prod (10/09/2026) : elle n'existait dans aucune base neuve. Ici, elle
    // s'applique au démarrage comme les autres.
    id: "0006_router_content_filter",
    sql: `
alter table routers
  add column if not exists content_filter jsonb;
`.trim(),
  },
  {
    // Quota VPN scopé au routeur (surcharge celui de l'organisation ; null =
    // suit l'org) et plafond de VOLUME d'un forfait en Mo (null = illimité).
    // Miroir : scripts/add-router-vpn-quota-and-package-cap.sql.
    //
    // Même histoire que 0006 : livrées dans drizzle/0010 et 0011 le 10/09/2026
    // et appliquées à la main. Rattrapées ici pour qu'une base neuve les ait.
    id: "0007_router_vpn_quota_and_package_cap",
    sql: `
alter table routers
  add column if not exists vpn_quota_mode text,
  add column if not exists vpn_quota_expires_at timestamp;

alter table packages
  add column if not exists data_cap_mb integer;
`.trim(),
  },
  {
    // Débounce de la relance automatique du serveur hotspot par la veille du
    // portail (hotspot-portal-watch.ts). Miroir : scripts/add-router-portal-repaired-at.sql.
    id: "0008_router_portal_repaired_at",
    sql: `
alter table routers
  add column if not exists portal_repaired_at timestamp;
`.trim(),
  },
  {
    // Régulation du trafic pilotée par n8n : seuils édités à l'écran (lus par
    // le workflow) + état et journal écrits par le workflow. Voir
    // lib/mikrotik/regulation.ts. Miroir : scripts/add-router-regulation.sql.
    id: "0009_router_regulation",
    sql: `
create table if not exists router_regulation (
  router_id uuid primary key references routers(id) on delete cascade,
  enabled boolean not null default false,
  soft_cap_mb integer not null,
  hard_cap_mb integer not null,
  safety numeric(4,3) not null default 0.950,
  day_critical_ratio numeric(4,3) not null default 1.100,
  block_limit text not null default '64k/64k',
  abuse_threshold_mb integer not null default 1024,
  abuse_block_minutes integer not null default 180,
  abuse_max_offenses integer not null default 3,
  state jsonb,
  watch jsonb,
  updated_at timestamp not null default now()
);

create table if not exists router_regulation_events (
  id uuid primary key default gen_random_uuid(),
  router_id uuid not null references routers(id) on delete cascade,
  kind text not null,
  payload jsonb not null,
  created_at timestamp not null default now()
);

create index if not exists router_regulation_events_router_idx
  on router_regulation_events (router_id, created_at);
`.trim(),
  },
  {
    // Lancements du provisionnement dual WAN Starlink (n8n) : demande, statut,
    // notification finale. Voir lib/mikrotik/dualwan-actions.ts.
    // Miroir : scripts/add-router-dualwan-jobs.sql.
    id: "0010_router_dualwan_jobs",
    sql: `
create table if not exists router_dualwan_jobs (
  id uuid primary key default gen_random_uuid(),
  router_id uuid not null references routers(id) on delete cascade,
  request jsonb not null,
  status text not null default 'running',
  result jsonb,
  created_at timestamp not null default now(),
  finished_at timestamp
);

create index if not exists router_dualwan_jobs_router_idx
  on router_dualwan_jobs (router_id, created_at);
`.trim(),
  },
  {
    // Bridage des PROFILS pendant un freinage de la régulation : pourcentage du
    // débit de chaque forfait conservé (0 = désactivé). Voir
    // lib/mikrotik/regulation.ts. Miroir : scripts/add-regulation-profile-throttle.sql.
    id: "0011_regulation_profile_throttle",
    sql: `
alter table router_regulation
  add column if not exists profile_throttle_pct integer not null default 0;
`.trim(),
  },
  {
    // Cascade anti-téléchargement abusif : débit laissé au contrevenant pendant
    // son bridage. Voir lib/mikrotik/regulation.ts.
    // Miroir : scripts/add-regulation-abuse-throttle.sql.
    id: "0012_regulation_abuse_throttle",
    sql: `
alter table router_regulation
  add column if not exists abuse_throttle_limit text not null default '256k/256k';
`.trim(),
  },
  {
    // Mot de passe MikHmon posé à la place du « 1234 » d'usine (sécurité,
    // lib/mikrotik/hardening.ts). Miroir : scripts/add-router-mikhmon-admin-password.sql.
    id: "0013_router_mikhmon_admin_password",
    sql: `
alter table routers
  add column if not exists mikhmon_admin_password_encrypted text;
`.trim(),
  },
  {
    id: "0014_agent_link_tokens",
    sql: `
create table if not exists agent_link_tokens (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  token_hash text not null unique,
  label text,
  expires_at timestamp not null,
  last_used_at timestamp,
  revoked_at timestamp,
  created_at timestamp not null default now()
);
create index if not exists agent_link_tokens_org_idx on agent_link_tokens (org_id);
`.trim(),
  },
  {
    id: "0015_auto_setup_authorization_serial",
    sql: `
alter table auto_setup_authorizations
  add column if not exists serial_number text;
create index if not exists auto_setup_authorizations_serial_idx on auto_setup_authorizations (org_id, serial_number);
`.trim(),
  },
  {
    id: "0016_starlink_fup_links",
    sql: `
ALTER TABLE router_regulation ADD COLUMN IF NOT EXISTS fup_links jsonb;
ALTER TABLE router_regulation ADD COLUMN IF NOT EXISTS fup_ledger jsonb;
ALTER TABLE router_regulation ADD COLUMN IF NOT EXISTS fup_observation jsonb;
ALTER TABLE router_regulation ADD COLUMN IF NOT EXISTS fup_mode text NOT NULL DEFAULT 'observation';
ALTER TABLE router_regulation ADD COLUMN IF NOT EXISTS fup_runtime jsonb;
`.trim(),
  },
  {
    id: "0017_traffic_history",
    sql: `
create table if not exists router_traffic_samples (
  id uuid primary key default gen_random_uuid(),
  router_id uuid not null references routers(id) on delete cascade,
  bucket timestamp not null,
  measured_at timestamp not null,
  payload jsonb not null
);
create unique index if not exists router_traffic_samples_bucket_idx on router_traffic_samples (router_id, bucket);
create index if not exists router_traffic_samples_measured_idx on router_traffic_samples (router_id, measured_at);
create table if not exists router_traffic_state (
  router_id uuid primary key references routers(id) on delete cascade,
  baseline jsonb,
  graphing jsonb,
  updated_at timestamp not null default now()
);
create table if not exists router_traffic_incidents (
  id uuid primary key default gen_random_uuid(),
  router_id uuid not null references routers(id) on delete cascade,
  link_id text not null,
  kind text not null check (kind in ('fup', 'restriction', 'outage')),
  source text not null check (source in ('safelinkhub', 'mikrotik', 'starlink')),
  certainty text not null check (certainty in ('confirmed', 'suspected')),
  evidence text not null,
  started_at timestamp not null,
  ended_at timestamp,
  recorded_by uuid references users(id) on delete set null,
  created_at timestamp not null default now(),
  check (ended_at is null or ended_at >= started_at)
);
create index if not exists router_traffic_incidents_router_idx on router_traffic_incidents (router_id, started_at);
`.trim(),
  },
  { id: "0018_org_telegram", sql: `
create table if not exists org_telegram_settings (
  org_id uuid primary key references organizations(id) on delete cascade,
  bot_id text not null unique,
  bot_name text not null,
  bot_username text not null,
  token_encrypted text not null,
  revision uuid not null default gen_random_uuid(),
  pending jsonb,
  chat_id text,
  chat_label text,
  tested_at timestamp,
  enabled boolean not null default false,
  preferences jsonb not null default '{}',
  router_ids jsonb not null default '[]',
  activated_at timestamp,
  last_call_at timestamp,
  last_processed_at timestamp,
  last_error text,
  updated_at timestamp not null default now()
);
create table if not exists org_telegram_deliveries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  revision uuid not null,
  router_id uuid not null references routers(id) on delete cascade,
  event_key text not null,
  text text not null,
  status text not null default 'pending',
  attempts integer not null default 0,
  next_attempt_at timestamp not null default now(),
  last_error text,
  created_at timestamp not null default now(),
  sent_at timestamp,
  unique (org_id, event_key)
);
create index if not exists org_telegram_deliveries_pending_idx on org_telegram_deliveries (status, next_attempt_at);
`.trim() },
  { id: "0019_pooled_starlink_fup", sql: `alter table router_regulation add column if not exists fup_pooled boolean not null default false;` },
  { id: "0020_multiwan_premium", sql: `
create table if not exists router_multiwan_licenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  router_id uuid not null references routers(id) on delete cascade,
  purchased_by uuid references users(id) on delete set null,
  amount_fcfa integer not null check (amount_fcfa > 0),
  payment_source text not null check (payment_source in ('wallet', 'safecoin')),
  sc_cents integer,
  rate_fcfa_per_sc integer,
  payment_reference text not null unique,
  config jsonb,
  generated_at timestamp,
  purchased_at timestamp not null default now(),
  unique (org_id, router_id)
);
`.trim() },
  { id: "0021_fup_ticket_policy", sql: `alter table router_regulation add column if not exists fup_ticket_policy jsonb;
alter table router_regulation add column if not exists fup_ticket_state jsonb;` },
  // Passerelle de paiement par commande portail (GeniusPay par défaut, CinetPay
  // pour MTN/Moov en API directe). Miroir : scripts/add-portal-order-provider.sql.
  { id: "0022_portal_order_provider", sql: `alter table portal_orders add column if not exists provider text not null default 'genius_pay';` },
  // Inventaire du conteneur MikHmon relevé à chaque synchro : sert à connaître
  // la répartition v3/v7 du parc sans interroger les routeurs en direct.
  // Miroir : scripts/add-mikhmon-container-inventory.sql.
  { id: "0023_mikhmon_container_inventory", sql: `alter table routers add column if not exists mikhmon_image text;
alter table routers add column if not exists mikhmon_root_dir text;
alter table routers add column if not exists mikhmon_container_running boolean;
alter table routers add column if not exists mikhmon_seen_at timestamp;` },
  // Marque qu'un routeur a reçu l'ouverture de l'accès LOCAL MikHmon (dst-nat
  // 8087 + accepts walled-garden). La synchro réconcilie une seule fois par
  // routeur sur ce drapeau. Miroir : scripts/add-mikhmon-local-access.sql.
  { id: "0024_mikhmon_local_access", sql: `alter table routers add column if not exists mikhmon_local_access_at timestamp;` },
  // Ré-arme la réconciliation de l'accès local : la 1re version ne couvrait pas
  // le client CONNECTÉ (il manquait le dst-nat pre-hotspot). On remet le drapeau
  // à null pour que la synchro repasse UNE fois sur tout le parc avec le correctif
  // complet. Idempotent (rejoué = re-null, sans effet). Miroir : scripts/rearm-mikhmon-local-access.sql.
  { id: "0025_rearm_mikhmon_local_access", sql: `update routers set mikhmon_local_access_at = null;` },
  // Version d'habillage MikHmon déposée+servie (après redémarrage conteneur).
  // Colonne null = jamais appliquée → la synchro dépose + redémarre une fois.
  // Miroir : scripts/add-mikhmon-ui-version.sql.
  { id: "0026_mikhmon_ui_version", sql: `alter table routers add column if not exists mikhmon_ui_version text;` },
  // Bandeau/image de fond personnalisable par org pour les portails « package »
  // (data URL base64 plafonnée), injectée dans {{PORTAL_BANNER_HTML}} au rendu.
  // Miroir : scripts/add-captive-template-package-background.sql.
  { id: "0027_captive_template_package_background", sql: `alter table captive_templates add column if not exists package_background_image text;` },
  // Sites (agences/succursales) : regroupement de routeurs à l'intérieur d'une
  // org. Fondation de l'offre entreprise. code unique par org (index partiel
  // inutile : un site n'a pas de doublon légitime). Miroir : scripts/create-sites.sql.
  { id: "0028_sites", sql: `
create table if not exists sites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  code text not null,
  location_commune text,
  location_country text,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  active boolean not null default true,
  created_at timestamp not null default now()
);
create unique index if not exists sites_org_code_idx on sites (org_id, code);
create index if not exists sites_org_created_idx on sites (org_id, created_at);
`.trim() },
  // Rattache un routeur à un site (nullable : « non rangé » reste valide). set
  // null à la suppression du site → jamais d'orphelin. Miroir : scripts/add-routers-site-id.sql.
  { id: "0029_routers_site_id", sql: `alter table routers add column if not exists site_id uuid references sites(id) on delete set null;` },
  // RBAC par site : restreint un membre à certains sites. Aucune ligne pour un
  // membre = non restreint. Miroir : scripts/create-site-members.sql.
  { id: "0030_site_members", sql: `
create table if not exists site_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  site_id uuid not null references sites(id) on delete cascade,
  created_at timestamp not null default now()
);
create unique index if not exists site_members_user_site_idx on site_members (user_id, site_id);
create index if not exists site_members_org_user_idx on site_members (org_id, user_id);
`.trim() },
  // « Appareils par code » : shared-users appliqué aux profils vendables.
  // Miroir : scripts/add-devices-per-voucher.sql.
  { id: "0031_devices_per_voucher", sql: `alter table organizations add column if not exists devices_per_voucher integer not null default 1;` },
  { id: "0032_portal_flow_version", sql: `alter table routers add column if not exists portal_flow_version text;` },
  // Espace « compte » (identifiant + mot de passe) du portail « package »,
  // affiché à côté du formulaire code d'accès, + son titre personnalisable.
  // Injectés dans {{ACCOUNT_LOGIN_HTML}} au rendu. Miroir : scripts/add-captive-template-account-login.sql.
  { id: "0033_captive_template_account_login", sql: `
alter table captive_templates
  add column if not exists package_account_login boolean not null default false,
  add column if not exists package_account_login_title text;
`.trim() },
  // Clé GeniusPay v4 (application dash.geniuspay.ci) par org : ouvre l'app
  // Orange/MTN/Moov au portail. Miroir : scripts/add-payment-gateway-v4-key.sql.
  { id: "0034_payment_gateway_v4_key", sql: `alter table payment_gateways add column if not exists api_key_v4_encrypted text;` },
  // Secret du webhook GeniusPay v4 par org (confirmation instantanée des
  // paiements Orange/MTN/Moov). Miroir : scripts/add-payment-gateway-v4-webhook-secret.sql.
  { id: "0035_payment_gateway_v4_webhook_secret", sql: `alter table payment_gateways add column if not exists webhook_secret_v4_encrypted text;` },
  // Retrait des gains (GeniusPay Payouts) : clé pk_payout_ par org + historique.
  // Miroir : scripts/add-org-payouts.sql.
  { id: "0036_org_payouts", sql: `
alter table payment_gateways add column if not exists payout_key_encrypted text;
create table if not exists org_payouts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  amount_fcfa integer not null,
  fee_fcfa integer,
  phone text not null,
  operator text not null,
  beneficiary_name text,
  status text not null default 'submitting',
  provider_payout_id text,
  failure_reason text,
  requested_by uuid references users(id) on delete set null,
  created_at timestamp not null default now(),
  updated_at timestamp not null default now(),
  completed_at timestamp
);
create index if not exists org_payouts_org_created_idx on org_payouts (org_id, created_at);
`.trim() },
  // Flux de retrait robuste : score antifraude, MFA, approbation, réserve,
  // journal. Miroir : scripts/add-payout-flow.sql.
  { id: "0037_payout_flow", sql: `
alter table org_payouts
  add column if not exists risk_score integer,
  add column if not exists risk_reasons jsonb,
  add column if not exists mfa_verified_at timestamp,
  add column if not exists decided_by uuid references users(id) on delete set null,
  add column if not exists decided_at timestamp,
  add column if not exists release_at timestamp;
create index if not exists org_payouts_status_release_idx on org_payouts (status, release_at);
create table if not exists payout_events (
  id uuid primary key default gen_random_uuid(),
  payout_id uuid not null references org_payouts(id) on delete cascade,
  org_id uuid not null references organizations(id) on delete cascade,
  actor_user_id uuid references users(id) on delete set null,
  event text not null,
  detail jsonb,
  created_at timestamp not null default now()
);
create index if not exists payout_events_payout_idx on payout_events (payout_id, created_at);
`.trim() },
  // Opt-in : ventes portail v4 versées au wallet payout. Miroir : scripts/add-sales-to-payout.sql.
  { id: "0038_sales_to_payout_wallet", sql: `
alter table payment_gateways add column if not exists sales_to_payout_wallet boolean not null default false;
`.trim() },
  // Retraits multi-fournisseurs / multi-pays. Miroir : scripts/add-payout-destination.sql.
  { id: "0039_payout_destination", sql: `
alter table org_payouts
  add column if not exists provider text not null default 'genius_pay',
  add column if not exists country_code text not null default 'CI',
  add column if not exists currency text not null default 'XOF';
`.trim() },
  // Recharge du portefeuille SafeLinkHub depuis les gains. Miroir : scripts/add-payout-purpose.sql.
  { id: "0040_payout_purpose", sql: `
alter table org_payouts add column if not exists purpose text not null default 'withdrawal';
`.trim() },
  // Passerelle de paiement par zone (routeur). Miroir : scripts/add-router-portal-gateway.sql.
  { id: "0041_router_portal_gateway", sql: `
alter table routers add column if not exists portal_gateway text;
`.trim() },
  // Paramètres → Notifications (alertes × canaux). Miroir : scripts/add-notification-prefs.sql.
  { id: "0042_notification_prefs", sql: `
alter table organizations add column if not exists notification_prefs jsonb;
`.trim() },
  // Lots de tickets façon MikHmon. Miroir : scripts/add-voucher-batch-code.sql.
  { id: "0043_voucher_batch_code", sql: `
alter table vouchers add column if not exists batch_code text;
create index if not exists vouchers_org_batch_idx on vouchers (org_id, batch_code);
`.trim() },
  // SSID réel par routeur, pour les tickets. Miroir : scripts/add-router-wifi-ssid.sql.
  { id: "0044_router_wifi_ssid", sql: `
alter table routers add column if not exists wifi_ssid text;
`.trim() },
  // Sessions révocables. Miroir : scripts/add-sessions-valid-from.sql.
  { id: "0045_sessions_valid_from", sql: `
alter table users add column if not exists sessions_valid_from timestamp;
`.trim() },
  // Appareils par code, par routeur et forfait. Miroir : scripts/add-router-devices-per-profile.sql.
  { id: "0046_router_devices_per_profile", sql: `
alter table routers add column if not exists devices_per_profile jsonb;
`.trim() },
  // Fermeture des accès distants à leur date de fin : les accès DÉJÀ expirés
  // reçoivent 7 jours pour être prolongés avant la première fermeture (décision
  // du 16/12/2026). Jouée une seule fois. Miroir : scripts/grace-remote-access-expiry.sql.
  { id: "0047_remote_access_expiry_grace", sql: `
update router_port_forwards set expires_at = now() + interval '7 days'
where status = 'active' and expires_at < now();
`.trim() },
  // Rappel par e-mail 7 jours avant la fermeture d'un accès distant.
  // Miroir : scripts/add-remote-access-expiry-notice.sql.
  { id: "0048_remote_access_expiry_notice", sql: `
alter table router_port_forwards add column if not exists expiry_notified_at timestamp;
`.trim() },
  // Identifiants WinBox du compte admin, chiffrés : mot de passe d'usine
  // (étiquette) et celui posé à la fin de l'auto-setup.
  // Miroir : scripts/add-router-winbox-credentials.sql.
  { id: "0049_router_winbox_credentials", sql: `
alter table routers add column if not exists factory_password_encrypted text;
alter table routers add column if not exists admin_password_encrypted text;
alter table routers add column if not exists admin_password_changed_at timestamp;
`.trim() },
  // Ventes du journal MikHmon par zone et par jour, pour le point des revenus.
  // Miroir : scripts/create-mikhmon-daily-sales.sql.
  { id: "0050_mikhmon_daily_sales", sql: `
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
`.trim() },
  // Pourquoi un routeur joignable reste hors ligne : série rattachée ailleurs.
  // Miroir : scripts/add-router-serial-blocked.sql.
  { id: "0051_router_serial_blocked", sql: `
alter table routers add column if not exists serial_blocked text;
`.trim() },
  // Mémoire de Noura, par utilisateur, 90 jours.
  // Miroir : scripts/create-agent-exchanges.sql.
  { id: "0052_agent_exchanges", sql: `
create table if not exists agent_exchanges (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  question text not null,
  answer text not null,
  created_at timestamp not null default now()
);
create index if not exists agent_exchanges_user_created_at_idx on agent_exchanges (user_id, org_id, created_at);
`.trim() },
  { id: "0053_agent_exchanges_durable", sql: `
alter table agent_exchanges add column if not exists durable boolean not null default false;
`.trim() },
  // Bulle Noura sur le portail captif : partout, désactivable zone par zone.
  // Miroir : scripts/add-router-portal-noura.sql.
  { id: "0054_router_portal_noura", sql: `
alter table routers add column if not exists portal_noura boolean not null default true;
`.trim() },
  // Adresse MikHmon choisie avant de payer, pour l'ouverture automatique.
  // Miroir : scripts/add-remote-access-activation.sql.
  { id: "0055_remote_access_activation", sql: `
alter table remote_access_authorizations add column if not exists activation jsonb;
`.trim() },
  // Veille de Noura : suivi par routeur et incidents.
  // Miroir : scripts/create-noura-incidents.sql.
  { id: "0056_noura_incidents", sql: `
create table if not exists noura_suivi (
  router_id uuid primary key references routers(id) on delete cascade,
  etat jsonb not null
);
create table if not exists noura_incidents (
  id uuid primary key default gen_random_uuid(),
  router_id uuid not null references routers(id) on delete cascade,
  kind text not null,
  measures jsonb not null,
  advice jsonb,
  attempts integer not null default 0,
  claimed_at timestamp,
  fix text,
  fixed_at timestamp,
  opened_at timestamp not null default now(),
  last_seen_at timestamp not null default now(),
  closed_at timestamp
);
create unique index if not exists noura_incidents_open_idx on noura_incidents (router_id, kind) where closed_at is null;
create index if not exists noura_incidents_kind_idx on noura_incidents (kind, closed_at);
`.trim() },
  // Fournisseur internet choisi dans l'auto-setup (Canalbox, Starlink…).
  { id: "0057_router_internet_provider", sql: `
alter table routers add column if not exists internet_provider text;
`.trim() },
  // Auto-setup qui part seul après l'accord ou le paiement.
  // Miroir : scripts/add-autosetup-requests.sql.
  { id: "0058_autosetup_requests", sql: `
alter table routers add column if not exists setup_draft text;
alter table auto_setup_authorizations add column if not exists setup_request text;
alter table auto_setup_authorizations add column if not exists install_status text;
alter table auto_setup_authorizations add column if not exists install_error text;
alter table auto_setup_authorizations add column if not exists install_attempts integer not null default 0;
alter table auto_setup_authorizations add column if not exists install_next_at timestamp;
alter table auto_setup_authorizations add column if not exists install_job_id uuid;
create index if not exists auto_setup_authorizations_install_idx on auto_setup_authorizations (install_next_at) where install_status in ('queued', 'waiting_router', 'starting', 'installing', 'dualwan');
`.trim() },
  // Offres de l'auto-setup : prix modifiables. Miroir : scripts/add-autosetup-offers.sql.
  { id: "0059_autosetup_offers", sql: `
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
`.trim() },
  // Reprise des forfaits MikHmon : routeurs existants à null (rien d'automatique),
  // nouveaux routeurs à []. Miroir : scripts/add-router-hotspot-plans-seen.sql.
  { id: "0060_router_hotspot_plans_seen", sql: `
alter table routers add column if not exists hotspot_plans_seen jsonb;
alter table routers alter column hotspot_plans_seen set default '[]'::jsonb;
`.trim() },
  // Demandes de tickets envoyées au responsable depuis le portail captif.
  // Miroir : scripts/create-ticket-requests.sql.
  { id: "0061_ticket_requests", sql: `
create table if not exists ticket_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  router_id uuid not null references routers(id) on delete cascade,
  mac text not null,
  typed_code text,
  message text not null,
  phone text,
  status text not null default 'open',
  code text,
  decided_by uuid references users(id) on delete set null,
  decided_at timestamp,
  created_at timestamp not null default now()
);
create index if not exists ticket_requests_org_idx on ticket_requests (org_id, status, created_at);
create index if not exists ticket_requests_phone_idx on ticket_requests (router_id, mac, status);
`.trim() },
  // Suivi des demandes de tickets par n8n. Miroir : scripts/add-ticket-requests-followup.sql.
  { id: "0062_ticket_requests_followup", sql: `
alter table ticket_requests add column if not exists step integer not null default 0;
alter table ticket_requests add column if not exists attempts integer not null default 0;
alter table ticket_requests add column if not exists client_notified_at timestamp;
`.trim() },
  // Carnet ticket ↔ téléphone, et ticket probable d'une demande.
  // Miroir : scripts/create-ticket-devices.sql.
  { id: "0063_ticket_devices", sql: `
create table if not exists ticket_devices (
  router_id uuid not null references routers(id) on delete cascade,
  mac text not null,
  code text not null,
  name text,
  first_seen_at timestamp not null default now(),
  last_seen_at timestamp not null default now(),
  primary key (router_id, mac, code)
);
create index if not exists ticket_devices_code_idx on ticket_devices (router_id, code);
create index if not exists ticket_devices_name_idx on ticket_devices (router_id, name);
create index if not exists ticket_devices_seen_idx on ticket_devices (last_seen_at);
alter table ticket_requests add column if not exists device text;
alter table ticket_requests add column if not exists suggested_code text;
alter table ticket_requests add column if not exists matched_at timestamp;
`.trim() },
  // Ticket lié à un numéro et à un code secret. Miroir : scripts/create-ticket-protections.sql.
  { id: "0064_ticket_protections", sql: `
create table if not exists ticket_protections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  router_id uuid not null references routers(id) on delete cascade,
  code text not null,
  phone text not null,
  secret_hash text not null,
  sms_hash text,
  sms_expires_at timestamp,
  created_at timestamp not null default now()
);
create unique index if not exists ticket_protections_router_code_idx on ticket_protections (router_id, code);
create index if not exists ticket_protections_org_phone_idx on ticket_protections (org_id, phone);
`.trim() },
  // Commission de la plateforme sur les retraits. Miroir : scripts/add-payout-commission.sql.
  { id: "0065_payout_commission", sql: `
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
`.trim() },
  // Taux de commission sur une période. Miroir : scripts/add-payout-commission-period.sql.
  { id: "0066_payout_commission_period", sql: `
alter table payout_settings add column if not exists period_bps integer check (period_bps between 0 and 2000);
alter table payout_settings add column if not exists period_from date;
alter table payout_settings add column if not exists period_to date;
alter table payout_settings drop constraint if exists payout_settings_period_check;
alter table payout_settings add constraint payout_settings_period_check check (
  (period_bps is null and period_from is null and period_to is null)
  or (period_bps is not null and period_from is not null and period_to is not null and period_to >= period_from)
);
`.trim() },
  // Fiche client du portail (prénom/nom/email) saisie à la 1re commande d'un
  // numéro, reliée aux commandes par (org_id, phone). Miroir : scripts/add-portal-customers.sql.
  { id: "0067_portal_customers", sql: `
create table if not exists portal_customers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  phone text not null,
  first_name text not null,
  last_name text not null,
  email text not null,
  created_at timestamp not null default now(),
  updated_at timestamp not null default now(),
  unique (org_id, phone)
);
`.trim() },
];
