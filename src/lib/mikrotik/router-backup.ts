import type { SessionPayload } from "@/lib/auth/session";
import { backupScope } from "./backup-scope";
import { openBackup, encodeBackup } from "./backup-envelope";
import { gzipSync, gunzipSync } from "zlib";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { bridges, captiveTemplates, routerBackups, routers } from "@/lib/db/schema";
import { connectToRouter } from "./router-sync";
import type { RouterOSClient } from "./client";
import { ensureMacAutoLogin } from "./hotspot-login-mode";
import {
  prepareHotspotRestore,
  type HotspotProfileBinding,
  type ResolvedHotspotTicket,
} from "./hotspot-restore-reconciliation";
import { applySsid, primarySsid, readWifiState, type WifiApi } from "./wifi-compat";
import {
  buildCustomDurationCode,
  buildCustomProfileLabel,
  buildVoucherProfile,
  inferVoucherDuration,
} from "./voucher-profiles";
import { parseExpiryComment, wallToDate } from "@/lib/vouchers/reconcile";
import {
  applyIdentity,
  buildRestorePlan,
  scanRouterHardware,
  type HardwareScan,
  type RestorePlan,
} from "./router-preflight";

/**
 * Sauvegarde d'un MikroTik lue via l'API RouterOS.
 *
 * Pourquoi un snapshot structuré et pas `/export` ou `/system backup save` :
 * `/export` ne renvoie RIEN via l'API (il n'existe qu'en CLI), et
 * `/export file=` comme `/system backup save` exigent la permission `ftp`, que
 * le compte API `safelinkhub-api` n'a délibérément pas. Un snapshot lu section
 * par section fonctionne avec les droits actuels (read + sensitive), et
 * présente un avantage décisif : il est restaurable SÉLECTIVEMENT et entre
 * modèles différents, là où un backup binaire est verrouillé au modèle.
 *
 * Ce qui a réellement de la valeur ici, ce sont les TICKETS déjà vendus : ils
 * n'existent que sur le routeur. Si le boîtier meurt, les clients qui ont payé
 * perdent leur accès. Le reste (bridge, IP, NAT) est reconstruit par
 * l'auto-setup, qui sait le faire correctement pour chaque modèle.
 */
export const BACKUP_VERSION = 1 as const;

/**
 * Retenues par routeur ; au-delà, les plus anciennes sont purgées automatiquement
 * après chaque capture (pruneOldBackups). Fixé à 2 : on ne garde que la dernière
 * bonne sauvegarde + la précédente comme filet de sécurité.
 */
export const BACKUP_RETENTION = 2;

export type BackupSection = Record<string, string>[];

export type BackupSnapshot = {
  version: typeof BACKUP_VERSION;
  capturedAt: string;
  router: {
    name: string;
    model: string | null;
    rosVersion: string | null;
    serialNumber: string | null;
    identity: string | null;
  };
  sections: Record<string, BackupSection>;
  /**
   * Identité de la zone WiFi, capturée sous une forme NEUTRE (voir
   * wifi-compat) : le SSID et le nom DNS du portail sont ce que les clients
   * connaissent. Un rechange d'un autre modèle ne peut pas rejouer la config
   * radio brute — il peut en revanche reprendre cette identité.
   */
  identity?: {
    /** API WiFi de la SOURCE — indicatif ; la cible est détectée à la restauration. */
    wifiApi: WifiApi;
    ssid: string | null;
    /** dns-name du profil hotspot actif (l'URL du portail, ex. "yahya.ci"). */
    hotspotDnsName: string | null;
    hotspotServerName: string | null;
  };
  /**
   * Le portail captif LUI-MÊME n'est pas sauvegardable : ses fichiers vivent sur
   * la flash du routeur, et un rechange les recevrait vides. On mémorise donc
   * QUEL modèle était installé — la restauration le réinstalle depuis le SaaS,
   * ce qui repose les fichiers, le html-directory et le walled-garden. Sans ça,
   * le rechange servirait la page de connexion RouterOS par défaut.
   */
  portal?: {
    htmlDirectory: string | null;
    templateId: string | null;
    templateName: string | null;
  };
  /** Sections illisibles au moment de la capture — voir readSection. */
  warnings: string[];
};

/**
 * Sections lues. `restorable: true` = rejouée par restoreBackupToRouter ; les
 * autres sont capturées pour l'audit et la reconstruction manuelle (NAT/filter
 * référencent des interfaces propres au modèle, les rejouer à l'aveugle sur un
 * rechange d'un autre modèle produirait une config incohérente).
 */
const SECTIONS: {
  key: string;
  cmd: string;
  restorable?: boolean;
  proplist?: string[];
  /** Mots `?...` de filtrage RouterOS, appliqués côté routeur (voir mikhmonSales). */
  query?: string[];
}[] = [
  // Le trésor : codes vendus, mots de passe, profil, et surtout le commentaire
  // (MikHmon y écrit la date d'expiration absolue — voir restoreHotspotUsers).
  //
  // proplist : sur un RB951 (mono-cœur 128 Mo), lire les ~5 000 tickets en
  // renvoyant TOUS les champs fait grimper le CPU à 100 % — mesuré — et le
  // portail des clients connectés en pâtit. Les champs coûteux (bytes-in/out,
  // packets-*, uptime) sont des compteurs en LECTURE SEULE : impossibles à
  // réinjecter, donc inutiles ici. Les demander en moins réduit la lecture de
  // 41 % en octets et 37 % en durée. `dynamic` et `default` restent
  // indispensables : ils pilotent le filtrage (voir isDynamic /
  // restoreHotspotUsers), et les omettre ferait silencieusement sauvegarder
  // des entrées éphémères.
  {
    key: "hotspotUsers",
    cmd: "/ip/hotspot/user/print",
    restorable: true,
    proplist: [
      ".id",
      "name",
      "password",
      "profile",
      "server",
      "comment",
      "disabled",
      "dynamic",
      "default",
      "limit-uptime",
      "limit-bytes-total",
      "email",
      "address",
      "mac-address",
      "routes",
    ],
  },
  { key: "hotspotUserProfiles", cmd: "/ip/hotspot/user/profile/print", restorable: true },
  // Les sessions actives ne sont pas réinjectables telles quelles (RouterOS les
  // expose en lecture seule). Elles permettent toutefois de recréer, sur le
  // rechange, un accès MAC TEMPORAIRE borné par l'expiration déjà inscrite sur
  // le ticket — voir restoreActiveSessionHandover.
  {
    key: "hotspotActive",
    cmd: "/ip/hotspot/active/print",
    proplist: ["user", "mac-address", "server", "session-time-left", "login-by"],
  },
  // Les cookies (« je reviens sur le WiFi sans retaper mon code ») : le menu
  // n'a pas de `add` — vérifié : « bad command name add » — donc ils ne se
  // réinjectent pas non plus. Même `user` + `mac-address` que les sessions
  // actives : ils alimentent le MÊME relais MAC temporaire, qui rend le même
  // confort jusqu'à l'expiration du ticket.
  {
    key: "hotspotCookies",
    cmd: "/ip/hotspot/cookie/print",
    proplist: ["user", "mac-address", "expires-in"],
  },
  { key: "walledGarden", cmd: "/ip/hotspot/walled-garden/print", restorable: true },
  { key: "walledGardenIp", cmd: "/ip/hotspot/walled-garden/ip/print", restorable: true },
  /**
   * Le journal de ventes de MikHmon. Il n'a rien d'un « script » malgré la
   * table où il vit : à chaque première connexion d'un voucher, l'on-login du
   * profil écrit une ligne `/system script` dont le NOM porte toute la vente —
   * `date-|-heure-|-code-|-prix-|-ip-|-mac-|-durée-|-profil-|-expiration` — et
   * dont `owner` porte le mois ("jul2026"). Les rapports de MikHmon (recettes du
   * jour, du mois) ne lisent QUE ça. Sans cette section, le rechange démarre à
   * 0 F de recettes alors que les tickets, eux, ont bien été repris.
   *
   * `?comment=mikhmon` filtre CÔTÉ ROUTEUR : la table contient aussi les scripts
   * de l'auto-setup (export-all…), qu'il ne faut ni sauvegarder ni rejouer.
   */
  {
    key: "mikhmonSales",
    cmd: "/system/script/print",
    restorable: true,
    query: ["?comment=mikhmon"],
    // `source` porte juste la date, `policy` les droits : le reste (run-count,
    // last-started) est un compteur en lecture seule, impossible à réinjecter.
    proplist: [".id", "name", "owner", "source", "comment", "policy"],
  },
  // Capturées pour référence uniquement.
  { key: "hotspotServers", cmd: "/ip/hotspot/print" },
  { key: "hotspotServerProfiles", cmd: "/ip/hotspot/profile/print" },
  // Sert au scan de pré-vol à comparer le nombre de prises de l'ancien et du
  // rechange (voir buildRestorePlan) — pas rejoué, les noms sont propres au modèle.
  { key: "ethernet", cmd: "/interface/ethernet/print" },
  { key: "natRules", cmd: "/ip/firewall/nat/print" },
  { key: "filterRules", cmd: "/ip/firewall/filter/print" },
  { key: "ipAddresses", cmd: "/ip/address/print" },
  { key: "ipPools", cmd: "/ip/pool/print" },
  { key: "bridges", cmd: "/interface/bridge/print" },
  { key: "bridgePorts", cmd: "/interface/bridge/port/print" },
  { key: "dhcpServers", cmd: "/ip/dhcp-server/print" },
  { key: "dhcpNetworks", cmd: "/ip/dhcp-server/network/print" },
  { key: "queues", cmd: "/queue/simple/print" },
  /**
   * Restaurée SÉLECTIVEMENT (voir restoreMikhmonSchedulers) : seuls les
   * balayages d'expiration MikHmon en sortent. Les autres jobs (MIKHMON_BOOT,
   * CLEAN_JOB) appartiennent à l'auto-setup, qui les repose lui-même.
   */
  { key: "schedulers", cmd: "/system/scheduler/print", restorable: true },
];

