import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  numeric,
  bigint,
  date,
  jsonb,
  primaryKey,
  uniqueIndex,
  index,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type { ContentCategoryKey } from "@/lib/mikrotik/content-filter";
import type { RouterDevices } from "@/lib/org/devices-rules";

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // Flips true the first time ANY router for this org completes the
  // auto-setup wizard — tracked at the org level (not just on the router
  // row) so the free trial can't be re-claimed by deleting and re-adding a
  // router. See lib/billing/auto-setup-pricing.ts.
  freeRouterSetupUsed: boolean("free_router_setup_used").notNull().default(false),
  // One-off, time-boxed exception granted to a specific org (e.g. a
  // second free router for a year) — distinct from the superadmin role
  // (lib/auth/session.ts), which is permanent and tied to a user account
  // rather than one org. Null means no bonus credit. Deleting and
  // re-adding a router doesn't burn it, same as the regular free-trial
  // flag above — it's date-bound, not a one-time-use flag.
  bonusFreeRouterUntil: timestamp("bonus_free_router_until"),
  // Compte revendeur (voir lib/billing/reseller.ts). "user" par défaut :
  // les comptes créés avant cette fonctionnalité restent des comptes simples.
  //
  // resellerActivatedAt reste NULL tant que les 40 000 XOF du pack ne sont pas
  // encaissés. C'est cette colonne — et non accountType — qui conditionne la
  // remise : demander le statut à l'inscription ne suffit jamais à l'obtenir.
  accountType: text("account_type").notNull().default("user"),
  resellerActivatedAt: timestamp("reseller_activated_at"),
  resellerExpiresAt: timestamp("reseller_expires_at"),
  /** Installations déjà posées au tarif remisé sur le pack en cours. */
  resellerQuotaUsed: integer("reseller_quota_used").notNull().default(0),

  // « Appareils par code » : connexions simultanées autorisées pour un même code
  // voucher (= shared-users du profil hotspot). 1 = anti-partage (défaut
  // historique). Appliqué à TOUS les profils vendables à l'auto-setup / à la
  // création à la demande, et poussé sur le parc par le bouton « Appliquer à mes
  // routeurs ». default / slh-paiement / ILLIMITE restent à 1. Cf.
  // voucher-profiles.ts (sharedUsers) et devices-per-voucher-actions.ts.
  devicesPerVoucher: integer("devices_per_voucher").notNull().default(1),

  // Superadmin-controlled VPN billing override for the SaaS org. "default"
  // keeps the normal trial/wallet behavior, "free_until" and "unlimited"
  // grant free direct-access VPN, and "paid" forces wallet billing even if
  // the default trial would still be active.
  vpnQuotaMode: text("vpn_quota_mode").notNull().default("default"),
  vpnQuotaExpiresAt: timestamp("vpn_quota_expires_at"),
  // Walled-garden : hôtes de paiement que l'admin a EXPLICITEMENT décochés dans
  // Paramètres → Walled-garden. Tableau JSON de dst-host (motifs du catalogue,
  // ex. "wave.com", "*.paystack.com"). Vide = tous installés (comportement
  // historique, rétro-compatible). L'app SafeLinkHub n'y figure jamais : elle
  // est toujours déployée. Lu par les 3 chemins d'install (script bootstrap,
  // sync routeur, assignation de portail) via getOrgWalledGardenDisabledHosts.
  walledGardenDisabledHosts: jsonb("walled_garden_disabled_hosts")
    .$type<string[]>()
    .notNull()
    .default([]),
  // Paramètres → Notifications : alertes × canaux (e-mail/SMS/WhatsApp) + numéro
  // d'alerte. Null = jamais réglé → e-mail seul (normalizeNotificationPrefs).
  notificationPrefs: jsonb("notification_prefs"),
  // Parrainage — code public partagé par cette org pour inviter (suffixe du
  // lien /auth/register?ref=…). Nullable : les orgs créées avant la
  // fonctionnalité n'en ont pas, il est frappé à la demande le jour où
  // l'utilisateur ouvre sa carte de parrainage (ensureReferralCode).
  referralCode: text("referral_code").unique(),
  // L'org QUI A PARRAINÉ celle-ci, figée à l'inscription. ON DELETE SET NULL :
  // la disparition du parrain ne doit pas supprimer le filleul en cascade.
  referredByOrgId: uuid("referred_by_org_id").references(
    (): AnyPgColumn => organizations.id,
    { onDelete: "set null" },
  ),
});

/**
 * Une prime de parrainage VERSÉE, une ligne par (filleul, étape).
 *
 * Pourquoi une table alors que le grand livre Safecoin porte déjà l'écriture :
 * l'unicité `(referred_org_id, event)` est ce qui garantit AU NIVEAU DE LA BASE
 * qu'une étape n'est primée qu'une fois — deux auto-setups concurrents du même
 * filleul ne peuvent pas créditer deux fois le parrain. La clé d'idempotence du
 * grand livre offre la même garantie sur l'écriture comptable ; les deux se
 * couvrent mutuellement. Elle sert aussi de source d'affichage à la carte
 * « Parrainage » (qui j'ai parrainé, ce que ça m'a rapporté) sans avoir à
 * filtrer tout le grand livre.
 */
export const referralRewards = pgTable(
  "referral_rewards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    referrerOrgId: uuid("referrer_org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    referredOrgId: uuid("referred_org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    // signup | auto_setup | vpn_yearly
    event: text("event").notNull(),
    amountScCents: integer("amount_sc_cents").notNull(),
    // Écriture correspondante au grand livre (traçabilité comptable).
    ledgerEntryId: uuid("ledger_entry_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("referral_rewards_referred_event_key").on(t.referredOrgId, t.event),
    index("referral_rewards_referrer_idx").on(t.referrerOrgId),
  ],
);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("admin"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // TOTP secret, AES-256-GCM encrypted at rest with the same AUTH_SECRET-
  // derived key used for router credentials (lib/mikrotik/crypto.ts) — null
  // until enrollment is confirmed with a valid code (see lib/auth/mfa.ts).
  mfaSecretEncrypted: text("mfa_secret_encrypted"),
  mfaEnabled: boolean("mfa_enabled").notNull().default(false),
  // JSON array of bcrypt hashes, one per unused recovery code. Each is
  // removed from the array the moment it's redeemed (single use).
  mfaBackupCodesHash: text("mfa_backup_codes_hash"),
  // Contact info collected at registration (see lib/intl/countries.ts for
  // the country/dial-code list). Nullable only because accounts created
  // before this field existed have no value — the register form requires
  // it for new sign-ups.
  // Email verification / account activation. Existing accounts predate this
  // feature and are backfilled to true by the migration so they're never
  // locked out; new sign-ups start false and must click the activation link
  // (lib/auth/tokens.ts + email.ts) before login is granted. The token is
  // stored SHA-256-hashed, same pattern as the router install tokens above.
  emailVerified: boolean("email_verified").notNull().default(false),
  activationTokenHash: text("activation_token_hash"),
  activationTokenExpiresAt: timestamp("activation_token_expires_at"),
  // "Mot de passe oublié" flow — a short-lived (1 h) single-use token, again
  // stored only as its SHA-256 hash. Cleared the moment it's redeemed.
  passwordResetTokenHash: text("password_reset_token_hash"),
  passwordResetTokenExpiresAt: timestamp("password_reset_token_expires_at"),
  // Toute session émise avant cette date est refusée (lib/auth/session.ts) :
  // c'est ce qui déconnecte un intrus quand on change de mot de passe.
  sessionsValidFrom: timestamp("sessions_valid_from"),
  country: text("country"),
  phoneDialCode: text("phone_dial_code"),
  phone: text("phone"),
  // Null means "same as phone" — resolved at read time, not defaulted at
  // write time, so changing the phone number later doesn't silently
  // overwrite a WhatsApp/Telegram number the user deliberately customized.
  whatsapp: text("whatsapp"),
  telegram: text("telegram"),
});

// Every login attempt (success or failure), kept just long enough to
// compute the rate-limit windows in lib/auth/rate-limit.ts. Not a full
// audit log — rows older than the longest window are pruned on insert.
export const loginAttempts = pgTable("login_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  ipAddress: text("ip_address").notNull(),
  success: boolean("success").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const publicSubmissionAttempts = pgTable(
  "public_submission_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bucket: text("bucket").notNull(),
    ipAddress: text("ip_address").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("public_submission_attempts_bucket_ip_created_at_idx").on(t.bucket, t.ipAddress, t.createdAt)],
);

