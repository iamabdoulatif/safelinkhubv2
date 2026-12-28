/**
 * Tickets qui n'expirent pas ET ventes jamais inscrites : le `on-login` du
 * forfait est refusé par RouterOS.
 *
 * Relevé le 28/12/2026 sur RouterOS 7.25.3, reproduit sur un routeur d'essai.
 * Certaines versions de MikHmon écrivent, à la fin du script :
 *
 *     :if($cm="")do={; … /system script add … }
 *
 * Deux fautes de syntaxe (espace manquant après « :if », « ; » en trop) : le
 * script ENTIER est rejeté à chaque connexion. Le ticket garde son commentaire
 * « vc-… », n'a jamais de date de fin, et aucune vente n'est inscrite. Même
 * sans ces fautes, la condition « commentaire vide » n'est jamais vraie pour
 * un ticket « vc-… » : la vente manquerait encore.
 *
 * Le correctif pose le script du catalogue, déjà en service sur le parc.
 * Les tickets déjà entamés sont régularisés sur PREUVE (cookie, session,
 * compteur, sauvegarde) : la preuve la plus ancienne donne la date de première
 * connexion LA PLUS TARDIVE possible, donc une échéance qui ne peut que
 * favoriser le client.
 */
import { formatExpiryComment, dateToWall, parseExpiryComment, wallToDate } from "@/lib/vouchers/reconcile";
import type { RouterOSClient } from "./client";
import { expiredTickets } from "./expired-tickets";
import { isoToMikhmonComment } from "./ticket-expiry-format";
import { buildVoucherProfile } from "./voucher-profiles";

type Row = Record<string, string>;
type Talker = Pick<RouterOSClient, "talk">;

const UNITS: Record<string, number> = { w: 604_800_000, d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };

/** « 1w2d3h » → millisecondes ; null si ce n'est pas une durée RouterOS. */
export function rosDuration(text: string | undefined): number | null {
  if (!text || !/^(\d+[wdhms])+$/.test(text)) return null;
  return [...text.matchAll(/(\d+)([wdhms])/g)].reduce((sum, [, n, unit]) => sum + Number(n) * UNITS[unit], 0);
}

export type SaleProfile = { mode: string; price: number; duration: string; ms: number; plain: boolean };

/** Prix et durée inscrits par MikHmon en tête du script ; null si l'un des deux n'est pas sûr. */
export function readSaleProfile(onLogin: string | undefined): SaleProfile | null {
  const m = /^:put \(",(\w+),(\d{1,9}),(\w+),(\d{1,9}),,\w+,"\);/.exec(onLogin ?? "");
  const ms = rosDuration(m?.[3]);
  return m && ms ? { mode: m[1], price: Number(m[2]), duration: m[3], ms, plain: m[2] === m[4] } : null;
}

/** Colonne de la première faute de syntaxe, d'après RouterOS lui-même. Lecture seule. null = script valide. */
export async function syntaxErrorAt(client: Talker, script: string, timeoutMs = 20_000): Promise<number | null> {
  const [row] = await client.talk(["/console/inspect", "=request=highlight", `=input=${script}`], timeoutMs);
  if (!row?.highlight) throw new Error("Contrôle de syntaxe indisponible sur ce routeur.");
  const at = row.highlight.split(",").indexOf("error");
  return at < 0 ? null : at + 1;
}

export type BrokenProfile = {
  id: string;
  name: string;
  column: number;
  /** Script du catalogue, ou null : forfait à reprendre à la main (mode, prix ou durée non reconnus). */
  script: string | null;
};

/** Forfaits dont RouterOS refuse le script de connexion. */
export async function inspectBrokenOnLogin(client: Talker, profiles: readonly Row[]): Promise<BrokenProfile[]> {
  const broken: BrokenProfile[] = [];
  for (const p of profiles) {
    if (!p["on-login"] || !p[".id"]) continue;
    const column = await syntaxErrorAt(client, p["on-login"]);
    if (column === null) continue;
    const sale = readSaleProfile(p["on-login"]);
    const script =
      sale?.mode === "remc" && sale.plain
        ? buildVoucherProfile({ name: p.name, label: p.name, durationCode: sale.duration, price: sale.price }).onLogin
        : null;
    broken.push({ id: p[".id"], name: p.name, column, script });
  }
  return broken;
}