/**
 * Les règles dynamiques sont recréées par RouterOS lui-même (walled-garden
 * résolu en IP, règles hotspot…). Les rejouer créerait des doublons statiques
 * qui ne disparaîtraient jamais ; les capturer gonfle le payload pour rien.
 */
function isDynamic(row: Record<string, string>): boolean {
  return row.dynamic === "true";
}

/**
 * Une section illisible ne fait pas échouer la sauvegarde — le jour où le
 * routeur meurt, un snapshot partiel vaut infiniment mieux que rien. Mais elle
 * doit le DIRE : un `catch(() => [])` muet rendait "0 scheduler" indiscernable
 * de "aucun scheduler", et une section vide par erreur ne se voit jamais.
 */
async function readSection(
  client: RouterOSClient,
  cmd: string,
  proplist?: string[],
  query?: string[],
): Promise<{ rows: BackupSection; error?: string }> {
  try {
    const words = [cmd];
    if (proplist) words.push(`=.proplist=${proplist.join(",")}`);
    if (query) words.push(...query);
    const rows = await client.talk(words, 45000);
    return { rows: rows.filter((r) => !isDynamic(r)) };
  } catch (err) {
    return { rows: [], error: err instanceof Error ? err.message : "lecture impossible" };
  }
}

/**
 * Respiration entre deux sections. La capture d'un gros hotspot fait grimper le
 * CPU d'un RB951 à ~100 % ; sans pause, les lectures s'enchaînent et le hotspot
 * n'a aucun créneau pour servir le portail des clients déjà connectés. C'est
 * peu cher payé : ~4 s ajoutées sur une capture nocturne.
 */