export const routers = pgTable("routers", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  model: text("model"),
  host: text("host"),
  apiPort: integer("api_port").default(8728),
  username: text("username"),
  passwordEncrypted: text("password_encrypted"),
  status: text("status").notNull().default("offline"),
  lastSyncAt: timestamp("last_sync_at"),
  // Horodatage de la dernière ALERTE « hors ligne » envoyée pour l'épisode
  // courant : posé quand on notifie la chute, remis à null au retour en ligne.
  // Garde anti-doublon (une seule alerte par épisode, robuste aux syncs
  // concurrents et aux redémarrages du process). Voir router-offline-alert.ts.
  offlineAlertedAt: timestamp("offline_alerted_at"),
  uptimeSeconds: integer("uptime_seconds").default(0),
  activeUsers: integer("active_users").default(0),
  cpuLoad: integer("cpu_load").default(0),
  memoryUsage: numeric("memory_usage", { precision: 5, scale: 2 }).default(
    "0",
  ),
  connectionMethod: text("connection_method").notNull().default("direct"),
  tunnelIp: text("tunnel_ip"),
  wgPeerPublicKey: text("wg_peer_public_key"),
  // Relay shard ("s1".."s4") this router's direct-access URLs + port pool are
  // bound to — assigned round-robin once at creation, immutable after. Only
  // takes visible effect once sharding is enabled (RELAY_BASE_DOMAIN set,
  // Phase 3 cutover). See lib/mikrotik/shards.ts + the relay-sharding spec.
  relayShard: text("relay_shard"),
  // Capability read from the physical router during auto-setup. `null` is an
  // older router that has not been detected yet; it is intentionally distinct
  // from `false`, which means RouterOS Container is impossible on this board.
  supportsContainers: boolean("supports_containers"),
  // « Kill-switch » routeur : quand posé, tous les ports d'accès ET le WiFi ont
  // été DÉSACTIVÉS sauf ether1 (le lien WAN/gestion qui garde le tunnel
  // WireGuard vivant, donc le routeur reste joignable pour déverrouiller à
  // distance). Posé par lockRouterPorts / effacé par unlockRouterPorts
  // (actions.ts). lockedInterfaces mémorise EXACTEMENT les interfaces qu'on a
  // coupées, pour que le déverrouillage ne réactive que celles-là — jamais une
  // interface que l'admin avait déjà désactivée avant le verrouillage.
  portsLockedAt: timestamp("ports_locked_at"),
  lockedInterfaces: jsonb("locked_interfaces").$type<string[]>(),
  // Horodatage de la dernière écriture RÉUSSIE de la session MikHmon
  // (« SafeLinkHub ») dans le config.php du conteneur — par l'auto-setup ou le
  // bouton « Reconfigurer la session ». Sert au contrôle Diagnostic : le fichier
  // interne du conteneur n'étant pas énumérable via l'API RouterOS, on s'appuie
  // sur ce flag plutôt que sur une lecture peu fiable. Voir mikhmon-session.ts.
  mikhmonSessionAt: timestamp("mikhmon_session_at"),
  // Mot de passe d'ouverture de MikHmon (compte « mikhmon ») posé par
  // SafeLinkHub à la place du « 1234 » d'usine (hardening.ts), chiffré
  // (encryptSecret). Consultable par le propriétaire dans l'admin du routeur.
  mikhmonAdminPasswordEncrypted: text("mikhmon_admin_password_encrypted"),
  // Compte WinBox « admin », chiffré (encryptSecret) : mot de passe imprimé
  // sur l'étiquette (saisi ou scanné à l'ajout), puis celui choisi à la fin
  // de l'auto-setup. Consultables par le propriétaire, comme MikHmon.
  factoryPasswordEncrypted: text("factory_password_encrypted"),
  adminPasswordEncrypted: text("admin_password_encrypted"),
  adminPasswordChangedAt: timestamp("admin_password_changed_at"),
  // INVENTAIRE DU CONTENEUR MikHmon, relevé à chaque synchro.
  //
  // `reconcileMikhmonAutoUpdate` lisait déjà /container/print toutes les 5 min
  // sur chaque routeur, puis jetait le résultat. On le garde : sans ça, aucune
  // réponse à « combien de routeurs sont encore en MikHmon v3 ? » sans
  // interroger les 59 routeurs en direct — lent, et faux pour ceux hors ligne.
  //
  // `mikhmonImage` est l'image BRUTE (`latif225/mikhmonv3-safelinkhub:latest`,
  // `ghcr.io/iamabdoulatif/mikhmon-v7:prix-corrige`…) : on classe v3/v7 à la
  // LECTURE, pas à l'écriture — une génération future ne demandera pas de
  // migration de données.
  mikhmonImage: text("mikhmon_image"),
  mikhmonRootDir: text("mikhmon_root_dir"),
  mikhmonContainerRunning: boolean("mikhmon_container_running"),
  // Version d'habillage MikHmon réellement DÉPOSÉE + servie sur ce routeur
  // (après redémarrage du conteneur pour servir les fichiers neufs comme la
  // skin). Persisté pour ne déposer+redémarrer qu'UNE fois par version, sans
  // rejouer un redémarrage à chaque déploiement. Voir mikhmon-auto-update.ts.
  mikhmonUiVersion: text("mikhmon_ui_version"),
  // Flux de paiement du portail déjà baqué dans login.html. Persisté pour ne
  // re-pousser le portail (bouton « Payer » direct, sans code SMS) qu'UNE fois
  // par routeur et par version, au fil des synchros. Voir portal-flow-sync.ts.
  portalFlowVersion: text("portal_flow_version"),
  // Null = jamais relevé (routeur jamais synchronisé depuis ce correctif).
  // Distinguer « pas de conteneur » (relevé, image nulle) de « pas encore vu ».
  mikhmonSeenAt: timestamp("mikhmon_seen_at"),
  // Accès LOCAL MikHmon (walled-garden hotspot) réconcilié une fois par routeur
  // par la synchro : non-null = le dst-nat 8087 + les accepts walled-garden ont
  // été posés. Borne le correctif à UN passage (≈7 appels API) au lieu de le
  // rejouer à chaque sync. Voir mikhmon-local-access.ts.
  mikhmonLocalAccessAt: timestamp("mikhmon_local_access_at"),
  // Dernier relevé du journal des ventes MikHmon (voir mikhmon_daily_sales).
  mikhmonSalesReadAt: timestamp("mikhmon_sales_read_at"),
  // Numéro de série rattaché à un AUTRE compte : le tunnel marche, mais la
  // synchro garde le routeur hors ligne. Null dès qu'il repasse en ligne.
  serialBlocked: text("serial_blocked"),
  // Noura visible sur le portail captif de CE routeur (l'exploitant peut la retirer).
  portalNoura: boolean("portal_noura").notNull().default(true),
  installTokenHash: text("install_token_hash"),
  installTokenExpiresAt: timestamp("install_token_expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // True once this specific router has consumed either the org's one free
  // auto-setup trial or a paid auto-setup charge — re-running the wizard
  // on an already-billed router never charges again. See
  // lib/billing/auto-setup-pricing.ts.
  autoSetupBilled: boolean("auto_setup_billed").notNull().default(false),
  // Dernier portail captif installé sur CE routeur (posé par
  // installTemplateOnRouter). Le lien n'existait que sur les bridges suivis —
  // or la plupart des routeurs n'en ont aucun, si bien que le portail installé
  // n'était mémorisé nulle part. Sans lui, une sauvegarde ne sait pas quel
  // portail réinstaller sur un rechange, et celui-ci sert la page RouterOS par
  // défaut. Les fichiers du portail vivant sur la flash (donc hors sauvegarde),
  // cette colonne est le SEUL moyen de le reposer automatiquement.
  captiveTemplateId: uuid("captive_template_id").references(() => captiveTemplates.id, {
    onDelete: "set null",
  }),
  // Operator-chosen names for the RouterOS bridge/hotspot server the
  // auto-setup creates — default to HOTSPOT_BRIDGE_NAME/"hotspot1" (see
  // constants.ts) when null, but letting them be renamed means other code
  // paths that look up this router's live hotspot config (the connection
  // test, captive-template assignment) must read these back rather than
  // assuming the fixed default name.
  hotspotBridgeName: text("hotspot_bridge_name"),
  hotspotServerName: text("hotspot_server_name"),
  /* ── Où se trouve PHYSIQUEMENT cette zone ────────────────────────────────
     Saisi à l'enregistrement du routeur (auto-setup ou liage direct). Le parc
     ne savait situer aucune zone : « SHIA ROAM » ou « MAMBA WIFI » ne dit ni
     la commune ni la rue, alors qu'un technicien qu'on envoie sur site, une
     facture, ou une carte du parc en ont besoin.

     latitude/longitude sont des COLONNES (et pas un objet JSON) parce qu'elles
     seules se filtrent et se trient — « les zones à moins de 5 km », une carte
     du parc. Les quatre lignes d'adresse restent du texte libre ET modifiable :
     le géocodage inverse se trompe régulièrement sur les rues d'Abidjan, et
     l'opérateur doit pouvoir corriger sans que la coordonnée bouge. */
  latitude: numeric("latitude", { precision: 9, scale: 6 }),
  longitude: numeric("longitude", { precision: 9, scale: 6 }),
  locationStreet: text("location_street"),
  locationNeighbourhood: text("location_neighbourhood"),
  locationCommune: text("location_commune"),
  locationCountry: text("location_country"),
  // Site (agence/succursale) auquel ce routeur est rattaché, ou NULL s'il n'est
  // rangé dans aucun. Un routeur est physiquement dans UN seul site → simple FK
  // nullable plutôt qu'une jointure M2M (voir `sites` plus bas). `set null` à la
  // suppression du site : le routeur redevient « non rangé », jamais orphelin.
  siteId: uuid("site_id").references((): AnyPgColumn => sites.id, {
    onDelete: "set null",
  }),
  // Branding du portail captif SCOPÉ AU ROUTEUR, saisi dans l'auto-setup :
  // contact support/paiement + « espaces vendeurs » (vendeurs agréés). Rendu
  // par le portail de CE routeur avec priorité sur le branding du modèle
  // (captiveTemplates.packageSupport*/packageVendors), qui sert de repli.
  // Voir captive-template route + package-files.ts (VENDORS_HTML/SUPPORT).
  portalSupportWhatsapp: text("portal_support_whatsapp"),
  portalSupportPhone: text("portal_support_phone"),
  portalVendors: jsonb("portal_vendors"), // Array of { name, location, phone }
  // Snapshot of the HotspotStackOptions a successful provisionHotspotStack
  // run was last called with (container-setup.ts) — every field the
  // wizard's steps collect (hotspotAddress, hotspotName, dnsName, ssid,
  // voucher profiles, etc.), minus the boolean-flag fields that should
  // always be re-evaluated fresh (reboot). Lets "Continuer l'auto-setup"
  // (config-audit.ts's repair action) replay the exact same run against
  // whatever's missing on the router, without the admin re-typing every
  // field from the original wizard pass.
  // ── Contrôle de consommation du lien montant (WAN) ────────────────────────
  // Type d'uplink de CE routeur : "fibre" | "starlink" | "autre" (null =
  // inconnu). Sert à savoir d'où vient la connexion de l'organisation et à
  // adapter le suivi (un Starlink facturé au volume a besoin d'un quota, une
  // fibre rarement). Voir lib/mikrotik/link-usage.ts.
  linkType: text("link_type"),
  // Fournisseur choisi à l'étape 3 de l'auto-setup (voir internet-providers.ts ;
  // null = jamais demandé). Il fixe linkType.
  internetProvider: text("internet_provider"),
  // Quota mensuel total du lien, en Mo (null = illimité). Jour de remise à zéro
  // du cycle (1-28). Débit de bridage appliqué quand le quota est atteint, en
  // kbit/s (null = alerte seule, sans brider).
  wanQuotaMb: integer("wan_quota_mb"),
  billingCycleDay: integer("billing_cycle_day").notNull().default(1),
  wanThrottleKbps: integer("wan_throttle_kbps"),
  // Accumulateur persistant (voir link-usage.ts) : octets consommés depuis le
  // début du cycle, dernier relevé BRUT du compteur d'interface (rx+tx, pour
  // calculer l'écart et détecter un reboot), et début du cycle courant.
  wanUsedBytes: bigint("wan_used_bytes", { mode: "number" }).notNull().default(0),
  wanLastRaw: bigint("wan_last_raw", { mode: "number" }).notNull().default(0),
  wanCycleStartedAt: timestamp("wan_cycle_started_at"),
  // Dédup de l'alerte « quota bientôt atteint » (une par cycle) et horodatage
  // du bridage actuellement appliqué (null = pas de file de bridage posée).
  wanQuotaAlertedAt: timestamp("wan_quota_alerted_at"),
  wanThrottledAt: timestamp("wan_throttled_at"),
  lastAutoSetupConfig: jsonb("last_auto_setup_config"),
  // Réglages de l'étape 3 en cours de saisie, chiffrés (compte du portail) : la
  // saisie survit au navigateur et à l'appareil. Effacé après une installation réussie.
  setupDraft: text("setup_draft"),
  // Nom du WiFi lu sur le routeur (configuration.ssid), imprimé sur les
  // tickets. Séparé de lastAutoSetupConfig : celui-ci est REJOUÉ par
  // « Continuer l'auto-setup », on n'y écrit pas une simple lecture.
  wifiSsid: text("wifi_ssid"),
  // Quota VPN SCOPÉ AU ROUTEUR — surcharge celui de l'organisation. null = ce
  // routeur SUIT l'org (comportement historique). Une organisation peut avoir
  // plusieurs zones et n'en offrir qu'une : sans cette surcharge, offrir un
  // mois à un routeur l'offrait à tout le parc du compte. Mêmes valeurs que
  // organizations.vpn_quota_mode ("free_until" | "unlimited" | "paid").
  vpnQuotaMode: text("vpn_quota_mode"),
  vpnQuotaExpiresAt: timestamp("vpn_quota_expires_at"),
  // Dernier réglage de filtrage de contenu VOULU sur ce routeur (catégories +
  // options). La VÉRITÉ reste le routeur — readContentFilterState lit les
  // commentaires réellement posés — mais elle n'est lisible que si le routeur
  // répond. Ce mémo sert quand il est hors ligne (l'écran rouvre sur le bon
  // réglage au lieu du défaut) et pour les options (mots-clés, forçage DNS,
  // listes publiques), qui ne laissent pas de trace attribuable sur le
  // routeur. Voir lib/mikrotik/content-filter-actions.ts.
  contentFilter: jsonb("content_filter").$type<{
    categories: ContentCategoryKey[];
    keywords: boolean;
    forceDns: boolean;
    adlist: boolean;
    updatedAt: string;
  }>(),
  // Dernier réglage du GARDE-FOU QUOTA autonome VOULU sur ce routeur (quota
  // WAN + débit de bride + interface + période). Le garde-fou vit SUR le
  // routeur (script + scheduler + file) et se déclenche même si la plateforme
  // est hors ligne ; ce mémo est le repli quand le routeur ne répond pas
  // (l'écran rouvre sur le bon réglage) et la référence du pourcentage
  // consommé. Voir lib/mikrotik/quota-guard-actions.ts.
  // Dernière relance AUTOMATIQUE du serveur hotspot par la veille du portail
  // (hotspot-portal-watch.ts). Débounce : une relance au plus toutes les six
  // heures, sinon un routeur où personne n'achète de ticket pendant une nuit
  // (portail affiché, aucun formulaire) se ferait relancer à chaque sync.
  portalRepairedAt: timestamp("portal_repaired_at"),
  quotaGuard: jsonb("quota_guard").$type<{
    wanInterface: string;
    capMb: number;
    throttleKbps: number;
    intervalMinutes: number;
    updatedAt: string;
  }>(),
  // Passerelle de paiement du portail de CETTE zone : "genius_pay" | "saspay" |
  // "sebpay" | "feexpay" | "paydunya", null = automatique (SasPay si activé, sinon GeniusPay,
  // sinon SebPay, FeexPay, PayDunya). Voir
  // lib/portal/router-gateway.ts.
  portalGateway: text("portal_gateway"),
  // « Appareils par code » propre à CE routeur : profil hotspot → nombre, « * » =
  // tous ses forfaits. null = il suit organizations.devicesPerVoucher. Voir
  // lib/org/devices-rules.ts.
  devicesPerProfile: jsonb("devices_per_profile").$type<RouterDevices>(),
  // Noms des forfaits MikHmon déjà lus sur ce routeur. null = routeur d'avant la
  // reprise automatique (rien n'est ajouté sans demande). Voir
  // lib/mikrotik/hotspot-profile-import.ts.
  hotspotPlansSeen: jsonb("hotspot_plans_seen").$type<string[]>().default([]),
});