/** Une photo du hotspot : lecture en direct, ou sauvegarde automatique passée. */
export type HotspotSighting = { at: Date; active: readonly Row[]; cookies: readonly Row[] };

export type TicketPlan = {
  id: string;
  name: string;
  profile: string;
  comment: string;
  price: number;
  duration: string;
  mac: string;
  /** Le ticket était en service au plus tard à cet instant. */
  usedBy: Date;
  /** Échéance la plus favorable au client. */
  expiresAt: Date;
  /** `expired` : prouvé. `running` : échéance prouvée à venir. `uncertain` : a pu expirer déjà, pas prouvé. */
  state: "expired" | "running" | "uncertain";
  online: boolean;
};

export type RepairPlan = {
  now: Date;
  /** Tickets de forfaits à durée. */
  total: number;
  /** Aucune trace d'utilisation. */
  unused: number;
  /** Déjà datés par MikHmon. */
  dated: number;
  tickets: TicketPlan[];
};

const isBatch = (comment: string | undefined) => /^(vc|up)-/.test(comment ?? "");

/** Jour de création du lot, « vc-309-12.25.26-… » : un ticket n'a pas pu servir avant. */
function batchDay(comment: string): number | null {
  const m = /^\w\w-\d+-(\d\d)\.(\d\d)\.(\d\d)/.exec(comment);
  return m && Date.UTC(2000 + Number(m[3]), Number(m[1]) - 1, Number(m[2]));
}

/**
 * Ce qu'il faudrait régulariser. Fonction PURE, rien n'est écrit.
 *
 * `cookieLivesMs` : toutes les durées de cookie du routeur (portail et adresse
 * MAC). RouterOS ne dit pas laquelle s'applique : on retient la plus courte qui
 * contient le temps restant. L'autre vieillirait la preuve et couperait un
 * client à tort.
 */
export function planTicketRepair(input: {
  now: Date;
  users: readonly Row[];
  profiles: readonly Row[];
  sightings: readonly HotspotSighting[];
  cookieLivesMs: readonly number[];
}): RepairPlan {
  const { now } = input;
  const proof = new Map<string, number>();
  const macs = new Map<string, string>();
  const seen = (user: string | undefined, at: number, mac = "") => {
    if (!user) return;
    proof.set(user, Math.min(proof.get(user) ?? Infinity, at));
    if (mac && !macs.has(user)) macs.set(user, mac);
  };
  for (const s of input.sightings) {
    const at = s.at.getTime();
    for (const a of s.active) seen(a.user, at - (rosDuration(a.uptime) ?? 0), a["mac-address"]);
    for (const c of s.cookies) {
      const left = rosDuration(c["expires-in"]);
      const life = left === null ? undefined : input.cookieLivesMs.filter((ms) => ms >= left).sort((a, b) => a - b)[0];
      seen(c.user, at - (left === null || life === undefined ? 0 : life - left), c["mac-address"]);
    }
  }
  const live = input.sightings.find((s) => s.at.getTime() === now.getTime());
  const online = new Set(live?.active.map((a) => a.user));
  const sales = new Map(input.profiles.map((p) => [p.name, readSaleProfile(p["on-login"])]));
  const shared = new Map(input.profiles.map((p) => [p.name, Number(p["shared-users"] ?? 1)]));

  const plan: RepairPlan = { now, total: 0, unused: 0, dated: 0, tickets: [] };
  for (const u of input.users) {
    const sale = sales.get(u.profile);
    // Durée cumulée (limit-uptime), compte coupé, système ou sans lot : jamais concerné.
    if (!sale || sale.mode !== "remc" || !sale.plain || u["limit-uptime"] || u.disabled === "true" || u.dynamic === "true" || u.default === "true") continue;
    if (!u[".id"] || !u.name) continue;
    if (!isBatch(u.comment)) {
      if (parseExpiryComment(isoToMikhmonComment(u.comment ?? "") ?? u.comment ?? "")) { plan.total++; plan.dated++; }
      continue;
    }
    plan.total++;
    // Le compteur additionne les appareils connectés ensemble : on le divise.
    const devices = shared.get(u.profile);
    const uptime = rosDuration(u.uptime);
    if (uptime) seen(u.name, now.getTime() - (devices ? uptime / devices : 0));
    const oldest = proof.get(u.name);
    // Première connexion à l'instant : le script du routeur est peut-être en train de dater le ticket.
    if (oldest === undefined || now.getTime() - oldest < 60_000) { plan.unused++; continue; }
    const made = batchDay(u.comment);
    // Preuve plus vieille que le lot : impossible, donc sans valeur. On repart de maintenant.
    const at = made !== null && oldest < made ? now.getTime() : oldest;
    const end = at + sale.ms;
    plan.tickets.push({
      id: u[".id"], name: u.name, profile: u.profile, comment: u.comment, price: sale.price, duration: sale.duration,
      mac: macs.get(u.name) ?? "", usedBy: new Date(at), expiresAt: new Date(end),
      state: end <= now.getTime() ? "expired" : made !== null && made + sale.ms > now.getTime() ? "running" : "uncertain",
      online: online.has(u.name),
    });
  }
  return plan;
}