const SECTION_PAUSE_MS = 250;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Fenêtre de sauvegarde du journal de ventes : mois courant + les (months-1)
 * mois précédents. Les ventes MikHmon portent leur mois dans `owner` au format
 * MMYYYY (ex. "112026" = nov. 2026, "092026" = sept. — vérifié en prod). On ne
 * sauvegarde donc QUE ces mois (par défaut 3 : le mois en cours et les 2
 * d'avant), au lieu de tout l'historique du routeur.
 */
export function recentSalesOwnerKeys(now: Date = new Date(), months = 3): string[] {
  const keys: string[] = [];
  for (let i = 0; i < months; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    keys.push(`${mm}${d.getUTCFullYear()}`);
  }
  return keys;
}

/**
 * Lit le journal de ventes borné au mois courant + 2 précédents : une requête
 * `?owner=MMYYYY` par mois, filtrée CÔTÉ ROUTEUR (donc on ne tire pas les 8+
 * mois d'historique d'un gros routeur). Le `comment === "mikhmon"` reste un
 * garde-fou JS au cas où un autre script partagerait ce mois en `owner`.
 */
async function readMikhmonSalesWindow(
  client: RouterOSClient,
  proplist?: string[],
): Promise<{ rows: BackupSection; error?: string }> {
  const rows: BackupSection = [];
  let firstError: string | undefined;
  for (const key of recentSalesOwnerKeys()) {
    const { rows: monthRows, error } = await readSection(
      client,
      "/system/script/print",
      proplist,
      [`?owner=${key}`],
    );
    if (error && !firstError) firstError = error;
    for (const r of monthRows) if (r.comment === "mikhmon") rows.push(r);
    await pause(SECTION_PAUSE_MS);
  }
  return { rows, error: firstError };
}

/**
 * Lit tout le routeur et enregistre la sauvegarde. Ne jette pas sur une section
 * illisible : une sauvegarde partielle vaut infiniment mieux que pas de
 * sauvegarde du tout le jour où le routeur meurt.
 */
export async function captureRouterBackup(
  routerId: string,
  opts: { trigger?: "auto" | "manual" } = {},
) {
  const db = getDb();
  const [router] = await db.select().from(routers).where(eq(routers.id, routerId)).limit(1);
  if (!router) return { error: "Routeur introuvable." };

  let client: RouterOSClient;
  try {
    client = await connectToRouter(router);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Connexion au routeur impossible : ${err.message}`
          : "Connexion au routeur impossible.",
    };
  }

  try {
    const [resource] = await client
      .talk(["/system/resource/print"], 20000)
      .catch(() => [] as Record<string, string>[]);
    const [board] = await client
      .talk(["/system/routerboard/print"], 20000)
      .catch(() => [] as Record<string, string>[]);
    const [identityRow] = await client
      .talk(["/system/identity/print"], 20000)
      .catch(() => [] as Record<string, string>[]);

    const sections: Record<string, BackupSection> = {};
    const warnings: string[] = [];
    for (const section of SECTIONS) {
      // Le journal de ventes est borné au mois courant + 2 précédents ; les
      // autres sections sont lues telles quelles.
      const { rows, error } =
        section.key === "mikhmonSales"
          ? await readMikhmonSalesWindow(client, section.proplist)
          : await readSection(client, section.cmd, section.proplist, section.query);
      sections[section.key] = rows;
      if (error) warnings.push(`${section.key} : ${error}`);
      await pause(SECTION_PAUSE_MS);
    }

    const identity = await readIdentity(client, sections).catch(() => undefined);
    const portal = await readPortalInfo(router.id, sections).catch(() => undefined);

    const snapshot: BackupSnapshot = {
      version: BACKUP_VERSION,
      capturedAt: new Date().toISOString(),
      router: {
        name: router.name,
        model: resource?.["board-name"] ?? router.model ?? null,
        rosVersion: resource?.version ?? null,
        serialNumber: board?.["serial-number"] ?? null,
        identity: identityRow?.name ?? null,
      },
      sections,
      identity,
      portal,
      warnings,
    };

    const raw = Buffer.from(JSON.stringify(snapshot), "utf8");
    const payload = encodeBackup(gzipSync(raw).toString("base64"), router.orgId, "snapshot");
    const counts = Object.fromEntries(
      Object.entries(sections).map(([k, v]) => [k, v.length]),
    );

    const [row] = await db
      .insert(routerBackups)
      .values({
        orgId: router.orgId,
        routerId: router.id,
        routerName: router.name,
        model: snapshot.router.model,
        rosVersion: snapshot.router.rosVersion,
        serialNumber: snapshot.router.serialNumber,
        identity: snapshot.router.identity,
        trigger: opts.trigger ?? "manual",
        payload,
        sizeBytes: raw.length,
        counts,
      })
      .returning();

    await pruneOldBackups(router.id);

    return {
      success: true as const,
      id: row.id,
      counts,
      warnings,
      sizeBytes: raw.length,
      compressedBytes: Buffer.byteLength(payload, "utf8"),
    };
  } catch (err) {
    return {
      error: err instanceof Error ? `Sauvegarde échouée : ${err.message}` : "Sauvegarde échouée.",
    };
  } finally {
    client.close();
  }
}

/**
 * Identité de la zone WiFi : ce que les clients connaissent (le SSID auquel
 * leur téléphone se reconnecte, l'URL du portail). Volontairement lue via
 * wifi-compat plutôt que d'une section brute : la source peut être legacy et la
 * cible en ax, et seul ce couple SSID/dns-name traverse la frontière.
 */
async function readIdentity(client: RouterOSClient, sections: Record<string, BackupSection>) {
  const wifi = await readWifiState(client);
  // Le hotspot réellement actif, sans rien présumer de son nom : un routeur
  // configuré à la main n'a aucune raison de suivre nos conventions.
  const servers = sections.hotspotServers ?? [];
  const server = servers.find((s) => s.disabled !== "true") ?? servers[0];
  const profiles = sections.hotspotServerProfiles ?? [];
  const profile = server?.profile ? profiles.find((p) => p.name === server.profile) : undefined;

  return {
    wifiApi: wifi.api,
    ssid: primarySsid(wifi),
    hotspotDnsName: profile?.["dns-name"] ?? null,
    hotspotServerName: server?.name ?? null,
  };
}

/**
 * Quel portail captif ce routeur servait. Le modèle vient de la base (le SaaS
 * le mémorise à l'installation), pas du routeur : sur la flash il n'y a que des
 * fichiers, sans indication de leur origine.
 */
async function readPortalInfo(routerId: string, sections: Record<string, BackupSection>) {
  const servers = sections.hotspotServers ?? [];
  const server = servers.find((s) => s.disabled !== "true") ?? servers[0];
  const profiles = sections.hotspotServerProfiles ?? [];
  const profile = server?.profile ? profiles.find((p) => p.name === server.profile) : undefined;
  // L'override prime quand il est posé (cas de l'auto-setup) — c'est lui que le
  // hotspot sert réellement.
  const htmlDirectory =
    profile?.["html-directory-override"]?.trim() || profile?.["html-directory"]?.trim() || null;

  const db = getDb();
  // routers.captiveTemplateId d'abord : c'est la source fiable, posée à chaque
  // installation. Les bridges ne servent que de repli pour les routeurs
  // installés AVANT l'ajout de cette colonne et qui ont un bridge suivi.
  const [direct] = await db
    .select({ id: captiveTemplates.id, name: captiveTemplates.name })
    .from(routers)
    .innerJoin(captiveTemplates, eq(routers.captiveTemplateId, captiveTemplates.id))
    .where(eq(routers.id, routerId))
    .limit(1);

  const [fallback] = direct
    ? [undefined]
    : await db
        .select({ id: captiveTemplates.id, name: captiveTemplates.name })
        .from(bridges)
        .innerJoin(captiveTemplates, eq(bridges.captiveTemplateId, captiveTemplates.id))
        .where(eq(bridges.routerId, routerId))
        .limit(1);

  const row = direct ?? fallback;
  return {
    htmlDirectory,
    templateId: row?.id ?? null,
    templateName: row?.name ?? null,
  };
}

/** Ne garde que les BACKUP_RETENTION dernières sauvegardes du routeur. */
async function pruneOldBackups(routerId: string) {
  const db = getDb();
  const keep = await db
    .select({ id: routerBackups.id })
    .from(routerBackups)
    .where(eq(routerBackups.routerId, routerId))
    .orderBy(desc(routerBackups.createdAt))
    .limit(BACKUP_RETENTION);
  if (keep.length < BACKUP_RETENTION) return;
  const oldest = keep[keep.length - 1];
  const [{ createdAt } = { createdAt: null }] = await db
    .select({ createdAt: routerBackups.createdAt })
    .from(routerBackups)
    .where(eq(routerBackups.id, oldest.id))
    .limit(1);
  if (!createdAt) return;
  await db
    .delete(routerBackups)
    .where(and(eq(routerBackups.routerId, routerId), lt(routerBackups.createdAt, createdAt)));
}

export function decodeSnapshot(payload: string, orgId: string): BackupSnapshot {
  return JSON.parse(gunzipSync(Buffer.from(openBackup(payload, orgId, "snapshot"), "base64")).toString("utf8"));
}

/**
 * Champs recopiés à la restauration d'un ticket.
 *
 * `comment` est le plus important et le moins évident : MikHmon n'utilise PAS
 * limit-uptime (0 ticket sur 4 869 en avait un) — il écrit l'expiration absolue
 * dans le commentaire ("jul/18/2026 14:00:28"). Le recopier fait qu'un ticket
 * DÉJÀ EN COURS garde exactement sa date de fin sur le rechange.
 *
 * Les compteurs (uptime, bytes-in/out) sont volontairement absents : RouterOS
 * les expose en lecture seule, ils sont donc impossibles à réinjecter. Ce n'est
 * pas une perte : la validité est une date, pas un quota d'uptime.
 */
const USER_FIELDS = [
  "name",
  "password",
  "profile",
  "server",
  "comment",
  "disabled",
  "limit-uptime",
  "limit-bytes-total",
  "email",
  "address",
  "mac-address",
  "routes",
] as const;

const PROFILE_FIELDS = [
  "name",
  "shared-users",
  "rate-limit",
  "session-timeout",
  "idle-timeout",
  "keepalive-timeout",
  "status-autorefresh",
  "transparent-proxy",
  "address-list",
  "on-login",
  "on-logout",
] as const;

/**
 * Champs RÉÉCRITS sur un profil qui existe déjà sur le rechange.
 *
 * Ailleurs, « le nom existe déjà » veut dire « ne touche à rien » — pour un
 * ticket c'est vital. Pour un profil, c'est précisément ce qui cassait la
 * reprise : le rechange sort de l'auto-setup avec ses propres 01-JOUR/01-MOIS
 * aux tarifs par défaut, donc TOUS les profils de l'ancien étaient ignorés au
 * nom d'un doublon, et le rechange continuait de vendre aux prix d'usine. Or
 * `on-login` n'est pas décoratif : MikHmon y encode le tarif et la validité
 * (",remc,<prix>,<durée>,…" — voir voucher-profiles.ts), et c'est cette
 * chaîne-là que relisent et le journal de ventes et l'adoption des forfaits
 * (hotspot-profile-import.ts). La recopier est ce que « synchroniser les
 * profils » veut dire, et ça ne détruit aucun ticket : un profil n'est qu'un
 * gabarit.
 *
 * `name` est volontairement absent (c'est la clé), et les champs de RÉSEAU
 * (address-pool, parent-queue) aussi : ils nomment des objets propres au
 * matériel de l'ancien, que le rechange n'a aucune raison d'avoir.
 */
const PROFILE_SYNC_FIELDS = [
  "on-login",
  "on-logout",
  "rate-limit",
  "shared-users",
  "session-timeout",
  "idle-timeout",
  "keepalive-timeout",
] as const;

/**
 * Le balayage d'expiration. `on-event` porte le filtre `where profile="<nom>"`
 * et `policy` les droits sans lesquels il ne peut pas supprimer un ticket —
 * les deux sont indispensables, un scheduler restauré sans policy tourne mais
 * n'expire personne.
 */
const SCHEDULER_FIELDS = [
  "name",
  "interval",
  "on-event",
  "policy",
  "start-date",
  "start-time",
  "comment",
  "disabled",
] as const;

/** Le nom EST la vente (voir la section mikhmonSales) ; `owner` est le mois lu par les rapports. */
const SALES_FIELDS = ["name", "owner", "source", "comment", "policy"] as const;

function pick(row: Record<string, string>, fields: readonly string[]): string[] {
  const words: string[] = [];
  for (const f of fields) {
    const v = row[f];
    if (v === undefined || v === "") continue;
    words.push(`=${f}=${v}`);
  }
  return words;
}

export type RestoreReport = {
  section: string;
  created: number;
  skipped: number;
  /** Existait déjà et a été RÉALIGNÉ sur la sauvegarde — voir PROFILE_SYNC_FIELDS. */
  updated: number;
  /** Retiré de la cible AVANT restauration (option « remplacer »). */
  removed?: number;
  failed: { name: string; error: string }[];
};

/**
 * Avancement émis pendant une restauration, persisté par le job (backup-actions)
 * pour que le navigateur qui sonde affiche une vraie barre de progression. Les
 * tickets sont écrits un par un et c'est la phase longue : `ticketsDone` /
 * `ticketsTotal` la suivent en continu.
 */
export type RestoreProgress = {
  phase:
    | "remodel"
    | "purgeTarget"
    | "hotspotUserProfiles"
    | "hotspotUserProfileLinks"
    | "hotspotTargetBindings"
    | "hotspotRestoreVerification"
    | "mikhmonSchedulers"
    | "hotspotUsers"
    | "activeSessionHandover"
    | "mikhmonSales"
    | "walledGarden"
    | "walledGardenIp"
    | "done";
  reports: RestoreReport[];
  plan: RestorePlan;
  ticketsDone?: number;
  ticketsTotal?: number;
  /** Journal de ventes MikHmon : seconde phase longue, après les tickets. */
  salesDone?: number;
  salesTotal?: number;
};

/** Message d'une restauration arrêtée par l'opérateur (voir opts.shouldStop). */
export const RESTORE_CANCELLED = "annulée par l'opérateur";

/**
 * Tickets et ventes partent par salves de N commandes taguées (voir
 * RouterOSClient.talkBatch) : un seul aller-retour tunnel par salve au lieu
 * d'un par ligne. Un tick de progression — et un contrôle d'annulation — par
 * salve. ponytail: 25 = assez pour amortir la latence, assez petit pour qu'un
 * « Annuler » réponde en une seconde ; monter si le tunnel reste le goulot.
 */
const WRITE_BATCH = 25;

type RouterOSTalker = Pick<RouterOSClient, "talk"> & Partial<Pick<RouterOSClient, "talkBatch">>;

/** Salve taguée si le client la sait faire, sinon en série (doubles de test). */
async function talkMany(client: RouterOSTalker, commands: string[][], timeoutMs: number) {
  if (client.talkBatch) return client.talkBatch(commands, timeoutMs);
  const out: PromiseSettledResult<Record<string, string>[]>[] = [];
  for (const words of commands) {
    try {
      out.push({ status: "fulfilled", value: await client.talk(words, timeoutMs) });
    } catch (reason) {
      out.push({ status: "rejected", reason });
    }
  }
  return out;
}

const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : "Erreur inconnue");

/**
 * Rejoue une sauvegarde sur un routeur (typiquement le rechange).
 *
 * Le matériel de la cible est SCANNÉ d'abord (router-preflight) : le plan qui
 * en sort dit ce qui sera repris, adapté, ou est impossible. Les blocages
 * arrêtent la restauration — restaurer 4 800 tickets sur un routeur sans
 * hotspot ne produirait que 4 800 échecs.
 *
 * Idempotent par nom : une relance réécrit la vérité de la source sur chaque
 * ticket homonyme, ce qui corrige également les profils, serveurs et mots de
 * passe restés sur l'ancien routeur. `dryRun` compte ce qui serait fait sans
 * rien écrire.
 */
export async function restoreBackupToRouter(
  backupId: string,
  targetRouterId: string,
  opts: {
    dryRun?: boolean;
    force?: boolean;
    /**
     * REMPLACER au lieu de fusionner : retire d'abord tous les tickets, profils
     * (hors `default`), balayages MikHmon, sessions et cookies de la cible. Pour
     * un rechange qui reprend la place d'un routeur défaillant, dont les
     * anciens tickets n'ont plus de client.
     */
    purgeTarget?: boolean;
    /** Notifié après chaque section, et toutes les ~200 écritures de tickets. */
    onProgress?: (p: RestoreProgress) => void | Promise<void>;
    /**
     * Interrogé aux mêmes points que onProgress : vrai ⇒ la restauration
     * s'arrête là (erreur RESTORE_CANCELLED). Ce qui est déjà écrit reste ;
     * un nouveau passage le réaligne, c'est idempotent.
     */
    shouldStop?: () => boolean | Promise<boolean>;
  } = {},
) {
  const db = getDb();
  const [backup] = await db
    .select()
    .from(routerBackups)
    .where(eq(routerBackups.id, backupId))
    .limit(1);
  if (!backup) return { error: "Sauvegarde introuvable." };

  const [target] = await db
    .select()
    .from(routers)
    .where(eq(routers.id, targetRouterId))
    .limit(1);
  if (!target) return { error: "Routeur cible introuvable." };
  if (target.orgId !== backup.orgId) {
    return { error: "Ce routeur n'appartient pas à la même organisation que la sauvegarde." };
  }

  let snapshot: BackupSnapshot;
  try {
    snapshot = decodeSnapshot(backup.payload, backup.orgId);
  } catch {
    return { error: "Sauvegarde illisible (payload corrompu)." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(target);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Connexion au routeur cible impossible : ${err.message}`
          : "Connexion au routeur cible impossible.",
    };
  }

  const reports: RestoreReport[] = [];
  let scan: HardwareScan;
  let plan: RestorePlan;
  try {
    scan = await scanRouterHardware(client);
    plan = buildRestorePlan(snapshot, scan);
  } catch (err) {
    client.close();
    return {
      error:
        err instanceof Error
          ? `Scan du routeur cible impossible : ${err.message}`
          : "Scan du routeur cible impossible.",
    };
  }

  // Un blocage arrête l'écriture : sans hotspot sur la cible, les ~5 000 ajouts
  // de tickets échoueraient un par un. La simulation, elle, va au bout — c'est
  // justement là qu'on veut VOIR le blocage.
  if (plan.blockers.length > 0 && !opts.dryRun) {
    client.close();
    return {
      error: `Restauration refusée : ${plan.blockers.join(" ")}`,
      plan,
      blocked: true as const,
    };
  }

  // Notifie l'avancement sans jamais faire échouer la restauration : une erreur
  // de persistance du progrès ne doit pas interrompre l'écriture des tickets.
  const emit = async (p: Omit<RestoreProgress, "plan">) => {
    if (opts.onProgress) {
      try {
        await opts.onProgress({ ...p, plan });
      } catch {
        /* le suivi est best-effort */
      }
    }
    // Hors du try : l'annulation, elle, doit remonter jusqu'au catch du moteur.
    if (opts.shouldStop && (await opts.shouldStop())) throw new Error(RESTORE_CANCELLED);
  };

  const capturedProfiles = snapshot.sections.hotspotUserProfiles ?? [];
  const sourceTicketRows = (snapshot.sections.hotspotUsers ?? []).filter(
    (row) => row.name && row.default !== "true",
  );
  // Certaines (anciennes) sauvegardes n'ont PAS capturé les profils HotSpot —
  // 0 profil pour des milliers de tickets. Sans eux, aucun profil n'est créé
  // sur le rechange et les tickets ne peuvent se lier. On RECONSTRUIT donc, pour
  // chaque profil NOMMÉ référencé par un ticket et absent de la sauvegarde
  // (jamais « default », intégré, ni un ID interne « *N »), un vrai profil
  // voucher : la durée est déduite du NOM (« 1MOIS » → 30 j, « 2SEMAINES » →
  // 14 j…) et buildVoucherProfile régénère le `on-login` (tarif/validité lus par
  // MikHmon) ET le balayage d'expiration. Ainsi profils, tickets déjà vendus et
  // expiration CONCORDENT. Un nom non interprétable retombe sur un profil minimal
  // (le ticket se lie, mais sans logique d'expiration). Le tarif, absent d'une
  // sauvegarde sans profils, repart à 0 — à réajuster dans Forfaits si besoin.
  const capturedNames = new Set(
    capturedProfiles.map((p) => p.name).filter((n): n is string => !!n),
  );
  const missingProfileNames = [
    ...new Set(
      sourceTicketRows
        .map((t) => t.profile?.trim())
        .filter((p): p is string => !!p && p !== "default" && !p.startsWith("*")),
    ),
  ].filter((name) => !capturedNames.has(name));
  const syntheticProfiles: Record<string, string>[] = [];
  const syntheticSchedulers: Record<string, string>[] = [];
  for (const name of missingProfileNames) {
    const duration = inferVoucherDuration(name);
    if (!duration) {
      syntheticProfiles.push({ name });
      continue;
    }
    const vp = buildVoucherProfile({
      name,
      label: buildCustomProfileLabel(duration.amount, duration.unit),
      durationCode: buildCustomDurationCode(duration.amount, duration.unit),
    });
    const profileRow: Record<string, string> = {
      name,
      "on-login": vp.onLogin,
      "shared-users": "1",
    };
    if (vp.rateLimit) profileRow["rate-limit"] = vp.rateLimit;
    syntheticProfiles.push(profileRow);
    // Même forme que l'auto-setup (container-setup.ts) : le balayage porte le
    // NOM du profil (selectMikhmonSchedulers le relie par ce nom) et la policy
    // sans laquelle il ne pourrait pas supprimer un ticket expiré.
    syntheticSchedulers.push({
      name: vp.name,
      interval: vp.monitorInterval,
      "on-event": vp.monitorOnEvent,
      policy: "ftp,reboot,read,write,policy,test,password,sniff,sensitive,romon",
      comment: "mikhmon",
    });
  }
  const sourceProfiles = [...capturedProfiles, ...syntheticProfiles];
  // Avant de toucher le moindre profil, on s'assure que chaque ID source peut
  // déjà être traduit vers un nom de profil et le serveur cible unique. Les
  // profils peuvent encore être absents : ils seront créés à l'étape suivante.
  const sourcePreflight = prepareHotspotRestore({
    sourceProfiles,
    sourceTickets: sourceTicketRows,
    targetProfiles: [],
    targetServers: scan.hotspotServers.map((server) => ({
      name: server.name,
      disabled: "false",
      "address-pool": server.addressPool ?? "",
    })),
    allowMissingTargetProfiles: true,
  });
  if (sourcePreflight.blockers.length > 0) {
    plan.blockers.push(...sourcePreflight.blockers.filter((blocker) => !plan.blockers.includes(blocker)));
    client.close();
    return {
      error: `Restauration refusée : ${sourcePreflight.blockers.join(" ")}`,
      plan,
      blocked: true as const,
    };
  }

  try {
    await applyRemodel(client, snapshot, plan, opts.dryRun);
    if (opts.purgeTarget) {
      reports.push(await purgeTargetHotspot(client, opts.dryRun));
      await emit({ phase: "purgeTarget", reports: [...reports] });
    }
    // Ordre imposé par les dépendances : un ticket référence son profil, donc
    // les profils doivent exister d'abord, sinon RouterOS refuse le ticket.
    const profileReport = await restoreNamed(client, {
      section: "hotspotUserProfiles",
      rows: sourceProfiles,
      listCmd: "/ip/hotspot/user/profile/print",
      addCmd: "/ip/hotspot/user/profile/add",
      fields: PROFILE_FIELDS,
      updateFields: PROFILE_SYNC_FIELDS,
      updateCmd: "/ip/hotspot/user/profile/set",
      dryRun: opts.dryRun,
    });
    reports.push(profileReport);
    await emit({ phase: "hotspotUserProfiles", reports: [...reports] });
    if (profileReport.failed.length > 0) {
      return {
        error: "Restauration interrompue : un profil HotSpot n'a pas pu être synchronisé.",
        reports,
        plan,
      };
    }

    const targetProfiles = await client
      .talk(
        ["/ip/hotspot/user/profile/print", "=.proplist=.id,name,address-pool,parent-queue"],
        30000,
      )
      .catch(() => [] as BackupSection);
    // Une simulation ne crée pas le profil sur le routeur. On complète donc sa
    // vue cible pour tester les mêmes traductions sans réclamer un faux ID.
    const profilesForResolution = opts.dryRun
      ? mergeProjectedHotspotProfiles(targetProfiles, sourceProfiles)
      : targetProfiles;
    const resolvedHotspot = prepareHotspotRestore({
      sourceProfiles,
      sourceTickets: sourceTicketRows,
      targetProfiles: profilesForResolution,
      targetServers: scan.hotspotServers.map((server) => ({
        name: server.name,
        disabled: "false",
        "address-pool": server.addressPool ?? "",
      })),
    });
    if (resolvedHotspot.blockers.length > 0) {
      plan.blockers.push(...resolvedHotspot.blockers.filter((blocker) => !plan.blockers.includes(blocker)));
      return {
        error: `Restauration interrompue : ${resolvedHotspot.blockers.join(" ")}`,
        reports,
        plan,
        blocked: true as const,
      };
    }

    const bindingReport = await applyHotspotProfileBindings(
      client,
      resolvedHotspot.profileBindings,
      profilesForResolution,
      opts.dryRun,
    );
    reports.push(bindingReport);
    await emit({ phase: "hotspotTargetBindings", reports: [...reports] });
    if (bindingReport.failed.length > 0) {
      return {
        error: "Restauration interrompue : les profils n'ont pas pu être reliés au pool cible.",
        reports,
        plan,
      };
    }

    const ticketReport = await restoreResolvedHotspotUsers(
      client,
      resolvedHotspot.tickets,
      opts.dryRun,
      (done) =>
        emit({
          phase: "hotspotUsers",
          reports: [
            ...reports,
            { section: "hotspotUsers", created: done, skipped: 0, updated: 0, failed: [] },
          ],
          ticketsDone: done,
          ticketsTotal: resolvedHotspot.tickets.length,
        }),
    );
    reports.push(ticketReport);
    await emit({
      phase: "hotspotUsers",
      reports: [...reports],
      ticketsTotal: resolvedHotspot.tickets.length,
    });
    if (ticketReport.failed.length > 0) {
      return {
        error: "Restauration interrompue : un ticket n'a pas pu être réaligné sur la sauvegarde.",
        reports,
        plan,
      };
    }

    if (!opts.dryRun) {
      /* SÉQUENTIEL, jamais Promise.all : le flux API n'est pas taggé, deux
         commandes en vol se partagent les mêmes réponses — la lecture des
         profils avalait des lignes de tickets et celle des tickets repartait
         tronquée. Résultat : 32 000 « divergences » fantômes et une
         restauration interrompue après les tickets (HOTSPOT-NAMOIN, 12/09/2026). */
      const verifiedProfiles = await client.talk(
        ["/ip/hotspot/user/profile/print", "=.proplist=.id,name,address-pool,parent-queue"],
        30000,
      );
      const verifiedUsers = await client.talk(
        ["/ip/hotspot/user/print", `=.proplist=.id,${USER_FIELDS.join(",")}`],
        45000,
      );
      const mismatches = findRestoredHotspotBindingMismatches({
        bindings: resolvedHotspot.profileBindings,
        tickets: resolvedHotspot.tickets,
        targetProfiles: verifiedProfiles,
        targetUsers: verifiedUsers,
      });
      const verificationReport: RestoreReport = {
        section: "hotspotRestoreVerification",
        created: 0,
        skipped: 0,
        updated: mismatches.length === 0 ? resolvedHotspot.tickets.length : 0,
        failed: mismatches.map((error) => ({ name: "HotSpot", error })),
      };
      reports.push(verificationReport);
      await emit({ phase: "hotspotRestoreVerification", reports: [...reports] });
      if (mismatches.length > 0) {
        return {
          error: `Restauration interrompue : ${mismatches.join(" ")}`,
          reports,
          plan,
        };
      }
    }

    // Le balayage d'expiration ne vient qu'après la vérification : un scheduler
    // ne doit jamais s'exécuter sur un ticket dont la liaison reste douteuse.
    reports.push(
      await restoreMikhmonSchedulers(
        client,
        [...(snapshot.sections.schedulers ?? []), ...syntheticSchedulers],
        sourceProfiles,
        opts.dryRun,
      ),
    );
    await emit({ phase: "mikhmonSchedulers", reports: [...reports] });

    // Les clients connectés au moment de la capture ET ceux qui détiennent un
    // cookie peuvent revenir sur le nouveau routeur sans retaper leur code.
    // RouterOS ne permet pas de réinsérer une session ni un cookie (lecture
    // seule), donc on crée à la place un compte MAC temporaire, sans on-login,
    // qui s'efface à la MÊME date d'expiration que le ticket source. Les
    // sessions sans expiration explicite restent volontairement ignorées : ne
    // jamais transformer une restauration en accès illimité.
    reports.push(
      await restoreActiveSessionHandover(
        client,
        [...(snapshot.sections.hotspotActive ?? []), ...(snapshot.sections.hotspotCookies ?? [])],
        snapshot.sections.hotspotUsers ?? [],
        snapshot.sections.hotspotUserProfiles ?? [],
        opts.dryRun,
      ),
    );
    await emit({ phase: "activeSessionHandover", reports: [...reports] });

    // Après les tickets : une vente n'a de sens qu'une fois son ticket là. Comme
    // les tickets, ces lignes s'écrivent une par une et se comptent par milliers
    // — d'où le suivi d'avancement.
    const salesRows = (snapshot.sections.mikhmonSales ?? []).filter((r) => r.name);
    reports.push(
      await restoreMikhmonSales(client, salesRows, opts.dryRun, (done) =>
        emit({
          phase: "mikhmonSales",
          reports: [
            ...reports,
            { section: "mikhmonSales", created: done, skipped: 0, updated: 0, failed: [] },
          ],
          salesDone: done,
          salesTotal: salesRows.length,
        }),
      ),
    );
    await emit({ phase: "mikhmonSales", reports: [...reports], salesTotal: salesRows.length });

    reports.push(
      await restoreWalledGarden(client, snapshot.sections.walledGarden ?? [], opts.dryRun),
    );
    await emit({ phase: "walledGarden", reports: [...reports] });

    reports.push(
      await restoreWalledGardenIp(client, snapshot.sections.walledGardenIp ?? [], opts.dryRun),
    );
    await emit({ phase: "walledGardenIp", reports: [...reports] });
  } catch (err) {
    return {
      error: err instanceof Error ? `Restauration interrompue : ${err.message}` : "Restauration interrompue.",
      reports,
      plan,
    };
  } finally {
    client.close();
  }

  return { success: true as const, dryRun: !!opts.dryRun, reports, plan, scan };
}