// Verrou anti-abus de l'auto-setup : le numéro de série RouterOS d'un MikroTik
// est enregistré au 1er auto-setup réussi. Un MikroTik (par SN) ne peut être
// auto-configuré qu'UNE fois — un second essai sur le même SN depuis un autre
// routeur/org est refusé, sauf réinitialisation par un superadmin (releasedAt).
// Voir lib/mikrotik/router-serial-lock.ts.
/**
 * Invitation d'une personne à REJOINDRE une organisation existante, avec son
 * rôle. Distincte du parrainage (`referral*`), qui amène une NOUVELLE
 * organisation : ici on partage un compte, on n'en crée pas un autre.
 *
 * Le jeton n'est stocké que haché (sha256), comme les jetons d'installation et
 * d'activation : une fuite de la base ne doit pas livrer d'invitations
 * utilisables.
 */
export const orgInvitations = pgTable(
  "org_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    // admin | editor | sales_agent | viewer — jamais "superadmin" : il se pose
    // en base, il ne s'invite pas (voir lib/auth/roles.ts).
    role: text("role").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    acceptedAt: timestamp("accepted_at"),
    revokedAt: timestamp("revoked_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("org_invitations_org_idx").on(t.orgId),
    index("org_invitations_token_idx").on(t.tokenHash),
  ],
);

/**
 * Demande de transfert d'un MikroTik vers une AUTRE organisation.
 *
 * Le propriétaire demande, le superadmin tranche — même modèle que les
 * déblocages de numéro de série. Un transfert casse le tunnel, déplace le
 * verrou de série et change qui paie : ce n'est pas un bouton en libre-service.
 *
 * L'historique commercial NE SUIT PAS le routeur (ventes, commandes du portail,
 * tickets déjà vendus restent à l'organisation qui les a encaissés) — sinon le
 * chiffre d'affaires passé de deux comptes changerait rétroactivement.
 */
export const routerTransferRequests = pgTable(
  "router_transfer_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    routerId: uuid("router_id")
      .notNull()
      .references(() => routers.id, { onDelete: "cascade" }),
    fromOrgId: uuid("from_org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /* Numéro de série RELEVÉ SUR L'APPAREIL par le demandeur, et confronté à
       celui que le SaaS connaît déjà (router_serial_locks). Le saisir prouve
       qu'on a l'appareil sous les yeux : sans lui, un membre pourrait demander
       le transfert d'un routeur installé chez un client, à distance. */
    serialNumber: text("serial_number").notNull(),
    // Cible désignée par courriel : l'organisation d'arrivée est résolue à la
    // DÉCISION, pas à la demande — le compte peut être créé entre-temps.
    toEmail: text("to_email").notNull(),
    toOrgId: uuid("to_org_id").references(() => organizations.id, { onDelete: "set null" }),
    reason: text("reason"),
    // pending | approved | rejected | cancelled
    status: text("status").notNull().default("pending"),
    adminNote: text("admin_note"),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("router_transfer_requests_status_idx").on(t.status),
    index("router_transfer_requests_router_idx").on(t.routerId),
  ],
);

export const routerSerialLocks = pgTable("router_serial_locks", {
  id: uuid("id").primaryKey().defaultRandom(),
  serialNumber: text("serial_number").notNull().unique(),
  routerId: uuid("router_id").references(() => routers.id, { onDelete: "set null" }),
  orgId: uuid("org_id").references(() => organizations.id, { onDelete: "set null" }),
  lockedAt: timestamp("locked_at").defaultNow().notNull(),
  // Non-null = déverrouillé par un superadmin (routeur revendu, reset légitime) ;
  // le SN redevient alors ré-utilisable pour un nouvel auto-setup.
  releasedAt: timestamp("released_at"),
  releasedBy: uuid("released_by").references(() => users.id, { onDelete: "set null" }),
});