const SEP = "-|-";

/** La vente telle que MikHmon l'aurait inscrite à la première connexion. */
export function missingSale(t: TicketPlan): { name: string; owner: string; source: string } {
  const [day, time] = formatExpiryComment(dateToWall(t.usedBy)).split(" ");
  return {
    name: [day, time, t.name, String(t.price), "", t.mac, t.duration, t.profile, t.comment].join(SEP),
    owner: day.slice(0, 3) + day.slice(7),
    source: day,
  };
}

/** Commentaire d'un ticket coupé : jamais une date en tête, sinon le balayage SUPPRIMERAIT le compte. */
export const closedComment = (t: TicketPlan) =>
  `slh-expire ${formatExpiryComment(dateToWall(t.expiresAt))} | ${t.comment}`;

/** Codes des tickets déjà au journal des ventes du routeur. */
export async function soldTickets(client: Talker): Promise<Set<string>> {
  const journal = await client.talk(["/system/script/print", "?comment=mikhmon", "=.proplist=name"], 60_000);
  return new Set(journal.map((s) => s.name?.split(SEP)[2] ?? ""));
}

export type RepairReport = { profiles: number; sales: number; closed: number; dated: number; skipped: number; failed: string[] };

/**
 * Écrit le plan sur le routeur. Rejouable : un ticket dont le commentaire a
 * changé depuis le plan est laissé, une vente déjà au journal n'est pas réécrite.
 * La vente passe AVANT le ticket : une coupure ne peut pas perdre un revenu.
 */
export async function applyTicketRepair(client: Talker, plan: RepairPlan, broken: readonly BrokenProfile[], withSales = true, timeoutMs = 30_000): Promise<RepairReport> {
  const report: RepairReport = { profiles: 0, sales: 0, closed: 0, dated: 0, skipped: 0, failed: [] };
  const sold = withSales ? await soldTickets(client) : new Set<string>();
  const users = await client.talk(["/ip/hotspot/user/print", "=.proplist=.id,name,comment,disabled"], 90_000);
  const current = new Map(users.map((u) => [u[".id"], u]));
  const closed = new Set<string>();

  for (const t of plan.tickets) {
    const u = current.get(t.id);
    if (u?.name !== t.name || u.comment !== t.comment || u.disabled === "true") { report.skipped++; continue; }
    try {
      if (withSales && !sold.has(t.name)) {
        const sale = missingSale(t);
        await client.talk(["/system/script/add", `=name=${sale.name}`, `=owner=${sale.owner}`, `=source=${sale.source}`, "=comment=mikhmon"], timeoutMs);
        sold.add(t.name);
        report.sales++;
      }
      if (t.state === "expired") {
        await client.talk(["/ip/hotspot/user/set", `=.id=${t.id}`, "=disabled=yes", `=comment=${closedComment(t)}`], timeoutMs);
        closed.add(t.name);
        report.closed++;
      } else {
        await client.talk(["/ip/hotspot/user/set", `=.id=${t.id}`, `=comment=${formatExpiryComment(dateToWall(t.expiresAt))}`], timeoutMs);
        report.dated++;
      }
    } catch (err) {
      report.failed.push(`${t.profile} : ${err instanceof Error ? err.message : err}`);
    }
  }
  // Le cookie d'abord : sinon le téléphone rouvre aussitôt sa session.
  for (const menu of ["/ip/hotspot/cookie", "/ip/hotspot/active"]) {
    if (closed.size === 0) break;
    for (const row of await client.talk([`${menu}/print`, "=.proplist=.id,user"], timeoutMs)) {
      if (!closed.has(row.user)) continue;
      await client.talk([`${menu}/remove`, `=.id=${row[".id"]}`], timeoutMs).catch((err: Error) => {
        if (!/no such item/i.test(err.message)) report.failed.push(`${menu} : ${err.message}`);
      });
    }
  }
  for (const p of broken) {
    if (!p.script) { report.failed.push(`${p.name} : script à reprendre à la main`); continue; }
    try {
      await client.talk(["/ip/hotspot/user/profile/set", `=.id=${p.id}`, `=on-login=${p.script}`], timeoutMs);
      report.profiles++;
    } catch (err) {
      report.failed.push(`${p.name} : ${err instanceof Error ? err.message : err}`);
    }
  }
  return report;
}