/**
 * Applique au rechange ce que le plan a décidé — le « remodelage ».
 *
 * Ce qui NE traverse volontairement PAS la frontière entre modèles :
 *   - bridge, ports, adresses IP, NAT, filter : ils nomment des interfaces
 *     (ether2, wlan2, wifi1) qui n'existent pas à l'identique ailleurs. Un
 *     RB951 a 5 ports et wlan2, un hAP ax² a wifi1+wifi2 ; rejouer ces règles
 *     produirait une config qui référence le vide.
 *   - le conteneur MikHmon : son support (USB / flash / eMMC / tmpfs) dépend du
 *     modèle, et l'auto-setup sait déjà choisir le bon (voir device-catalog).
 *     Le refaire ici le referait mal.
 *
 * Ce qui traverse : le nom RouterOS, le SSID et le dns-name du portail —
 * l'identité que le parc et les clients connaissent — plus les tickets et
 * profils, qui ne nomment aucun matériel.
 */
async function applyRemodel(
  client: RouterOSClient,
  snapshot: BackupSnapshot,
  plan: RestorePlan,
  dryRun?: boolean,
) {
  // Le rechange prend le nom de l'ancien : pour le parc, il EST l'ancien. Le
  // prochain sync relira cette identité et renommera la ligne en base.
  if (plan.identity.willApply && plan.identity.to) {
    const res = await applyIdentity(client, plan.identity.to, dryRun);
    if (!res.applied && res.error) {
      plan.adjustments.push(`Nom RouterOS refusé : ${res.error}`);
    }
  }

  const ssid = plan.wifi.ssid?.trim();
  if (ssid && plan.wifi.targetApi !== "none") {
    const applied = await applySsid(client, ssid, { dryRun });
    for (const f of applied.failed) {
      plan.adjustments.push(`SSID refusé sur ${f.radio} : ${f.error}`);
    }
  }

  // dns-name du portail : neutre vis-à-vis du matériel, mais il faut le poser
  // sur le profil du hotspot ACTIF de la cible, dont le nom n'a aucune raison
  // de coïncider avec celui de la source.
  const dnsName = snapshot.identity?.hotspotDnsName?.trim();
  if (!dnsName || dryRun) return;

  const servers = await client
    .talk(["/ip/hotspot/print"], 20000)
    .catch(() => [] as Record<string, string>[]);
  const server = servers.find((s) => s.disabled !== "true") ?? servers[0];
  if (!server?.profile) return;
  try {
    await client.talk(
      ["/ip/hotspot/profile/set", `=numbers=${server.profile}`, `=dns-name=${dnsName}`],
      20000,
    );
    plan.adjustments.push(`Nom DNS du portail « ${dnsName} » repris sur « ${server.name} ».`);
  } catch (err) {
    plan.adjustments.push(
      `Nom DNS « ${dnsName} » refusé : ${err instanceof Error ? err.message : "erreur"}`,
    );
  }
}