// Demandes de déblocage (support) d'un verrou de série : quand un MikroTik est
// rattaché à un autre compte, l'utilisateur bloqué demande sa réinitialisation ;
// le superadmin valide (→ libère le verrou, releasedAt sur router_serial_locks)
// ou refuse. Voir lib/mikrotik/serial-unlock-*.ts.
export const routerSerialUnlockRequests = pgTable("router_serial_unlock_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  requesterEmail: text("requester_email").notNull(),
  requesterName: text("requester_name").notNull(),
  serialNumber: text("serial_number").notNull(),
  routerId: uuid("router_id").references(() => routers.id, { onDelete: "set null" }),
  routerName: text("router_name"),
  note: text("note"),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  decidedAt: timestamp("decided_at"),
  decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
  adminNote: text("admin_note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const captiveTemplates = pgTable("captive_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  logoUrl: text("logo_url"),
  backgroundUrl: text("background_url"),
  primaryColor: text("primary_color").notNull().default("#0f172a"),
  backgroundColor: text("background_color").notNull().default("#f8fafc"),
  title: text("title").notNull().default("Bienvenue sur le réseau Wi-Fi"),
  subtitle: text("subtitle")
    .notNull()
    .default("Entrez votre code d'accès pour vous connecter."),
  buttonLabel: text("button_label").notNull().default("Se connecter"),
  voucherFieldLabel: text("voucher_field_label").notNull().default("Code d'accès"),
  termsText: text("terms_text"),
  footerText: text("footer_text"),
  mobileMoneyEnabled: boolean("mobile_money_enabled").notNull().default(false),
  // "parametric" (logo/colors/labels generated into a single page) or
  // "package" (a full multi-file HTML/CSS/JS/image hotspot portal, stored
  // verbatim in packageFiles and uploaded file-by-file to the router's
  // html-directory via /tool/fetch — see captive-template-upload.ts).
  templateType: text("template_type").notNull().default("parametric"),
  // Array of { path, content, encoding: "utf8" | "base64" }. Text files
  // (html/css/js) carry a {{SSID}} placeholder substituted at fetch time
  // with the router's live WiFi SSID — see package-files.ts.
  packageFiles: jsonb("package_files"),
  // Configurable branding for "package" templates, substituted into the
  // {{SUPPORT_LINKS_HTML}} / {{VENDORS_HTML}} placeholders at fetch time
  // — see package-files.ts.
  packageSupportWhatsapp: text("package_support_whatsapp"),
  packageSupportPhone: text("package_support_phone"),
  packageVendors: jsonb("package_vendors"), // Array of { name, location, phone }
  // Bandeau/image de fond personnalisable par org : data: URL base64 plafonnée,
  // injectée dans {{PORTAL_BANNER_HTML}} au rendu (vide = aucune image).
  packageBackgroundImage: text("package_background_image"),
  // Espace « compte » (identifiant + mot de passe) affiché à côté du formulaire
  // code d'accès : pour les utilisateurs hotspot RouterOS créés avec un login.
  // Injecté dans {{ACCOUNT_LOGIN_HTML}} au rendu (off = aucun espace compte).
  packageAccountLogin: boolean("package_account_login").notNull().default(false),
  // Titre affiché au-dessus de l'espace compte (null = libellé par défaut).
  packageAccountLoginTitle: text("package_account_login_title"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const paymentGateways = pgTable("payment_gateways", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(), // "paystack" | "genius_pay" | "pawapay" (see PROVIDERS in lib/payment-gateways/providers.ts)
  // For genius_pay these two columns hold its credential pair (pay.genius.ci/doc):
  // merchantId = X-API-Key (publishable pk_live_…, non-secret, stored plaintext),
  // apiKeyEncrypted = X-API-Secret (sk_live_…, must stay server-side, encrypted).
  // Genius Pay has no standalone "merchant id". Both go out as request headers.
  merchantId: text("merchant_id"),
  apiKeyEncrypted: text("api_key_encrypted"),
  // Secret HMAC du webhook GeniusPay propre à l'organisation. Il est retourné
  // une seule fois par GeniusPay à la création du webhook : on le chiffre donc
  // immédiatement pour pouvoir authentifier payment.success sans re-poller
  // l'API de paiement (dont le statut peut avoir quelques secondes de retard).
  webhookId: text("webhook_id"),
  webhookSecretEncrypted: text("webhook_secret_encrypted"),
  // GeniusPay v4 (api.geniuspay.ci/v2) : clé sk_ d'une APPLICATION créée sur
  // dash.geniuspay.ci, envoyée en Authorization: Bearer. Distincte de la paire
  // v1 ci-dessus (refusée par la v4 : « API key is invalid »). Présente → le
  // portail encaisse Orange/MTN/Moov en v4 (deep_link vers l'app, OTP, push).
  apiKeyV4Encrypted: text("api_key_v4_encrypted"),
  // Secret whsec_ du webhook de cette application v4 (dash.geniuspay.ci →
  // Intégration → Webhooks), saisi par l'org. Signe X-GeniusPay-Signature.
  // Provider feexpay : même colonne pour son secret fxp_whsec_….
  webhookSecretV4Encrypted: text("webhook_secret_v4_encrypted"),
  // Clé pk_payout_… (dash.geniuspay.ci → Payout), saisie par l'org : retrait
  // de ses gains depuis SON wallet payout (lib/payment-gateways/geniuspay-payout.ts).
  payoutKeyEncrypted: text("payout_key_encrypted"),
  // Opt-in de l'org : les ventes portail v4 sont créées avec purpose "payout"
  // → elles alimentent le wallet payout (retirable d'ici) au lieu du solde.
  salesToPayoutWallet: boolean("sales_to_payout_wallet").notNull().default(false),
  enabled: boolean("enabled").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Retraits de gains demandés depuis SafeLinkHub (GeniusPay Payouts). `id` sert
// de `reference` ET de clé d'idempotence côté GeniusPay. Flux (payout-flow.ts) :
//   demande (MFA + KYC + score) → awaiting_approval (score élevé, superadmin)
//   → scheduled (réserve jusqu'à release_at, annulable) → submitting (cron)
//   → pending | processing → succeeded | failed | cancelled | reversed.
// Hors flux : rejected (superadmin), unknown (réponse perdue, à vérifier).
export const orgPayouts = pgTable(
  "org_payouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    // Montant et frais en unités de `currency` (XOF avant les retraits multi-pays).
    amountFcfa: integer("amount_fcfa").notNull(),
    feeFcfa: integer("fee_fcfa"),
    phone: text("phone").notNull(),
    // Moyen choisi (id de payout-catalog.ts : orange_money, wave, djamo…).
    operator: text("operator").notNull(),
    provider: text("provider").notNull().default("genius_pay"),
    countryCode: text("country_code").notNull().default("CI"),
    currency: text("currency").notNull().default("XOF"),
    // "withdrawal" = vers le mobile money de l'org ; "wallet_topup" = vers le
    // numéro de réception SafeLinkHub, crédité au portefeuille XOF au succès ;
    // "commission" = part de la plateforme sur `parentId`, vers ce même numéro.
    purpose: text("purpose").notNull().default("withdrawal"),
    // Commission annoncée et figée à la demande (0 = retrait gratuit).
    commissionFcfa: integer("commission_fcfa").notNull().default(0),
    parentId: uuid("parent_id").references((): AnyPgColumn => orgPayouts.id, { onDelete: "set null" }),
    beneficiaryName: text("beneficiary_name"),
    status: text("status").notNull().default("submitting"),
    providerPayoutId: text("provider_payout_id"),
    failureReason: text("failure_reason"),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    riskScore: integer("risk_score"),
    riskReasons: jsonb("risk_reasons").$type<string[]>(),
    mfaVerifiedAt: timestamp("mfa_verified_at"),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at"),
    releaseAt: timestamp("release_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
  },
  (t) => [
    index("org_payouts_org_created_idx").on(t.orgId, t.createdAt),
    index("org_payouts_status_release_idx").on(t.status, t.releaseAt),
    uniqueIndex("org_payouts_parent_idx").on(t.parentId),
  ],
);

/** Réglages des retraits, posés par le super-admin. Une seule ligne (id = 1). */
export const payoutSettings = pgTable("payout_settings", {
  id: integer("id").primaryKey().default(1),
  // Centièmes de pour cent : 150 = 1,5 %. 0 = retraits gratuits.
  commissionBps: integer("commission_bps").notNull().default(0),
  // Taux qui remplace le précédent du jour `from` au jour `to` inclus. Les trois ou aucun.
  periodBps: integer("period_bps"),
  periodFrom: date("period_from"),
  periodTo: date("period_to"),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Journal append-only du flux de retrait : qui a fait quoi, quand.
export const payoutEvents = pgTable(
  "payout_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    payoutId: uuid("payout_id")
      .notNull()
      .references(() => orgPayouts.id, { onDelete: "cascade" }),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    event: text("event").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("payout_events_payout_idx").on(t.payoutId, t.createdAt)],
);

export const smsGateways = pgTable("sms_gateways", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(), // "wassoya" (see PROVIDERS in lib/sms/providers.ts)
  senderId: text("sender_id"), // Wassoya "from" (nom d'expéditeur, 11 car. max)
  apiKeyEncrypted: text("api_key_encrypted"),
  enabled: boolean("enabled").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const bridges = pgTable(
  "bridges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    routerId: uuid("router_id")
      .notNull()
      .references(() => routers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    gatewayIp: text("gateway_ip").notNull(),
    subnetBits: integer("subnet_bits").notNull().default(24),
    ports: text("ports").array().notNull().default([]),
    hotspotEnabled: boolean("hotspot_enabled").notNull().default(true),
    preventSharing: boolean("prevent_sharing").notNull().default(true),
    pppoeEnabled: boolean("pppoe_enabled").notNull().default(false),
    bootstrapStatus: text("bootstrap_status").notNull().default("none"),
    bootstrapTokenHash: text("bootstrap_token_hash"),
    bootstrapTokenExpiresAt: timestamp("bootstrap_token_expires_at"),
    captiveTemplateId: uuid("captive_template_id").references(() => captiveTemplates.id, {
      onDelete: "set null",
    }),
    // ── Quota + débit de CETTE zone (VLAN/bridge hotspot) ──────────────────
    // Quota mensuel de la zone en Mo (null = illimité) et plafond de débit en
    // kbit/s (null = pas de bride). Le cycle suit le billingCycleDay du routeur.
    // Accumulateur : mêmes champs que le WAN (voir link-usage.ts).
    zoneQuotaMb: integer("zone_quota_mb"),
    zoneCapKbps: integer("zone_cap_kbps"),
    // Débit INDIVIDUEL par client de la zone, en kbit/s (null = pas de limite
    // par client). Appliqué par une file PCQ : zoneCapKbps plafonne le VLAN
    // entier, zonePerClientKbps plafonne CHAQUE client à l'intérieur.
    zonePerClientKbps: integer("zone_per_client_kbps"),
    zoneUsedBytes: bigint("zone_used_bytes", { mode: "number" }).notNull().default(0),
    zoneLastRaw: bigint("zone_last_raw", { mode: "number" }).notNull().default(0),
    zoneCycleStartedAt: timestamp("zone_cycle_started_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("bridges_router_name_idx").on(t.routerId, t.name)],
);

export const packages = pgTable("packages", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  // MikroTik sur lequel ce forfait (= profil hotspot RouterOS) est installé.
  // Chaque routeur possède ses propres lignes de forfait : l'auto-setup gère
  // (upsert + purge) uniquement celles de SON routeur, et le portail captif
  // n'affiche que les forfaits de ce routeur. null = forfait « legacy » créé
  // avant ce rattachement (org mono-routeur) — le portail retombe dessus tant
  // que le routeur n'a aucun forfait rattaché, et un auto-setup l'« adopte »
  // (set routerId). Voir container-setup.ts (sync) + captive-template route.
  routerId: uuid("router_id").references(() => routers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  durationValue: integer("duration_value").notNull(),
  durationUnit: text("duration_unit").notNull().default("Hours"),
  uploadMbps: integer("upload_mbps").notNull().default(5),
  downloadMbps: integer("download_mbps").notNull().default(5),
  // Plafond de données du ticket, en Mo. null / 0 = illimité (comportement
  // historique). Posé sur le compte hotspot à la création
  // (`=limit-bytes-total=`, cf. voucher-data-cap.ts) : RouterOS déconnecte le
  // client et refuse la reconnexion une fois le plafond atteint. Le débit
  // (upload/downloadMbps) borne la VITESSE, ceci borne le VOLUME — sur un lien
  // facturé au Go, c'est le second qui compte.
  dataCapMb: integer("data_cap_mb"),
  commissionCents: integer("commission_cents").notNull().default(0),
  billingStartsOn: text("billing_starts_on").notNull().default("Upon First Use"),
  active: boolean("active").notNull().default(true),
  // Forfait AFFICHÉ sur le portail captif mais NON payable en ligne (le clic ne
  // déclenche pas le paiement) — ex. petits forfaits vendus seulement en espèces
  // par un vendeur, ou sous le minimum de l'agrégateur (GeniusPay = 200 XOF).
  portalPayDisabled: boolean("portal_pay_disabled").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Site = agence/succursale d'une entreprise : un regroupement de routeurs à
// l'INTÉRIEUR d'une org (l'org reste l'entreprise). Fondation de l'offre
// entreprise (SD-WAN, VPN employés, supervision par site…). Un routeur porte
// un `site_id` nullable (voir table routers) ; le lien est donc 1 site → N
// routeurs, pas une jointure M2M (contrairement aux groupes roaming, qui
// servent le roaming inter-zones). `code` = identifiant court saisi par
// l'opérateur, unique par org.
export const sites = pgTable(
  "sites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    // Adresse du site : même convention que les routeurs (texte libre + coord.
    // filtrables), tout optionnel — un site peut n'être qu'un nom au départ.
    locationCommune: text("location_commune"),
    locationCountry: text("location_country"),
    latitude: numeric("latitude", { precision: 9, scale: 6 }),
    longitude: numeric("longitude", { precision: 9, scale: 6 }),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("sites_org_code_idx").on(t.orgId, t.code),
    index("sites_org_created_idx").on(t.orgId, t.createdAt),
  ],
);

// Restriction d'un membre à certains sites (RBAC par site). Un membre SANS
// aucune ligne ici n'est pas restreint (voit tout le parc de l'org) ; avec ≥1
// ligne, il ne voit que ces sites. admin/superadmin ne sont jamais restreints,
// quoi qu'il y ait ici. Périmètre « visible » : filtre les écrans de parc, pas
// (encore) la page détail ni les actions — durcissement au chantier suivant.
export const siteMembers = pgTable(
  "site_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("site_members_user_site_idx").on(t.userId, t.siteId),
    index("site_members_org_user_idx").on(t.orgId, t.userId),
  ],
);

// Catalogue commun de profils destinés aux groupes roaming. Les forfaits
// classiques restent rattachés à un routeur ; ces profils, eux, représentent
// la même durée sur toutes les zones du groupe. Le tarif catalogue peut être
// surchargé par groupe dans roamingGroupOffers.
export const roamingGroups = pgTable(
  "roaming_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("roaming_groups_org_code_idx").on(t.orgId, t.code),
    index("roaming_groups_org_created_idx").on(t.orgId, t.createdAt),
  ],
);

export const roamingGroupRouters = pgTable(
  "roaming_group_routers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => roamingGroups.id, { onDelete: "cascade" }),
    routerId: uuid("router_id")
      .notNull()
      .references(() => routers.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("roaming_group_routers_group_router_idx").on(t.groupId, t.routerId),
    index("roaming_group_routers_org_router_idx").on(t.orgId, t.routerId),
  ],
);

export const roamingProfiles = pgTable(
  "roaming_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    durationValue: integer("duration_value").notNull(),
    durationUnit: text("duration_unit").notNull().default("Hours"),
    uploadMbps: integer("upload_mbps").notNull().default(5),
    downloadMbps: integer("download_mbps").notNull().default(5),
    defaultPriceCents: integer("default_price_cents").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("roaming_profiles_org_name_idx").on(t.orgId, t.name),
    index("roaming_profiles_org_active_idx").on(t.orgId, t.active),
  ],
);

export const roamingGroupOffers = pgTable(
  "roaming_group_offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => roamingGroups.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => roamingProfiles.id, { onDelete: "restrict" }),
    // null = prix catalogue ; 0 est un vrai tarif promotionnel et doit être
    // conservé comme surcharge, jamais traité comme une valeur vide.
    priceOverrideCents: integer("price_override_cents"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("roaming_group_offers_group_profile_idx").on(t.groupId, t.profileId),
    index("roaming_group_offers_org_group_idx").on(t.orgId, t.groupId),
  ],
);

// Ventes du journal MikHmon, additionnées par zone et par jour. Lire le journal
// prend 1 à 45 s par routeur : impossible au moment où l'on pose la question.
// Garde aussi l'historique quand le journal est purgé du routeur.
/** Mémoire de Noura : ce que chacun lui a demandé et ce qu'elle a répondu (90 jours). */
export const agentExchanges = pgTable(
  "agent_exchanges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    /** Apprentissage : une consigne ou un fait (dans `question`), gardé au-delà de 90 jours. */
    durable: boolean("durable").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("agent_exchanges_user_created_at_idx").on(t.userId, t.orgId, t.createdAt)],
);

/** Veille de Noura : ce qu'elle retient de chaque routeur d'un relevé à l'autre. */
export const nouraSuivi = pgTable("noura_suivi", {
  routerId: uuid("router_id").primaryKey().references(() => routers.id, { onDelete: "cascade" }),
  etat: jsonb("etat").$type<import("../ai/veille").Suivi>().notNull(),
});

/** Un incident par routeur et par genre à la fois. `advice` : l'avis de Mistral, rendu par n8n. */
export const nouraIncidents = pgTable("noura_incidents", {
  id: uuid("id").primaryKey().defaultRandom(),
  routerId: uuid("router_id").notNull().references(() => routers.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  measures: jsonb("measures").$type<Record<string, number | string>>().notNull(),
  advice: jsonb("advice").$type<import("../ai/veille").Avis>(),
  attempts: integer("attempts").notNull().default(0),
  claimedAt: timestamp("claimed_at"),
  // Dernier correctif appliqué pendant l'incident : sert à juger s'il l'a résolu.
  fix: text("fix"),
  fixedAt: timestamp("fixed_at"),
  openedAt: timestamp("opened_at").notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
  closedAt: timestamp("closed_at"),
}, (t) => [
  uniqueIndex("noura_incidents_open_idx").on(t.routerId, t.kind).where(sql`${t.closedAt} is null`),
  index("noura_incidents_kind_idx").on(t.kind, t.closedAt),
]);

/** « Demander au responsable » : le client n'a aucune preuve, un humain tranche. */
export const ticketRequests = pgTable("ticket_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  routerId: uuid("router_id").notNull().references(() => routers.id, { onDelete: "cascade" }),
  mac: text("mac").notNull(),
  typedCode: text("typed_code"),
  message: text("message").notNull(),
  phone: text("phone"),
  status: text("status").$type<"open" | "accepted" | "refused" | "expired">().notNull().default("open"),
  /** Le ticket rendu, une fois la demande acceptée. */
  code: text("code"),
  decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
  decidedAt: timestamp("decided_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  /** Alertes parties au responsable : 1 = la première, 2 et 3 = les rappels. */
  step: integer("step").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  clientNotifiedAt: timestamp("client_notified_at"),
  /** Nom du téléphone qui demande, et ticket probable trouvé par le rapprochement. */
  device: text("device"),
  suggestedCode: text("suggested_code"),
  matchedAt: timestamp("matched_at"),
}, (t) => [
  index("ticket_requests_org_idx").on(t.orgId, t.status, t.createdAt),
  index("ticket_requests_phone_idx").on(t.routerId, t.mac, t.status),
]);

/** Quel téléphone a utilisé quel ticket : relevé par le contrôle de santé, gardé 45 jours. */
export const ticketDevices = pgTable("ticket_devices", {
  routerId: uuid("router_id").notNull().references(() => routers.id, { onDelete: "cascade" }),
  mac: text("mac").notNull(),
  code: text("code").notNull(),
  /** Nom donné par le téléphone au DHCP : souvent son modèle. */
  name: text("name"),
  firstSeenAt: timestamp("first_seen_at").notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.routerId, t.mac, t.code] }),
  index("ticket_devices_code_idx").on(t.routerId, t.code),
  index("ticket_devices_name_idx").on(t.routerId, t.name),
  index("ticket_devices_seen_idx").on(t.lastSeenAt),
]);

/** « Protéger mon ticket » : numéro et code secret choisis par le client. Gardé 45 jours. */
export const ticketProtections = pgTable("ticket_protections", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  routerId: uuid("router_id").notNull().references(() => routers.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  /** International, chiffres seulement. */
  phone: text("phone").notNull(),
  secretHash: text("secret_hash").notNull(),
  /** Code reçu par SMS quand le code secret est oublié. */
  smsHash: text("sms_hash"),
  smsExpiresAt: timestamp("sms_expires_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("ticket_protections_router_code_idx").on(t.routerId, t.code),
  index("ticket_protections_org_phone_idx").on(t.orgId, t.phone),
]);

export const mikhmonDailySales = pgTable(
  "mikhmon_daily_sales",
  {
    routerId: uuid("router_id")
      .notNull()
      .references(() => routers.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    sales: integer("sales").notNull(),
    /** Francs entiers. */
    amount: integer("amount").notNull(),
    // Part déjà encaissée par une passerelle : à retirer du total MikHmon.
    onlineSales: integer("online_sales").notNull(),
    onlineAmount: integer("online_amount").notNull(),
  },
  (t) => [primaryKey({ columns: [t.routerId, t.day] })],
);

export const vouchers = pgTable(
  "vouchers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    username: text("username").notNull().unique(),
    packageId: uuid("package_id").references(() => packages.id, {
      onDelete: "set null",
    }),
    // Ticket vendu depuis un groupe roaming. Ces références permettent de
    // comprendre l'origine du code sans changer le fonctionnement des
    // vouchers classiques ni les données historiques.
    roamingGroupId: uuid("roaming_group_id").references(() => roamingGroups.id, {
      onDelete: "set null",
    }),
    roamingProfileId: uuid("roaming_profile_id").references(() => roamingProfiles.id, {
      onDelete: "set null",
    }),
    soldPriceCents: integer("sold_price_cents"),
    // Routeur MikroTik sur lequel l'utilisateur hotspot a RÉELLEMENT été créé
    // (via WireGuard + /ip hotspot user add). null = anciens vouchers "fantômes"
    // créés avant le provisioning réel, ou voucher dont le routeur a été supprimé.
    routerId: uuid("router_id").references(() => routers.id, { onDelete: "set null" }),
    // Profil hotspot RouterOS utilisé (01-JOUR, 01-MOIS…) — fige la durée réelle.
    profileName: text("profile_name"),
    // Set when a sale is made through the Agent / POS flow — lets each
    // agent's cash sales and commission be tracked separately from batch-
    // generated vouchers (which have no agent).
    agentId: uuid("agent_id").references(() => users.id, { onDelete: "set null" }),
    status: text("status").notNull().default("PROVISIONED"),
    firstLoginAt: timestamp("first_login_at"),
    expiresAt: timestamp("expires_at"),
    useCase: text("use_case").notNull().default("Batch Create"),
    note: text("note"),
    // Code de lot MikHmon (vc-482-12.09.26-note) posé en commentaire sur le
    // routeur à la génération ; sert à retrouver un lot pour l'archiver.
    batchCode: text("batch_code"),
    // Corbeille restaurable : les liens de routeur et l'utilisateur hotspot
    // restent intacts tant que le ticket est archivé.
    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("vouchers_org_deleted_created_idx").on(t.orgId, t.deletedAt, t.createdAt),
    index("vouchers_org_batch_idx").on(t.orgId, t.batchCode),
  ],
);

// Un voucher peut vivre sur PLUSIEURS MikroTik (zones WiFi) à la fois : le
// même code est créé comme utilisateur hotspot sur chaque routeur choisi. La
// colonne vouchers.routerId reste le routeur « principal » (compat), et cette
// table de liaison porte l'ensemble réel des routeurs — indispensable pour la
// suppression (retirer le user sur CHAQUE routeur) et l'affichage multi-zone.
export const voucherRouters = pgTable(
  "voucher_routers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    voucherId: uuid("voucher_id")
      .notNull()
      .references(() => vouchers.id, { onDelete: "cascade" }),
    routerId: uuid("router_id")
      .notNull()
      .references(() => routers.id, { onDelete: "cascade" }),
    profileName: text("profile_name"),
    status: text("status").notNull().default("PROVISIONED"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("voucher_routers_voucher_router_idx").on(t.voucherId, t.routerId)],
);

// Liaison durable entre un compte roaming et l'UNIQUE appareil qui peut le
// reprendre automatiquement. La base est la source de vérité inter-zones ; le
// HotSpot ne garde que la matérialisation par routeur (voir lib/roaming).
export const roamingDeviceBindings = pgTable(
  "roaming_device_bindings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    voucherId: uuid("voucher_id")
      .notNull()
      .references(() => vouchers.id, { onDelete: "cascade" }),
    macAddress: text("mac_address").notNull(),
    // Adresses MAC précédemment liées dont le compagnon `name=<MAC>` n'a PAS pu
    // être retiré (zone injoignable au moment du changement d'appareil). On les
    // garde pour que la révocation du compte les efface plus tard : un
    // compagnon oublié laisserait l'ancienne adresse s'auto-loguer.
    previousMacs: text("previous_macs").array().notNull().default([]),
    boundAt: timestamp("bound_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    revokedAt: timestamp("revoked_at"),
  },
  (t) => [
    uniqueIndex("roaming_device_bindings_voucher_idx").on(t.voucherId),
    index("roaming_device_bindings_org_voucher_idx").on(t.orgId, t.voucherId),
  ],
);

// État de matérialisation du même appareil sur chaque MikroTik. Une zone est
// en attente après une indisponibilité et repassera à SYNCED lors de sa reprise.
export const roamingDeviceBindingRouters = pgTable(
  "roaming_device_binding_routers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bindingId: uuid("binding_id")
      .notNull()
      .references(() => roamingDeviceBindings.id, { onDelete: "cascade" }),
    routerId: uuid("router_id")
      .notNull()
      .references(() => routers.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("PENDING").$type<"PENDING" | "SYNCED" | "ERROR">(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    lastAttemptAt: timestamp("last_attempt_at"),
    syncedAt: timestamp("synced_at"),
  },
  (t) => [
    uniqueIndex("roaming_device_binding_routers_binding_router_idx").on(t.bindingId, t.routerId),
    index("roaming_device_binding_routers_router_status_idx").on(t.routerId, t.status),
  ],
);

// Commande passée depuis le PORTAIL CAPTIF public (client final) : achat d'un
// forfait WiFi payé via la passerelle GeniusPay PROPRE à l'org. À la réussite
// du paiement, la commande est « honorée » : un vrai user hotspot lié au MAC du
// client est créé sur le routeur (voir lib/portal/fulfill.ts) et le code lui est
// envoyé par SMS. Le mac-cookie du hotspot auto-reconnecte ensuite ce MAC.
export const portalOrders = pgTable("portal_orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  routerId: uuid("router_id")
    .notNull()
    .references(() => routers.id, { onDelete: "cascade" }),
  packageId: uuid("package_id").references(() => packages.id, { onDelete: "set null" }),
  // Numéro du client (format international, sans +) — destinataire du code SMS.
  phone: text("phone").notNull(),
  // MAC du client capté par le portail ($(mac)), normalisé AA:BB:CC:DD:EE:FF.
  mac: text("mac").notNull(),
  // Instantanés au moment de la commande (le forfait peut changer après).
  profileName: text("profile_name"), // profil hotspot RouterOS figé (durée)
  priceCents: integer("price_cents"),
  // pending → payment_initiating (claim checkout) → pending + reference →
  // paid (webhook/poll) → fulfilled (user créé) | failed. L'envoi SMS est
  // suivi séparément pour permettre une reprise sans recréer le ticket.
  status: text("status").notNull().default("pending"),
  // Horodatage du claim paid→fulfilling : un claim périmé (crash pendant
  // l'honneur) redevient récupérable (voir fulfill.ts, STALE_CLAIM_MS).
  claimedAt: timestamp("claimed_at"),
  paymentReference: text("payment_reference"), // référence GeniusPay / CinetPay (merchant_transaction_id)
  // Passerelle qui a traité la commande : "genius_pay" (défaut) ou "cinetpay".
  // Détermine quelle API /status et la réconciliation interrogent.
  provider: text("provider").notNull().default("genius_pay"),
  // Voucher créé à l'honneur de la commande (= le user hotspot, source de vérité).
  voucherId: uuid("voucher_id").references(() => vouchers.id, { onDelete: "set null" }),
  failureReason: text("failure_reason"),
  // Les anciennes commandes sont considérées comme envoyées pour éviter un
  // doublon lors de la migration ; les nouvelles commandes passent par
  // pending puis failed/sent et sont rejouables par le portail ou le cron.
  smsStatus: text("sms_status").notNull().default("sent"),
  smsMessageId: text("sms_message_id"),
  smsError: text("sms_error"),
  smsAttempts: integer("sms_attempts").notNull().default(0),
  smsLastAttemptAt: timestamp("sms_last_attempt_at"),
  smsSentAt: timestamp("sms_sent_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  fulfilledAt: timestamp("fulfilled_at"),
});

// Fiche client du portail captif, renseignée à la PREMIÈRE commande d'un numéro
// (prénom/nom/email demandés sur la page de paiement). Clé (org, numéro) : le
// numéro est déjà porté par chaque `portal_orders`, donc une jointure par
// (org_id, phone) relie automatiquement toutes les commandes passées et futures
// à cette fiche — pas de FK sur la commande. Rempli une fois, réutilisé ensuite.
export const portalCustomers = pgTable(
  "portal_customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    phone: text("phone").notNull(), // international, chiffres uniquement (= portal_orders.phone)
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("portal_customers_org_phone_idx").on(t.orgId, t.phone)],
);

// Vérification OTP (SMS) du numéro du client au portail captif, AVANT paiement.
// Le code n'est jamais stocké en clair (codeHash = sha256(orgId:phone:code)) ;
// `verifiedAt` mémorise la vérification ~30 min (voir src/lib/portal/otp.ts) →
// pas de nouvel OTP à chaque achat. Une seule ligne par (org, numéro).
export const portalOtps = pgTable(
  "portal_otps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    phone: text("phone").notNull(), // international, chiffres uniquement
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    verifiedAt: timestamp("verified_at"),
    expiresAt: timestamp("expires_at").notNull(),
    lastSentAt: timestamp("last_sent_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("portal_otps_org_phone_idx").on(t.orgId, t.phone)],
);

export const personalVpnAccess = pgTable("personal_vpn_access", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  method: text("method").notNull(), // "wireguard" | "openvpn"
  username: text("username"), // openvpn only; also doubles as the relay peer name
  passwordEncrypted: text("password_encrypted"), // openvpn only
  peerPublicKey: text("peer_public_key"), // wireguard only, needed to revoke
  vpnIp: text("vpn_ip"),
  remoteHost: text("remote_host").notNull(),
  remotePort: integer("remote_port").notNull(),
  displayPort: integer("display_port"), // cosmetic port shown in the UI/comment, e.g. mimicking a per-peer reverse-proxy port
  status: text("status").notNull().default("active"), // active | revoked
  autoRenew: boolean("auto_renew").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at"),
  revokedAt: timestamp("revoked_at"),
});

// Ventes en espèces des agents (provision.ts), lues par Transactions. La caisse
// tenue à la main a été retirée le 30/12/2026 ; ses anciennes lignes restent.
export const floatTransactions = pgTable("float_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // "deposit" | "withdrawal"
  amountCents: integer("amount_cents").notNull(),
  note: text("note"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const expenses = pgTable("expenses", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
  amountCents: integer("amount_cents").notNull(),
  note: text("note"),
  expenseDate: timestamp("expense_date").defaultNow().notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const routerPortForwards = pgTable("router_port_forwards", {
  id: uuid("id").primaryKey().defaultRandom(),
  routerId: uuid("router_id")
    .notNull()
    .references(() => routers.id, { onDelete: "cascade" }),
  service: text("service").notNull(), // "winbox" | "webfig" | "ssh"
  targetPort: integer("target_port").notNull(),
  publicPort: integer("public_port").notNull().unique(),
  tunnelIp: text("tunnel_ip").notNull(),
  status: text("status").notNull().default("active"), // active | revoked
  createdAt: timestamp("created_at").defaultNow().notNull(),
  revokedAt: timestamp("revoked_at"),
  // Billing plan chosen when the admin activated this access — recorded
  // now so the UI can show "expires on" and a renewal flow, even though
  // payment enforcement isn't wired up yet (every plan is free for now,
  // see PLAN comment in port-forward.ts).
  billingPeriod: text("billing_period").notNull().default("monthly"), // "monthly" | "quarterly" | "semiannual" | "yearly" (1/3/6/12 months — see BillingPeriod in port-forward.ts)
  expiresAt: timestamp("expires_at"),
  // Rappel « fermé le … sans prolongation » envoyé (remote-access/expiry.ts) ;
  // remis à null quand expiresAt bouge, pour rappeler la nouvelle date.
  expiryNotifiedAt: timestamp("expiry_notified_at"),
});

/** A MikHmon instance hosted by the SafeLinkHub relay for a router that
 * cannot run RouterOS Container locally (RB951, hEX, wAP legacy, ...). */
export const routerMikhmonCloudInstances = pgTable(
  "router_mikhmon_cloud_instances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    routerId: uuid("router_id")
      .notNull()
      .unique()
      .references(() => routers.id, { onDelete: "cascade" }),
    domain: text("domain").notNull().unique(),
    containerName: text("container_name").notNull().unique(),
    localPort: integer("local_port").notNull().unique(),
    status: text("status").notNull().default("active"), // active | stopped | failed
    /* Quelle édition tourne ici — v7 (SafeLinkHub, Docker) ou v6 (MikHmon v3
       traduit). Mémorisée plutôt que redéduite du matériel : une réactivation
       doit reposer LA MÊME que celle installée, sinon l'exploitant retrouve
       une autre interface et des sessions qui ne s'y lisent pas. Les instances
       créées avant ce choix sont en v7, seule édition qui existait. */
    edition: text("edition").notNull().default("v7"), // v6 | v7
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("router_mikhmon_cloud_instances_status_idx").on(t.status)],
);

// Remplacement contrôlé d'un routeur endommagé : le nouveau tunnel reçoit une
// clé distincte, puis les accès déjà payés sont déplacés après connexion.
export const routerReplacements = pgTable(
  "router_replacements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sourceRouterId: uuid("source_router_id")
      .notNull()
      .references(() => routers.id, { onDelete: "cascade" }),
    replacementRouterId: uuid("replacement_router_id")
      .notNull()
      .references(() => routers.id, { onDelete: "cascade" }),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    status: text("status").notNull().default("pending"),
    error: text("error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
    cancelledAt: timestamp("cancelled_at"),
  },
  (t) => [
    index("router_replacements_org_created_idx").on(t.orgId, t.createdAt),
    index("router_replacements_replacement_idx").on(t.replacementRouterId),
  ],
);

// Journal sans secret des consultations et opérations de support VPN.
export const vpnAccessAuditEvents = pgTable(
  "vpn_access_audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    routerId: uuid("router_id")
      .notNull()
      .references(() => routers.id, { onDelete: "cascade" }),
    replacementId: uuid("replacement_id").references(() => routerReplacements.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("vpn_access_audit_events_router_created_idx").on(t.routerId, t.createdAt)],
);

/**
 * Org-level prepaid wallet that direct-access (WinBox/WebFig/SSH/MikHmon)
 * plan activations charge against — separate from floatTransactions, which
 * tracks the org's own mobile-money float for selling hotspot vouchers to
 * their customers, a completely different cash flow. Balance is derived
 * by summing "topup" minus "charge" rows rather than stored denormalized,
 * same pattern as floatTransactions.
 */
export const walletTransactions = pgTable("wallet_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // "topup" | "charge"
  // À quoi sert ce dépôt. "topup" = recharge ordinaire, "reseller_pack" = les
  // 40 000 XOF qui activent le statut revendeur.
  //
  // Colonne EXPLICITE plutôt que déduction sur le montant : un client qui
  // recharge 40 000 XOF par hasard ne doit pas devenir revendeur. Et plutôt
  // que sur la note, que la confirmation réécrit.
  purpose: text("purpose").notNull().default("topup"),
  amountCents: integer("amount_cents").notNull(),
  note: text("note"),
  // "completed" est le défaut historique. Un dépôt GeniusPay reste
  // "pending" jusqu'au webhook signé ; il ne doit jamais gonfler le solde
  // avant confirmation côté serveur.
  status: text("status").notNull().default("completed"), // pending | completed | failed
  paymentReference: text("payment_reference"),
  paymentMethod: text("payment_method"),
  countryIso2: text("country_iso2"),
  // Which direct-access activation this charge was for, if any — null for
  // manual top-ups. set null (not cascade) so the ledger entry survives
  // even after the forward itself is later disabled/deleted.
  relatedForwardId: uuid("related_forward_id").references(() => routerPortForwards.id, {
    onDelete: "set null",
  }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [index("wallet_transactions_payment_reference_idx").on(t.paymentReference)]);

/**
 * Safecoin is an internal, non-withdrawable service credit. It intentionally
 * lives in its own ledger so the historical XOF wallet remains auditable and
 * backwards compatible.
 */
export const safecoinSettings = pgTable("safecoin_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  rateFcfaPerSc: integer("rate_fcfa_per_sc").notNull().default(100),
  rechargeFeeScCents: integer("recharge_fee_sc_cents").notNull().default(0),
  vpnFeeScCents: integer("vpn_fee_sc_cents").notNull().default(0),
  autoSetupFeeScCents: integer("auto_setup_fee_sc_cents").notNull().default(0),
  version: integer("version").notNull().default(1),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const safecoinAccounts = pgTable("safecoin_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .unique()
    .references(() => organizations.id, { onDelete: "cascade" }),
  // Denormalized for an atomic debit check; the append-only ledger remains the
  // audit source and a reconciliation query can rebuild this value.
  balanceScCents: integer("balance_sc_cents").notNull().default(0),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const safecoinFeeRules = pgTable("safecoin_fee_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  service: text("service").notNull(),
  amountScCents: integer("amount_sc_cents").notNull().default(0),
  active: boolean("active").notNull().default(true),
  version: integer("version").notNull().default(1),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const safecoinLedger = pgTable(
  "safecoin_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => safecoinAccounts.id, { onDelete: "cascade" }),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    entryType: text("entry_type").notNull(),
    amountScCents: integer("amount_sc_cents").notNull(),
    referenceFcfaCents: integer("reference_fcfa_cents"),
    status: text("status").notNull().default("completed"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    note: text("note"),
    paymentReference: text("payment_reference"),
    paymentMethod: text("payment_method"),
    countryIso2: text("country_iso2"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("safecoin_ledger_org_created_idx").on(t.orgId, t.createdAt),
    index("safecoin_ledger_reference_idx").on(t.referenceType, t.referenceId),
  ],
);

/**
 * Articles du blog public du SaaS — gérés exclusivement par le rôle
 * superadmin (lib/auth/session.ts), d'où l'absence d'orgId contrairement
 * aux autres tables : le blog appartient à la plateforme, pas à une
 * organisation cliente. Seuls les articles published=true sont visibles
 * sur /blog.
 */
export const blogPosts = pgTable("blog_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  excerpt: text("excerpt"),
  content: text("content").notNull(),
  // Catégorie / sujet de l'article (texte libre saisi par le superadmin) —
  // alimente la sidebar de filtres du blog public. Null = "non classé".
  category: text("category"),
  // Chemin public (/blog/xxx.svg) ou URL absolue de l'illustration de
  // couverture — affichée sur la liste /blog et en tête d'article.
  coverImageUrl: text("cover_image_url"),
  /* Mot-clé principal saisi par le rédacteur — sert au panneau d'analyse, qui
     recalcule tout dans le navigateur. Stocké pour qu'il se retrouve à la
     réouverture ; il n'est jamais affiché aux lecteurs. */
  focusKeyword: text("focus_keyword"),
  published: boolean("published").notNull().default(false),
  // Fixée à la première publication et conservée ensuite — dépublier puis
  // republier ne remonte pas artificiellement l'article en tête de liste.
  publishedAt: timestamp("published_at"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Formations — contenu pédagogique STRUCTURÉ, distinct du blog.
 *
 * Le blog publie des articles indépendants ; une formation est une suite de
 * leçons qu'on suit dans l'ordre. Les deux vivent donc dans des tables
 * séparées plutôt que sous un « type » commun : ranger un cours parmi les
 * articles obligerait chaque requête du blog à filtrer, et l'ordre des leçons
 * n'a aucun sens pour un article.
 *
 * Pas d'orgId : comme le blog et les témoignages, c'est du contenu de
 * plateforme, écrit par le superadmin et lu par tout le monde.
 */
export const courses = pgTable("courses", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  summary: text("summary"),
  coverImageUrl: text("cover_image_url"),
  /** Mot-clé principal — même rôle que sur un article (voir blogPosts). */
  focusKeyword: text("focus_keyword"),
  // debutant | intermediaire | avance — texte libre, affiché tel quel.
  level: text("level"),
  published: boolean("published").notNull().default(false),
  // Fixée à la première publication : dépublier puis republier ne remonte pas
  // la formation en tête de liste (même règle que les articles).
  publishedAt: timestamp("published_at"),
  // Ordre d'affichage choisi par l'auteur, à défaut de tri par date.
  position: integer("position").notNull().default(0),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Une leçon EST un article de blog, repris dans une formation.
 *
 * Le contenu ne vit donc qu'à UN endroit : l'éditeur d'articles, avec sa
 * couverture, sa catégorie, sa publication et sa diffusion. Un second éditeur
 * propre aux leçons aurait dupliqué tout cela, et les deux auraient divergé —
 * la mise en forme corrigée d'un côté, pas de l'autre.
 *
 * La formation n'apporte que ce que l'article ne sait pas faire : le
 * regroupement et l'ORDRE de lecture.
 */
export const courseLessons = pgTable(
  "course_lessons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => blogPosts.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("course_lessons_course_position_idx").on(t.courseId, t.position),
    // Un même article ne peut pas figurer deux fois dans la même formation :
    // il y apparaîtrait en double, à deux rangs différents.
    uniqueIndex("course_lessons_course_post_idx").on(t.courseId, t.postId),
  ],
);


/**
 * Vérification d'identité (KYC) — UNE par organisation.
 *
 * CE QUE CETTE TABLE NE CONTIENT PAS : aucune pièce d'identité, aucune URL de
 * document. Le seul téléversement du produit (uploadPaymentProof) écrit en
 * `access: "public"` — une URL devinée ou fuitée exposerait alors les papiers
 * d'une personne. Acceptable pour une capture de paiement, pas pour un
 * passeport. Les documents transitent donc par le canal privé déjà utilisé
 * pour les autorisations manuelles, et seule la DÉCISION vit ici.
 *
 * Les champs déclaratifs (nom complet, adresse) sont, eux, saisis par
 * l'opérateur : ce sont ses propres coordonnées professionnelles, pas des
 * pièces justificatives.
 */
export const kycVerifications = pgTable(
  "kyc_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .unique()
      .references(() => organizations.id, { onDelete: "cascade" }),
    // not_started | documents_sent | agreement_signed | under_review | approved | rejected
    status: text("status").notNull().default("not_started"),
    documentType: text("document_type"), // cni | passeport | permis
    fullName: text("full_name"),
    fullAddress: text("full_address"),
    agreedAt: timestamp("agreed_at"),
    /* Le modèle limite les tentatives : une vérification refusée ne doit pas
       pouvoir être resoumise indéfiniment. */
    attempts: integer("attempts").notNull().default(0),
    submittedAt: timestamp("submitted_at"),
    decidedAt: timestamp("decided_at"),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    adminNote: text("admin_note"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("kyc_verifications_status_idx").on(t.status)],
);

/**
 * Messages envoyés depuis le formulaire public /contact — les expéditeurs
 * sont des visiteurs anonymes (pas de orgId ni userId). Consultés et
 * triés par le superadmin dans /admin/contact.
 */
export const contactMessages = pgTable("contact_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  subject: text("subject"),
  message: text("message").notNull(),
  status: text("status").notNull().default("new"), // new | read | archived
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Témoignages soumis par les visiteurs du site (landing publique). Modérés :
// status "pending" à la soumission, seuls les "approved" s'affichent sur la
// landing. Pas d'orgId — ce sont des avis publics au niveau plateforme.
export const testimonials = pgTable("testimonials", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  company: text("company"),
  role: text("role"),
  quote: text("quote").notNull(),
  rating: integer("rating"), // 1..5, optionnel
  status: text("status").notNull().default("pending"), // pending | approved | hidden
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const supportTickets = pgTable("support_tickets", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  status: text("status").notNull().default("open"), // open | resolved
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// TEMPORAIRE — porte de monétisation manuelle de l'Auto-Setup, en attendant
// le module de paiement intégré. Un utilisateur (hors superadmin) qui veut
// lancer un auto-setup paie hors-app (Wave/OM/Moov/MTN), soumet une demande
// avec sa preuve, et le superadmin la valide. Une demande "approved" non
// encore "consumedAt" débloque UN lancement d'auto-setup sur le routeur ciblé.
// TODO: Remplacer par système de paiement intégré (webhook agrégateur).
/** Tarifs de l'auto-setup, réglés par le super-admin. Une seule ligne (id = 1). */
export const autoSetupPrices = pgTable("auto_setup_prices", {
  id: integer("id").primaryKey().default(1),
  mobileMoneyFcfa: integer("mobile_money_fcfa").notNull().default(15000),
  simpleFcfa: integer("simple_fcfa").notNull().default(12000),
  dualWanFcfa: integer("dual_wan_fcfa").notNull().default(25000),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const autoSetupAuthorizations = pgTable("auto_setup_authorizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  // Demandeur (snapshot email/nom pour l'affichage superadmin même si le
  // compte change ensuite).
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  requesterEmail: text("requester_email").notNull(),
  requesterName: text("requester_name").notNull(),
  // Routeur ciblé — l'autorisation ne débloque que celui-ci.
  routerId: uuid("router_id").references(() => routers.id, { onDelete: "cascade" }),
  routerName: text("router_name"),
  // Voie agent (architecture A) : autorisation par NUMÉRO DE SÉRIE, le routeur
  // n'existe pas encore au paiement ; il est créé au lancement de l'auto-setup.
  serialNumber: text("serial_number"),
  // MikHmon demandé sur un modèle qui l'accepte. Fixait le tarif avant les offres.
  supportsContainers: boolean("supports_containers").notNull(),
  // Montant déclaré par l'utilisateur, en XOF (XOF n'a pas de sous-unité).
  amountFcfa: integer("amount_fcfa").notNull(),
  paymentMethod: text("payment_method").notNull(), // wave | orange | moov | mtn | geniuspay | stripe | binance
  proofUrl: text("proof_url"), // capture de paiement (Vercel Blob)
  // Référence GeniusPay, Stripe ou Binance (compte plateforme) — rapprochement idempotent du
  // webhook payment.success. null pour les demandes manuelles.
  paymentReference: text("payment_reference"),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  // Posé quand un auto-setup réussi consomme une autorisation approuvée.
  consumedAt: timestamp("consumed_at"),
  decidedAt: timestamp("decided_at"),
  decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
  adminNote: text("admin_note"),
  // Configuration figée au moment de la demande, chiffrée : c'est elle qui est
  // installée après l'accord ou le paiement (auto-setup-launch.ts).
  setupRequest: text("setup_request"),
  // queued | starting | waiting_router | installing | dualwan | completed | failed | duplicate
  installStatus: text("install_status"),
  installError: text("install_error"),
  installAttempts: integer("install_attempts").notNull().default(0),
  installNextAt: timestamp("install_next_at"),
  installJobId: uuid("install_job_id"),
  // Offre choisie, option et tarif imposé par le serveur. null : demande d'avant les offres.
  offer: text("offer"), // mobile_money | simple
  dualWan: boolean("dual_wan"),
  priceFcfa: integer("price_fcfa"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// TEMPORAIRE — même porte de monétisation manuelle, mais pour l'activation
// des accès distants (WinBox/WebFig/SSH/MikHmon) par service et par durée.
// Une demande "approved" non consommée débloque UNE activation du forward
// (service + période) sur le routeur ciblé. Le paiement remplace la
// facturation wallet pour les non-superadmins.
// TODO: Remplacer par système de paiement intégré.
export const remoteAccessAuthorizations = pgTable("remote_access_authorizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  requesterEmail: text("requester_email").notNull(),
  requesterName: text("requester_name").notNull(),
  routerId: uuid("router_id").references(() => routers.id, { onDelete: "cascade" }),
  routerName: text("router_name"),
  // Service demandé : winbox | webfig | ssh | mikhmon.
  service: text("service").notNull(),
  // Durée demandée : monthly | quarterly | semiannual | yearly.
  billingPeriod: text("billing_period").notNull(),
  // Adresse MikHmon choisie avant de payer : { mode, edition, slug }.
  activation: jsonb("activation").$type<{ mode?: "relay" | "cloud"; edition?: "v6" | "v7"; slug?: string }>(),
  amountFcfa: integer("amount_fcfa").notNull(),
  paymentMethod: text("payment_method").notNull(), // wave | orange | moov | mtn | geniuspay | stripe | binance
  proofUrl: text("proof_url"),
  // Référence de la transaction GeniusPay (checkout plateforme) — sert au
  // rapprochement idempotent du webhook payment.success. null pour les
  // demandes manuelles (WhatsApp + preuve).
  paymentReference: text("payment_reference"),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  consumedAt: timestamp("consumed_at"),
  decidedAt: timestamp("decided_at"),
  decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
  adminNote: text("admin_note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/**
 * Gratuitous, time-boxed remote-access passes issued by the superadmin for a
 * promotion, referral, reward, support session or technical intervention.
 * They are separate from paid authorizations and never create a charge.
 */
export const remoteAccessGrants = pgTable(
  "remote_access_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    routerId: uuid("router_id").references(() => routers.id, { onDelete: "cascade" }),
    services: jsonb("services").$type<string[]>().notNull().default([]),
    durationKey: text("duration_key").notNull(),
    startsAt: timestamp("starts_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
    status: text("status").notNull().default("active"), // scheduled | active | expired | revoked
    reason: text("reason").notNull(), // promo | referral | reward | support | operations | other
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    revokedBy: uuid("revoked_by").references(() => users.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at"),
    revokeReason: text("revoke_reason"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("remote_access_grants_org_status_expires_idx").on(t.orgId, t.status, t.expiresAt),
    index("remote_access_grants_router_status_idx").on(t.routerId, t.status),
  ],
);

// TEMPORAIRE — porte d'autorisation manuelle générique pour les
// fonctionnalités encore gratuites (pas de paiement intégré) : lier un
// MikroTik ("router_link") et créer un tunnel d'accès distant WireGuard/
// OpenVPN ("remote_access"). L'utilisateur envoie une demande (sans preuve de
// paiement), le superadmin est notifié (email + in-app + WhatsApp) et
// approuve. Une demande "approved" non "consumedAt" débloque UNE utilisation
// de la fonctionnalité ciblée. Distinct des tables autoSetup/remoteAccess
// (celles-ci portent un montant/preuve de paiement).
// TODO: Remplacer par système de paiement intégré.
export const featureAccessAuthorizations = pgTable("feature_access_authorizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  requesterEmail: text("requester_email").notNull(),
  requesterName: text("requester_name").notNull(),
  // "router_link" (lier un MikroTik) | "remote_access" (tunnel WireGuard/OpenVPN)
  feature: text("feature").notNull(),
  // Message libre facultatif joint par le demandeur.
  note: text("note"),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  // Posé quand l'utilisateur consomme l'autorisation (1 demande = 1 usage).
  consumedAt: timestamp("consumed_at"),
  decidedAt: timestamp("decided_at"),
  decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
  adminNote: text("admin_note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Boutique e-commerce gérée par le superadmin : vente d'équipement
// technologique (routeurs, antennes, accessoires…) aux opérateurs. Le
// superadmin gère le catalogue (CRUD + image) ; les admins parcourent et
// commandent via WhatsApp (pas de paiement intégré pour l'instant).
// Réglages marketing globaux de la plateforme (pixels & analytics), gérés
// exclusivement par le superadmin — d'où l'absence d'orgId, comme le blog :
// ces tags concernent le site public (landing + blog + boutique), pas une
// organisation cliente. Une seule ligne en pratique (singleton). Les valeurs
// sont injectées dans le <head> du site via components/analytics.
export const marketingSettings = pgTable("marketing_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  metaPixelId: text("meta_pixel_id"),
  ga4MeasurementId: text("ga4_measurement_id"),
  gtmId: text("gtm_id"),
  tiktokPixelId: text("tiktok_pixel_id"),
  // AdSense : client "ca-pub-…" + éventuel slot d'unité manuelle pour le blog.
  adsenseClientId: text("adsense_client_id"),
  adsenseSlotId: text("adsense_slot_id"),
  // Interrupteur d'affichage des pubs sur le blog (le script reste chargé si
  // le client est renseigné, mais aucune unité n'est rendue si désactivé).
  adsenseEnabled: boolean("adsense_enabled").notNull().default(false),
  // Liens communautaires affichés sur la page Support (mêmes pour toutes les
  // orgs, gérés par le superadmin) : chaîne YouTube, groupe Telegram, groupe
  // WhatsApp. Optionnels — un lien vide n'affiche pas son bouton.
  communityYoutubeUrl: text("community_youtube_url"),
  communityTelegramUrl: text("community_telegram_url"),
  communityWhatsappUrl: text("community_whatsapp_url"),
  // Diffusion automatique d'un article de blog à sa publication.
  //
  // Les DEUX jetons sont chiffrés au repos (encryptSecret, AES-256-GCM dérivé
  // d'AUTH_SECRET) — mêmes précautions que les mots de passe de routeur : un
  // jeton de bot Telegram permet d'écrire dans le groupe, un jeton de page
  // Facebook d'y publier. L'identifiant de salon et l'ID de page ne sont pas
  // des secrets et restent en clair.
  //
  // Pas de WhatsApp : l'API Groupes de Meta plafonne un groupe à 8
  // participants et impose un Official Business Account — inutilisable pour
  // un groupe communautaire. La diffusion WhatsApp reste manuelle.
  telegramBotToken: text("telegram_bot_token"),
  telegramChatId: text("telegram_chat_id"),
  facebookPageId: text("facebook_page_id"),
  facebookPageToken: text("facebook_page_token"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Trace des diffusions d'un article vers les réseaux, une ligne par canal.
 *
 * Sert à trois choses, dans cet ordre d'importance :
 *  1. IDEMPOTENCE — republier un article déjà diffusé ne doit pas le reposter.
 *     L'index unique (post_id, channel) l'empêche au niveau de la base, pas
 *     seulement dans le code.
 *  2. Rendre l'échec visible : sans trace, un jeton expiré fait échouer la
 *     diffusion en silence et personne ne s'en aperçoit avant des semaines.
 *  3. Permettre de relancer un seul canal depuis l'éditeur.
 */
export const blogPostShares = pgTable(
  "blog_post_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => blogPosts.id, { onDelete: "cascade" }),
    // "telegram" | "facebook"
    channel: text("channel").notNull(),
    // "sent" | "failed"
    status: text("status").notNull(),
    /** Lien du message publié, quand le réseau le renvoie. */
    externalUrl: text("external_url"),
    /** Message d'erreur du réseau, tronqué — lu par l'exploitant. */
    error: text("error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("blog_post_shares_post_channel_uniq").on(t.postId, t.channel)],
);

// Boutique (products / product_categories) : la fonctionnalité e-commerce a été
// extraite dans un PROJET SÉPARÉ (2026-07). Les tables restent en base (données
// préservées, non droppées) mais ne font plus partie du schéma de l'app SaaS.
// L'onglet "Boutique" du site public affiche une page "en cours de conception".

// Sauvegardes d'un MikroTik : snapshot lu via l'API RouterOS et conservé ici
// pour reconstruire un routeur de rechange sans perdre ce qui a de la valeur —
// au premier chef les tickets déjà vendus.
//
// routerId est ON DELETE SET NULL (et NON cascade) : c'est tout l'intérêt de la
// sauvegarde — un routeur qui meurt est retiré du parc, et ses backups doivent
// SURVIVRE pour être restaurés sur son remplaçant. Le nom/modèle/série sont
// donc dupliqués ici, seule trace du routeur une fois sa ligne supprimée.
export const routerBackups = pgTable(
  "router_backups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    routerId: uuid("router_id").references(() => routers.id, {
      onDelete: "set null",
    }),
    // Dénormalisé : survit à la suppression du routeur (voir ci-dessus).
    routerName: text("router_name").notNull(),
    model: text("model"),
    rosVersion: text("ros_version"),
    serialNumber: text("serial_number"),
    identity: text("identity"),
    // "auto" (cron quotidien) | "manual" (bouton de l'UI).
    trigger: text("trigger").notNull().default("manual"),
    // Snapshot complet gzippé puis base64 — 4 800 tickets font ~700 Ko en JSON
    // brut mais ~100 Ko compressés, ce qui tient sans souci dans une colonne.
    payload: text("payload").notNull(),
    sizeBytes: integer("size_bytes").notNull().default(0),
    // { hotspotUsers: 4868, hotspotUserProfiles: 11, … } — permet d'afficher la
    // liste des sauvegardes sans décompresser le payload.
    counts: jsonb("counts"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("router_backups_router_id_idx").on(table.routerId),
    index("router_backups_org_id_idx").on(table.orgId),
    index("router_backups_created_at_idx").on(table.createdAt),
  ],
);

// Sauvegardes BINAIRES RouterOS UPLOADÉES à la main (/system backup save), par
// opposition aux snapshots LOGIQUES de router_backups. Sert à cloner la config
// d'un MikroTik sur un autre (ou le réparer) via /system backup load. Le blob
// est stocké en base64 texte (comme router_backups.payload) pour rester
// self-contained (pas de dépendance Blob sur l'hôte Docker). fetchToken* : jeton
// éphémère que le routeur cible présente pour récupérer le binaire via /tool
// fetch pendant la restauration (même schéma que l'install-token du VPN).
export const routerUploadedBackups = pgTable(
  "router_uploaded_backups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    // Snapshot de l'uploadeur (affichage superadmin même si le compte part).
    uploadedByEmail: text("uploaded_by_email"),
    uploadedByName: text("uploaded_by_name"),
    fileName: text("file_name").notNull(),
    sizeBytes: integer("size_bytes").notNull().default(0),
    encrypted: boolean("encrypted").notNull().default(false),
    // Binaire .backup encodé base64.
    data: text("data").notNull(),
    // Jeton éphémère (haché) pour le /tool fetch du routeur pendant la restore.
    fetchTokenHash: text("fetch_token_hash"),
    fetchTokenExpiresAt: timestamp("fetch_token_expires_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("router_uploaded_backups_org_id_idx").on(table.orgId),
    index("router_uploaded_backups_created_at_idx").on(table.createdAt),
  ],
);

/**
 * Une restauration en cours, suivie hors du cycle requête/réponse.
 *
 * Pourquoi une table et pas un simple retour de Server Action : restaurer un gros
 * site recrée des milliers de tickets UN À UN (RouterOS n'a pas d'ajout en lot),
 * soit plusieurs minutes. Or safelinkhub.io passe par Cloudflare, qui coupe toute
 * réponse d'origine au-delà de ~100 s (erreur 524) — la requête synchrone était
 * donc tuée en plein vol et l'UI affichait « Impossible de charger cette page ».
 * Désormais le bouton crée cette ligne, lance le travail en fond (after()), et
 * répond tout de suite ; le navigateur interroge l'avancement (chaque requête est
 * brève, bien en deçà des 100 s). La ligne est aussi la mémoire du job : si le
 * conteneur redémarre en pleine restauration, elle reste « running » sans
 * heartbeat — l'UI le détecte comme périmé et propose de relancer (idempotent).
 */
export const routerRestoreJobs = pgTable(
  "router_restore_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    // La sauvegarde source et le rechange cible ; on garde le job même si l'un
    // est supprimé ensuite (audit).
    backupId: uuid("backup_id").references(() => routerBackups.id, {
      onDelete: "set null",
    }),
    targetRouterId: uuid("target_router_id").references(() => routers.id, {
      onDelete: "set null",
    }),
    // running | done | error
    status: text("status").notNull().default("running"),
    // Avancement vivant : { phase, reports, plan, portal, ticketsDone, ticketsTotal }.
    // Décompressé par l'UI à chaque sondage pour la barre de progression.
    progress: jsonb("progress"),
    error: text("error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    // Heartbeat : bougé à chaque étape et périodiquement pendant les tickets.
    // Un « running » figé au-delà de ~2 min = conteneur redémarré → périmé.
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    finishedAt: timestamp("finished_at"),
  },
  (table) => [
    index("router_restore_jobs_org_id_idx").on(table.orgId),
    index("router_restore_jobs_target_idx").on(table.targetRouterId),
    index("router_restore_jobs_status_idx").on(table.status),
  ],
);

// Provisionnement dual WAN Starlink délégué à n8n (docs/n8n/dualwan.md) : une
// ligne par lancement. La plateforme POSTe le webhook avec callback_url
// = /api/internal/n8n/dualwan/<id>, n8n y renvoie la notification finale.
export const routerDualwanJobs = pgTable(
  "router_dualwan_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    routerId: uuid("router_id")
      .notNull()
      .references(() => routers.id, { onDelete: "cascade" }),
    // Paramètres envoyés (sans les identifiants routeur).
    request: jsonb("request").notNull(),
    // running | ok | dry_run | error
    status: text("status").notNull().default("running"),
    // Notification n8n brute : { cas, mode, status, details, backup_file }.
    result: jsonb("result"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [index("router_dualwan_jobs_router_idx").on(t.routerId, t.createdAt)],
);

// ── Liaison de l'agent local à une organisation (architecture A) ──────────────
// Un opérateur CONNECTÉ au SaaS génère un code à usage unique (TTL 2h, même
// modèle que install-token). L'agent le présente ensuite en Bearer pour agir au
// nom de cette organisation (suggestions, provisioning). Seul le HACHAGE est
// stocké ; le code en clair n'existe qu'au moment de la génération.
export const agentLinkTokens = pgTable("agent_link_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  tokenHash: text("token_hash").notNull().unique(),
  label: text("label"),
  expiresAt: timestamp("expires_at").notNull(),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Five-minute history. Retained centrally, independent of router reboots.
export const routerTrafficSamples = pgTable("router_traffic_samples", {
  id: uuid("id").primaryKey().defaultRandom(),
  routerId: uuid("router_id").notNull().references(() => routers.id, { onDelete: "cascade" }),
  bucket: timestamp("bucket").notNull(),
  measuredAt: timestamp("measured_at").notNull(),
  payload: jsonb("payload").$type<import("../mikrotik/traffic-history").TrafficSample>().notNull(),
}, table => [uniqueIndex("router_traffic_samples_bucket_idx").on(table.routerId, table.bucket), index("router_traffic_samples_measured_idx").on(table.routerId, table.measuredAt)]);

export const routerTrafficState = pgTable("router_traffic_state", {
  routerId: uuid("router_id").primaryKey().references(() => routers.id, { onDelete: "cascade" }),
  baseline: jsonb("baseline").$type<import("../mikrotik/traffic-history").TrafficBaseline>(),
  graphing: jsonb("graphing").$type<{ at: string; interfaces: string[]; allowAddress: string }>(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const routerTrafficIncidents = pgTable("router_traffic_incidents", {
  id: uuid("id").primaryKey().defaultRandom(),
  routerId: uuid("router_id").notNull().references(() => routers.id, { onDelete: "cascade" }),
  linkId: text("link_id").notNull(),
  kind: text("kind").$type<import("../mikrotik/traffic-history").TrafficCondition["kind"]>().notNull(),
  source: text("source").$type<import("../mikrotik/traffic-history").TrafficCondition["source"]>().notNull(),
  certainty: text("certainty").$type<import("../mikrotik/traffic-history").TrafficCondition["certainty"]>().notNull(),
  evidence: text("evidence").notNull(),
  startedAt: timestamp("started_at").notNull(),
  endedAt: timestamp("ended_at"),
  recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, table => [index("router_traffic_incidents_router_idx").on(table.routerId, table.startedAt)]);

/** A permanent, paid entitlement; scoped to organization AND router. */
export const routerMultiwanLicenses = pgTable("router_multiwan_licenses", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),
  routerId: uuid("router_id").notNull().references(()=>routers.id,{onDelete:"cascade"}),
  purchasedBy: uuid("purchased_by").references(()=>users.id,{onDelete:"set null"}),
  amountFcfa: integer("amount_fcfa").notNull(),
  paymentSource: text("payment_source").notNull(),
  scCents: integer("sc_cents"),
  rateFcfaPerSc: integer("rate_fcfa_per_sc"),
  paymentReference: text("payment_reference").notNull().unique(),
  config: jsonb("config").$type<import("../multiwan/config").MultiwanConfig>(),
  generatedAt: timestamp("generated_at"),
  purchasedAt: timestamp("purchased_at").notNull().defaultNow(),
},t=>[uniqueIndex("router_multiwan_licenses_org_id_router_id_key").on(t.orgId,t.routerId)]);

/* Liaison SafeLink Auto-Pilot (app.safelinkhub.io, même VPS) : une organisation
   génère un code à usage unique, Auto-Pilot l'échange contre un jeton et liste
   les routeurs déjà joignables par le tunnel WireGuard de SafeLinkHub — un seul
   gestionnaire WireGuard, aucun second tunnel sur les routeurs. Seuls les hashs
   sont stockés. */
export const autopilotLinks = pgTable("autopilot_links", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  codeHash: text("code_hash"),
  codeExpiresAt: timestamp("code_expires_at"),
  tokenHash: text("token_hash").unique(),
  linkedAt: timestamp("linked_at"),
  lastUsedAt: timestamp("last_used_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