/** Heure du routeur, convention « heure murale écrite comme de l'UTC » de reconcile.ts. */
export function routerNow(clock: Row | undefined): Date | null {
  const text = `${clock?.date} ${clock?.time}`;
  const wall = parseExpiryComment(isoToMikhmonComment(text) ?? text);
  return wall && wallToDate(wall);
}

/**
 * Lit le routeur et prépare le plan. Lecture seule. null = horloge fausse :
 * aucune échéance ne serait fiable.
 * `past` : sauvegardes passées de CE routeur, datées en temps réel.
 */
export async function readRepairPlan(client: Talker, past: readonly HotspotSighting[]): Promise<{ plan: RepairPlan; broken: BrokenProfile[] } | null> {
  const read = (path: string, fields: string) => client.talk([`${path}/print`, `=.proplist=${fields}`], 60_000);
  const [clock] = await read("/system/clock", "date,time");
  const now = routerNow(clock);
  if (!now || !expiredTickets([], clock)) return null;
  // Les sauvegardes sont en heure UTC, le routeur en heure locale.
  const shift = now.getTime() - Date.now();
  const profiles = await read("/ip/hotspot/user/profile", ".id,name,on-login,shared-users,mac-cookie-timeout");
  const servers = await read("/ip/hotspot/profile", "http-cookie-lifetime");
  const lives = [...profiles.map((p) => p["mac-cookie-timeout"]), ...servers.map((p) => p["http-cookie-lifetime"])];
  const active = await read("/ip/hotspot/active", "user,uptime,mac-address");
  const cookies = await read("/ip/hotspot/cookie", "user,expires-in,mac-address");
  const users = await read("/ip/hotspot/user", ".id,name,profile,comment,uptime,limit-uptime,disabled,dynamic,default");
  const plan = planTicketRepair({
    now, users, profiles,
    cookieLivesMs: lives.map(rosDuration).filter((ms): ms is number => !!ms),
    sightings: [{ at: now, active, cookies }, ...past.map((s) => ({ ...s, at: new Date(s.at.getTime() + shift) }))],
  });
  return { plan, broken: await inspectBrokenOnLogin(client, profiles) };
}

/** Le compte rendu de « Réparer l'affichage des ventes ». */
export function salesReportSummary(r: { refused: number; total: number; fixed: number; failed: number }): string {
  if (r.refused > 0)
    return `${r.refused} forfait(s) n'inscrivent aucune vente, leur script est refusé. Utilisez « Réparer l’expiration et les ventes ». Ventes déjà au journal : ${r.total}.`;
  if (r.total === 0) return "Aucune vente au journal de ce routeur : il n'y a rien à afficher.";
  if (r.failed > 0) return `${r.total} vente(s) au journal, ${r.fixed} remise(s) au bon format, ${r.failed} refusée(s) par le routeur. Totaux SafeLinkHub refaits.`;
  return `${r.total} vente(s) au journal, ${r.fixed} remise(s) au bon format. Totaux SafeLinkHub refaits. Rechargez votre rapport.`;
}