/** Restaure une section identifiée par un champ "name" unique. */
async function restoreNamed(
  client: RouterOSClient,
  args: {
    section: string;
    rows: BackupSection;
    listCmd: string;
    addCmd: string;
    fields: readonly string[];
    dryRun?: boolean;
    /**
     * Fourni ⇒ un élément qui existe DÉJÀ sur la cible est réaligné sur la
     * sauvegarde au lieu d'être ignoré (voir PROFILE_SYNC_FIELDS). Omis ⇒
     * comportement historique : on n'écrase rien. Les tickets ne doivent JAMAIS
     * le recevoir — une restauration relancée écraserait alors le commentaire
     * d'expiration d'un ticket déjà repris et en cours de validité.
     */
    updateFields?: readonly string[];
    updateCmd?: string;
    /** Appelé après chaque salve écrite, avec le nombre de lignes traitées (créées + ignorées). */
    onProgress?: (processed: number) => void | Promise<void>;
  },
): Promise<RestoreReport> {
  const report: RestoreReport = {
    section: args.section,
    created: 0,
    skipped: 0,
    updated: 0,
    failed: [],
  };
  const existing = await client
    .talk([args.listCmd], 45000)
    .catch(() => [] as Record<string, string>[]);
  // On garde le .id de la cible, pas seulement son nom : c'est lui qui adresse
  // la ligne à réaligner, sans dépendre du fait que RouterOS accepte (ou pas)
  // un nom comme =numbers= sur cette table.
  const known = new Map<string, string | undefined>();
  for (const r of existing) {
    if (r.name) known.set(r.name, r[".id"]);
  }

  // Décision d'abord (sans réseau), écriture ensuite par salves.
  const writes: { name: string; words: string[]; update: boolean }[] = [];
  let processed = 0;
  for (const row of args.rows) {
    const name = row.name;
    if (!name) continue;
    processed++;
    // Le profil "default" est livré avec RouterOS : il existe toujours, et
    // tenter de le recréer échoue systématiquement.
    if (name === "default") {
      report.skipped++;
    } else if (known.has(name)) {
      const words = args.updateFields ? pick(row, args.updateFields) : [];
      const id = known.get(name);
      // Rien à réaligner (section sans updateFields, ou sauvegarde qui ne porte
      // aucun de ces champs) ⇒ on laisse la cible strictement intacte.
      if (words.length === 0 || !args.updateCmd || !id) {
        report.skipped++;
      } else if (args.dryRun) {
        report.updated++;
      } else {
        writes.push({ name, words: [args.updateCmd, `=numbers=${id}`, ...words], update: true });
      }
    } else if (args.dryRun) {
      report.created++;
      known.set(name, undefined);
    } else {
      writes.push({ name, words: [args.addCmd, ...pick(row, args.fields)], update: false });
      known.set(name, undefined);
    }
  }

  processed -= writes.length;
  for (let i = 0; i < writes.length; i += WRITE_BATCH) {
    const slice = writes.slice(i, i + WRITE_BATCH);
    const settled = await talkMany(client, slice.map((w) => w.words), 30000);
    settled.forEach((r, k) => {
      if (r.status === "rejected") report.failed.push({ name: slice[k].name, error: errorText(r.reason) });
      else if (slice[k].update) report.updated++;
      else report.created++;
    });
    processed += slice.length;
    if (args.onProgress) await args.onProgress(processed);
  }
  return report;
}

/**
 * En simulation, RouterOS n'attribue pas encore d'ID aux nouveaux profils. On
 * projette donc uniquement leur nom — jamais les références locales de la
 * source — afin de tester exactement la même résolution sans écrire.
 */
function mergeProjectedHotspotProfiles(targetProfiles: BackupSection, sourceProfiles: BackupSection) {
  const projected = new Map<string, Record<string, string>>();
  for (const profile of targetProfiles) {
    if (profile.name) projected.set(profile.name, profile);
  }
  for (const profile of sourceProfiles) {
    if (profile.name && !projected.has(profile.name)) projected.set(profile.name, { name: profile.name });
  }
  return [...projected.values()];
}


/**
 * Refixe un profil sur les objets *déjà existants* du routeur cible. Cette
 * écriture ne crée ni pool ni file : elle ne fait que relier le profil de
 * ticket à la topologie que la cible expose déjà.
 */
export async function applyHotspotProfileBindings(
  client: RouterOSTalker,
  bindings: HotspotProfileBinding[],
  targetProfiles: BackupSection,
  dryRun?: boolean,
): Promise<RestoreReport> {
  const report: RestoreReport = {
    section: "hotspotTargetBindings",
    created: 0,
    skipped: 0,
    updated: 0,
    failed: [],
  };
  const profilesByName = new Map(
    targetProfiles.filter((profile) => !!profile.name).map((profile) => [profile.name!, profile]),
  );

  for (const binding of bindings) {
    const targetProfile = profilesByName.get(binding.name);
    const id = targetProfile?.[".id"];
    if (dryRun) {
      // Un profil nouvellement projeté n'a pas encore reçu son ID RouterOS.
      // La simulation doit compter la liaison, sans la déclarer impossible.
      report.updated++;
      continue;
    }
    if (!id) {
      report.failed.push({
        name: binding.name,
        error: "Profil cible absent ou sans identifiant RouterOS.",
      });
      continue;
    }
    try {
      await client.talk(
        [
          "/ip/hotspot/user/profile/set",
          `=numbers=${id}`,
          `=address-pool=${binding.addressPool}`,
          `=parent-queue=${binding.parentQueue}`,
        ],
        30000,
      );
      report.updated++;
    } catch (err) {
      report.failed.push({
        name: binding.name,
        error: err instanceof Error ? err.message : "Erreur inconnue",
      });
    }
  }
  return report;
}

function fieldsAsWords(fields: Record<string, string>, omitName = false) {
  return Object.entries(fields)
    .filter(([field]) => !omitName || field !== "name")
    .map(([field, value]) => `=${field}=${value}`);
}

/**
 * Les tickets sont écrits un à un avec la vérité de la source. À la différence
 * de `restoreNamed`, un code homonyme est volontairement réaligné : ignorer un
 * ticket déjà présent conserverait un mot de passe, un profil ou un serveur de
 * l'ancien routeur.
 */
export async function restoreResolvedHotspotUsers(
  client: RouterOSTalker,
  tickets: ResolvedHotspotTicket[],
  dryRun?: boolean,
  onProgress?: (processed: number) => void | Promise<void>,
): Promise<RestoreReport> {
  const report: RestoreReport = {
    section: "hotspotUsers",
    created: 0,
    skipped: 0,
    updated: 0,
    failed: [],
  };
  const existing = await client
    .talk(["/ip/hotspot/user/print", "=.proplist=.id,name"], 45000)
    .catch(() => [] as Record<string, string>[]);
  const idByName = new Map(
    existing.filter((user) => !!user.name && !!user[".id"]).map((user) => [user.name!, user[".id"]!]),
  );

  const writes = tickets.map((ticket) => {
    const id = idByName.get(ticket.name);
    return {
      name: ticket.name,
      update: !!id,
      words: id
        ? ["/ip/hotspot/user/set", `=numbers=${id}`, ...fieldsAsWords(ticket.fields, true)]
        : ["/ip/hotspot/user/add", ...fieldsAsWords(ticket.fields)],
    };
  });
  if (dryRun) {
    for (const w of writes) if (w.update) report.updated++; else report.created++;
    return report;
  }

  for (let i = 0; i < writes.length; i += WRITE_BATCH) {
    const slice = writes.slice(i, i + WRITE_BATCH);
    const settled = await talkMany(client, slice.map((w) => w.words), 30000);
    settled.forEach((r, k) => {
      if (r.status === "rejected") report.failed.push({ name: slice[k].name, error: errorText(r.reason) });
      else if (slice[k].update) report.updated++;
      else report.created++;
    });
    if (onProgress) await onProgress(i + slice.length);
  }
  return report;
}

/** Relit les objets écrits et rend toute divergence exploitable dans le rapport. */
export function findRestoredHotspotBindingMismatches(args: {
  bindings: HotspotProfileBinding[];
  tickets: ResolvedHotspotTicket[];
  targetProfiles: BackupSection;
  targetUsers: BackupSection;
  now?: Date;
}) {
  const now = args.now ?? new Date();
  const mismatches: string[] = [];
  const profilesByName = new Map(
    args.targetProfiles.filter((profile) => !!profile.name).map((profile) => [profile.name!, profile]),
  );
  for (const binding of args.bindings) {
    if (profilesByName.get(binding.name)?.["address-pool"] !== binding.addressPool) {
      mismatches.push(
        `Le profil « ${binding.name} » n'est pas lié au pool cible « ${binding.addressPool} ».`,
      );
    }
  }

  const usersByName = new Map(
    args.targetUsers.filter((user) => !!user.name).map((user) => [user.name!, user]),
  );
  for (const ticket of args.tickets) {
    const targetUser = usersByName.get(ticket.name);
    /* Un ticket DÉJÀ PÉRIMÉ à la restauration est effacé par le balayage du
       profil (toutes les 2-3 min) avant même la relecture : son absence est
       le comportement attendu, pas une divergence. Les 22 tickets d'un jour
       vendus la veille de la sauvegarde bloquaient toute la suite. */
    if (!targetUser) {
      const expiry = parseExpiryComment(ticket.fields.comment ?? "");
      if (expiry && wallToDate(expiry).getTime() <= now.getTime()) continue;
    }
    if (targetUser?.profile !== ticket.profile) {
      mismatches.push(
        `Le ticket « ${ticket.name} » ne référence pas le profil cible « ${ticket.profile} ».`,
      );
    }
    if (targetUser?.server !== ticket.server) {
      mismatches.push(
        `Le ticket « ${ticket.name} » ne référence pas le serveur HotSpot cible « ${ticket.server} ».`,
      );
    }
    for (const [field, value] of Object.entries(ticket.fields)) {
      if (field === "name" || field === "profile" || field === "server") continue;
      if (targetUser?.[field] !== value) {
        mismatches.push(`Le ticket « ${ticket.name} » diffère de la sauvegarde pour « ${field} » .`);
      }
    }
  }
  return mismatches;
}

export type RecoverableHotspotSession = {
  /** Ticket d'origine, conservé pour les logs d'erreur uniquement. */
  username: string;
  /** MAC normalisé de l'appareil qui était réellement connecté. */
  macAddress: string;
  /** Profil de débit/quotas du ticket d'origine. */
  profile: string;
  /** Commentaire original, dont les 20 premiers caractères portent l'expiration. */
  comment: string;
  /** Date RouterOS à laquelle l'accès temporaire doit disparaître. */
  expiresOn: string;
  expiresAt: string;
};

function normalizeMacAddress(raw: string | undefined): string | null {
  const hex = (raw ?? "").replace(/[^0-9a-f]/gi, "").toUpperCase();
  if (hex.length !== 12) return null;
  return (hex.match(/.{2}/g) ?? []).join(":");
}

function profileNameBySourceReference(profile: string, profiles: BackupSection): string | null {
  const names = new Set(profiles.map((row) => row.name).filter((name): name is string => !!name));
  if (names.has(profile)) return profile;
  return profiles.find((row) => row[".id"] === profile)?.name ?? null;
}

/**
 * Énumère les clients à reprendre sans recopier de cookie RouterOS — son menu
 * est explicitement en lecture seule. Un accès ne sera proposé que si le
 * ticket porte déjà une expiration absolue et que son profil existe sur la
 * cible. Un MAC vu avec deux tickets est rejeté : choisir arbitrairement l'un
 * d'eux donnerait l'accès au mauvais client.
 */
export function selectRecoverableHotspotSessions(
  activeRows: BackupSection,
  sourceProfiles: BackupSection,
  sourceUsers: BackupSection,
  targetProfiles: BackupSection,
  now = new Date(),
): RecoverableHotspotSession[] {
  const sourceUserByName = new Map(
    sourceUsers.filter((user) => !!user.name && user.default !== "true").map((user) => [user.name!, user]),
  );
  const targetProfileNames = new Set(
    targetProfiles.map((profile) => profile.name).filter((name): name is string => !!name),
  );
  const byMac = new Map<string, RecoverableHotspotSession | null>();

  for (const active of activeRows) {
    const username = active.user;
    const macAddress = normalizeMacAddress(active["mac-address"]);
    if (!username || !macAddress) continue;

    const ticket = sourceUserByName.get(username);
    if (!ticket?.profile || ticket.disabled === "true") continue;
    const profile = profileNameBySourceReference(ticket.profile, sourceProfiles);
    if (!profile || !targetProfileNames.has(profile)) continue;

    const comment = ticket.comment ?? "";
    const expiry = parseExpiryComment(comment);
    if (!expiry || wallToDate(expiry).getTime() <= now.getTime()) continue;

    const candidate: RecoverableHotspotSession = {
      username,
      macAddress,
      profile,
      comment,
      expiresOn: comment.slice(0, 11),
      expiresAt: comment.slice(12, 20),
    };
    const existing = byMac.get(macAddress);
    // Une répétition exacte de la même session est sans effet ; deux tickets
    // différents pour un même MAC sont ambigus et sont donc tous deux écartés.
    if (!byMac.has(macAddress)) {
      byMac.set(macAddress, candidate);
    } else if (!existing || existing.username !== candidate.username) {
      byMac.set(macAddress, null);
    }
  }
  return [...byMac.values()].filter((session): session is RecoverableHotspotSession => !!session);
}

const SESSION_PROFILE_COPY_FIELDS = [
  "address-pool",
  "shared-users",
  "rate-limit",
  "session-timeout",
  "idle-timeout",
  "keepalive-timeout",
  "address-list",
  "transparent-proxy",
] as const;

function recoveryProfileName(profileName: string): string {
  let hash = 5381;
  for (const char of profileName) hash = ((hash << 5) + hash) ^ char.charCodeAt(0);
  const readable = profileName.replace(/[^a-z0-9-]/gi, "").slice(0, 14) || "profile";
  return `SLH-S-${readable}-${(hash >>> 0).toString(36)}`;
}

function recoverySchedulerName(macAddress: string): string {
  return `SLH-RST-${macAddress.replace(/:/g, "")}`;
}

/**
 * Reconstruit l'expérience « je reviens sur le Wi‑Fi et je suis reconnecté »
 * pour les appareils qui étaient ACTIFS à la capture. Chaque compte MAC est
 * affecté à une copie sans on-login du profil de départ (pas de nouvelle vente
 * MikHmon, pas de prolongation) et un scheduler le supprime exactement à la
 * date du ticket d'origine.
 */
async function restoreActiveSessionHandover(
  client: RouterOSClient,
  activeRows: BackupSection,
  sourceUsers: BackupSection,
  sourceProfiles: BackupSection,
  dryRun?: boolean,
): Promise<RestoreReport> {
  const targetProfiles = await client.talk(["/ip/hotspot/user/profile/print"], 45000);
  const sessions = selectRecoverableHotspotSessions(
    activeRows,
    sourceProfiles,
    sourceUsers,
    targetProfiles,
  );
  const report: RestoreReport = {
    section: "activeSessionHandover",
    created: 0,
    skipped: 0,
    updated: 0,
    failed: [],
  };
  if (sessions.length === 0) return report;
  if (dryRun) {
    report.created = sessions.length;
    return report;
  }

  // `mac` authentifie les comptes nommés par leur MAC ; `mac-cookie` maintient
  // ensuite le confort de reconnexion tant que le routeur restauré est en vie.
  await ensureMacAutoLogin(client);

  const existingUsers = await client.talk(
    ["/ip/hotspot/user/print", "=.proplist=.id,name"],
    45000,
  );
  const existingUserNames = new Set(
    existingUsers.map((user) => user.name).filter((name): name is string => !!name),
  );
  const profilesByName = new Map(
    targetProfiles.filter((profile) => !!profile.name).map((profile) => [profile.name!, profile]),
  );

  for (const session of sessions) {
    // Ne remplace jamais un compte MAC déjà existant (roaming/admin) : il est
    // déjà une source d'autorité plus récente que cette sauvegarde.
    if (existingUserNames.has(session.macAddress)) {
      report.skipped++;
      continue;
    }
    const baseProfile = profilesByName.get(session.profile);
    if (!baseProfile) {
      report.failed.push({ name: session.username, error: "Profil de session introuvable." });
      continue;
    }

    const sessionProfile = recoveryProfileName(session.profile);
    if (!profilesByName.has(sessionProfile)) {
      try {
        await client.talk([
          "/ip/hotspot/user/profile/add",
          `=name=${sessionProfile}`,
          ...pick(baseProfile, SESSION_PROFILE_COPY_FIELDS),
        ]);
        profilesByName.set(sessionProfile, { name: sessionProfile });
      } catch (err) {
        report.failed.push({
          name: session.username,
          error: err instanceof Error ? err.message : "Création du profil de session impossible.",
        });
        continue;
      }
    }

    const schedulerName = recoverySchedulerName(session.macAddress);
    const cleanupEvent = [
      `/ip hotspot active remove [find where user="${session.macAddress}"]`,
      `/ip hotspot user remove [find where name="${session.macAddress}"]`,
      `/system scheduler remove [find where name="${schedulerName}"]`,
    ].join("; ");
    try {
      await client.talk([
        "/ip/hotspot/user/add",
        `=name=${session.macAddress}`,
        `=password=${session.macAddress}`,
        `=mac-address=${session.macAddress}`,
        `=profile=${sessionProfile}`,
        `=comment=${session.comment}`,
        "=server=all",
      ]);
      await client
        .talk(["/system/scheduler/remove", `=numbers=${schedulerName}`])
        .catch(() => {});
      await client.talk([
        "/system/scheduler/add",
        `=name=${schedulerName}`,
        `=start-date=${session.expiresOn}`,
        `=start-time=${session.expiresAt}`,
        "=interval=0s",
        `=on-event=${cleanupEvent}`,
        "=policy=read,write,policy,test",
        "=comment=SafeLinkHub temporary restored session",
      ]);
      existingUserNames.add(session.macAddress);
      report.created++;
    } catch (err) {
      // Sans scheduler, le profil de reprise ne doit jamais devenir une porte
      // d'accès qui survivrait au ticket. On retire donc immédiatement le user
      // temporaire créé juste avant l'erreur éventuelle.
      await client
        .talk(["/ip/hotspot/user/remove", `=numbers=${session.macAddress}`])
        .catch(() => {});
      report.failed.push({
        name: session.username,
        error: err instanceof Error ? err.message : "Reprise de session impossible.",
      });
    }
  }
  return report;
}

/**
 * Les balayages d'expiration MikHmon — LA raison pour laquelle un ticket
 * restauré finit par expirer.
 *
 * Deux mécanismes font expirer un voucher, et un seul survit à la restauration
 * sans aide : l'`on-login` du profil pose un job à usage unique, mais seulement
 * à la PREMIÈRE connexion — un ticket déjà en cours, lui, a son expiration figée
 * dans son commentaire et ne repassera jamais par on-login. Ce qui le supprime
 * le jour venu, c'est le scheduler permanent, nommé exactement comme son profil,
 * qui balaye toutes les ~2 min les commentaires échus. La section `schedulers`
 * était capturée mais jamais rejouée : le rechange reprenait donc les tickets et
 * les gardait ÉTERNELLEMENT valides. Les clients gardaient un accès qu'ils
 * n'avaient plus payé.
 *
 * Le filtre est le nom : chez MikHmon, un balayage porte le nom de son profil.
 * Ça exclut d'office les jobs à usage unique (nommés d'après un utilisateur) et
 * ceux de l'auto-setup (MIKHMON_BOOT, CLEAN_JOB), qu'il repose lui-même et qui
 * n'ont rien à faire ici.
 */
export function selectMikhmonSchedulers(
  schedulerRows: BackupSection,
  profileRows: BackupSection,
): BackupSection {
  const profileNames = new Set(
    profileRows.map((p) => p.name).filter((n): n is string => !!n && n !== "default"),
  );
  return schedulerRows.filter((r) => !!r.name && profileNames.has(r.name));
}

/**
 * Ce que « remplacer » retire de la cible. Pure, pour être testée sans routeur.
 *
 * Restent en place : le ticket et le profil `default` (RouterOS les protège), et
 * les schedulers qui ne portent pas le nom d'un profil — MIKHMON_BOOT, CLEAN_JOB
 * et les autres jobs de l'auto-setup n'appartiennent pas aux tickets.
 */
export function selectPurgeRows(
  users: BackupSection,
  profiles: BackupSection,
  schedulers: BackupSection,
): { users: BackupSection; profiles: BackupSection; schedulers: BackupSection } {
  const keptProfiles = profiles.filter((p) => !!p.name && p.name !== "default" && p.default !== "true");
  return {
    users: users.filter((u) => !!u.name && u.default !== "true"),
    profiles: keptProfiles,
    schedulers: selectMikhmonSchedulers(schedulers, keptProfiles),
  };
}

/**
 * Vide le hotspot de la cible avant d'y reposer la sauvegarde. Sessions et
 * cookies d'abord (ils tiennent aux tickets), tickets avant profils (un profil
 * référencé refuse d'être retiré), balayages en dernier.
 */
async function purgeTargetHotspot(client: RouterOSClient, dryRun?: boolean): Promise<RestoreReport> {
  const report: RestoreReport = { section: "purgeTarget", created: 0, skipped: 0, updated: 0, removed: 0, failed: [] };
  // EN SÉQUENCE, jamais en parallèle : la connexion API n'est pas taguée (voir
  // client.ts), deux print simultanés mélangent leurs réponses — mesuré sur un
  // vidage réel : la liste des cookies a reçu des ids de tickets. Et ids seuls :
  // 6 000 tickets avec tous leurs champs sur un hAP ax², c'est long pour rien.
  const list = (cmd: string, proplist: string) =>
    client.talk([cmd, `=.proplist=${proplist}`], 60000).catch(() => [] as Record<string, string>[]);
  const actives = await list("/ip/hotspot/active/print", ".id");
  const cookies = await list("/ip/hotspot/cookie/print", ".id");
  const users = await list("/ip/hotspot/user/print", ".id,name,default");
  const profiles = await list("/ip/hotspot/user/profile/print", ".id,name,default");
  const schedulers = await list("/system/scheduler/print", ".id,name");
  const sel = selectPurgeRows(users, profiles, schedulers);
  const batches: [string, BackupSection][] = [
    ["/ip/hotspot/active/remove", actives],
    ["/ip/hotspot/cookie/remove", cookies],
    ["/ip/hotspot/user/remove", sel.users],
    ["/ip/hotspot/user/profile/remove", sel.profiles],
    ["/system/scheduler/remove", sel.schedulers],
  ];
  for (const [cmd, rows] of batches) {
    const ids = rows.map((r) => r[".id"]).filter((id): id is string => !!id);
    if (dryRun) {
      report.removed! += ids.length;
      continue;
    }
    // ponytail: par paquets de 100 ids, une commande par paquet — RouterOS
    // refuse les lignes de commande trop longues sur 5 000 tickets.
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      try {
        await client.talk([cmd, `=numbers=${chunk.join(",")}`], 60000);
        report.removed! += chunk.length;
      } catch (err) {
        report.failed.push({ name: `${cmd} (${chunk.length})`, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
  return report;
}

async function restoreMikhmonSchedulers(
  client: RouterOSClient,
  rows: BackupSection,
  profileRows: BackupSection,
  dryRun?: boolean,
): Promise<RestoreReport> {
  return restoreNamed(client, {
    section: "mikhmonSchedulers",
    rows: selectMikhmonSchedulers(rows, profileRows),
    listCmd: "/system/scheduler/print",
    addCmd: "/system/scheduler/add",
    fields: SCHEDULER_FIELDS,
    // Réaligné comme les profils, et pour la même raison : l'auto-setup a posé
    // ses propres balayages sur le rechange, or c'est celui de l'ancien qui sait
    // quelle durée il balaye.
    updateFields: SCHEDULER_FIELDS.filter((f) => f !== "name"),
    updateCmd: "/system/scheduler/set",
    dryRun,
  });
}

/**
 * Le journal de ventes MikHmon (voir la section mikhmonSales) : ce sont ces
 * lignes, et elles seules, que les rapports additionnent. Sans elles le
 * rechange affiche 0 F alors qu'il porte des milliers de tickets vendus.
 *
 * Jamais réaligné : une vente est un fait daté, pas un réglage. Si le nom existe
 * déjà, la vente est déjà là — la réécrire ne changerait rien et risquerait de
 * corrompre une ligne saine.
 */
async function restoreMikhmonSales(
  client: RouterOSClient,
  rows: BackupSection,
  dryRun?: boolean,
  onProgress?: (processed: number) => void | Promise<void>,
): Promise<RestoreReport> {
  return restoreNamed(client, {
    section: "mikhmonSales",
    rows: rows.filter((r) => r.name),
    listCmd: "/system/script/print",
    addCmd: "/system/script/add",
    fields: SALES_FIELDS,
    dryRun,
    onProgress,
  });
}

/** Walled-garden HTTP : identifié par dst-host (pas de champ "name"). */
async function restoreWalledGarden(
  client: RouterOSClient,
  rows: BackupSection,
  dryRun?: boolean,
): Promise<RestoreReport> {
  const report: RestoreReport = {
    section: "walledGarden",
    created: 0,
    skipped: 0,
    updated: 0,
    failed: [],
  };
  const existing = await client
    .talk(["/ip/hotspot/walled-garden/print"], 45000)
    .catch(() => [] as Record<string, string>[]);
  const known = new Set(existing.map((r) => `${r["dst-host"] ?? ""}|${r["dst-port"] ?? ""}`));

  for (const row of rows) {
    const host = row["dst-host"];
    if (!host) continue;
    const key = `${host}|${row["dst-port"] ?? ""}`;
    if (known.has(key)) {
      report.skipped++;
      continue;
    }
    if (dryRun) {
      report.created++;
      known.add(key);
      continue;
    }
    try {
      await client.talk(
        ["/ip/hotspot/walled-garden/add", ...pick(row, ["dst-host", "dst-port", "action", "comment"])],
        30000,
      );
      report.created++;
      known.add(key);
    } catch (err) {
      report.failed.push({ name: host, error: err instanceof Error ? err.message : "Erreur inconnue" });
    }
  }
  return report;
}

/** Walled-garden IP (HTTPS) : identifié par dst-host + protocole + port. */
async function restoreWalledGardenIp(
  client: RouterOSClient,
  rows: BackupSection,
  dryRun?: boolean,
): Promise<RestoreReport> {
  const report: RestoreReport = {
    section: "walledGardenIp",
    created: 0,
    skipped: 0,
    updated: 0,
    failed: [],
  };
  const existing = await client
    .talk(["/ip/hotspot/walled-garden/ip/print"], 45000)
    .catch(() => [] as Record<string, string>[]);
  const key = (r: Record<string, string>) =>
    `${r["dst-host"] ?? ""}|${r.protocol ?? ""}|${r["dst-port"] ?? ""}`;
  const known = new Set(existing.map(key));

  for (const row of rows) {
    if (!row["dst-host"]) continue;
    if (known.has(key(row))) {
      report.skipped++;
      continue;
    }
    if (dryRun) {
      report.created++;
      known.add(key(row));
      continue;
    }
    try {
      await client.talk(
        [
          "/ip/hotspot/walled-garden/ip/add",
          ...pick(row, ["dst-host", "protocol", "dst-port", "action", "comment"]),
        ],
        30000,
      );
      report.created++;
      known.add(key(row));
    } catch (err) {
      report.failed.push({
        name: row["dst-host"],
        error: err instanceof Error ? err.message : "Erreur inconnue",
      });
    }
  }
  return report;
}

/**
 * Scanne le rechange et rend le plan, SANS rien écrire ni tenter la moindre
 * restauration. Séparé de la simulation à dessein : simuler lit les ~5 000
 * tickets de la cible pour compter les doublons, alors que la question « ce
 * matériel peut-il reprendre l'ancien ? » se tranche en quelques commandes.
 */
export async function scanRestoreTarget(backupId: string, targetRouterId: string) {
  const db = getDb();
  const [backup] = await db
    .select()
    .from(routerBackups)
    .where(eq(routerBackups.id, backupId))
    .limit(1);
  if (!backup) return { error: "Sauvegarde introuvable." };

  const [target] = await db
    .select()
    .from(routers)
    .where(eq(routers.id, targetRouterId))
    .limit(1);
  if (!target) return { error: "Routeur cible introuvable." };
  if (target.orgId !== backup.orgId) {
    return { error: "Ce routeur n'appartient pas à la même organisation que la sauvegarde." };
  }

  let snapshot: BackupSnapshot;
  try {
    snapshot = decodeSnapshot(backup.payload, backup.orgId);
  } catch {
    return { error: "Sauvegarde illisible (payload corrompu)." };
  }

  let client: RouterOSClient;
  try {
    client = await connectToRouter(target);
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Connexion au routeur cible impossible : ${err.message}`
          : "Connexion au routeur cible impossible.",
    };
  }

  try {
    const scan = await scanRouterHardware(client);
    return { success: true as const, scan, plan: buildRestorePlan(snapshot, scan) };
  } catch (err) {
    return {
      error: err instanceof Error ? `Scan impossible : ${err.message}` : "Scan impossible.",
    };
  } finally {
    client.close();
  }
}

/** Sauvegardes d'une org, sans le payload (lourd) — pour l'affichage. */
export async function listOrgBackups(session: SessionPayload) {
  const db = getDb();
  return db
    .select({
      id: routerBackups.id,
      routerId: routerBackups.routerId,
      routerName: routerBackups.routerName,
      model: routerBackups.model,
      rosVersion: routerBackups.rosVersion,
      serialNumber: routerBackups.serialNumber,
      trigger: routerBackups.trigger,
      sizeBytes: routerBackups.sizeBytes,
      counts: routerBackups.counts,
      createdAt: routerBackups.createdAt,
      // Un routeur supprimé laisse routerId à NULL : la sauvegarde survit, et
      // c'est précisément le cas où elle sert.
      orphan: sql<boolean>`${routerBackups.routerId} is null`,
    })
    .from(routerBackups)
    .where(and(eq(routerBackups.orgId, session.orgId), await backupScope(session, routerBackups.routerId)))
    .orderBy(desc(routerBackups.createdAt));
}

/** Capture les routeurs en ligne d'un coup (cron quotidien). */
export async function captureAllOnlineRouters() {
  const db = getDb();
  const online = await db
    .select({ id: routers.id, name: routers.name })
    .from(routers)
    .where(inArray(routers.status, ["online"]));

  const results: { id: string; name: string; ok: boolean; error?: string }[] = [];
  // Séquentiel : les sondes passent toutes par le même relais, et une salve de
  // connexions API concurrentes le fait tomber (voir le health-check cron).
  for (const r of online) {
    const res = await captureRouterBackup(r.id, { trigger: "auto" });
    results.push({
      id: r.id,
      name: r.name,
      ok: "success" in res && !!res.success,
      error: "error" in res ? res.error : undefined,
    });
  }
  return results;
}
