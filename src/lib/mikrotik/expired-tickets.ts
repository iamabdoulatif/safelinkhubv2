/**
 * Tickets dont la date d'expiration est passée mais qui occupent encore le
 * routeur (balayage arrêté, profil « notice », date au format ISO).
 *
 * La date vit dans le commentaire du compte. L'heure de référence est celle du
 * ROUTEUR, comme pour le balayage de MikHmon : c'est lui qui l'a écrite.
 */
import { parseExpiryComment, wallKey, wallToDate } from "@/lib/vouchers/reconcile";
import type { RouterOSClient } from "./client";
import { isoToMikhmonComment } from "./ticket-expiry-format";

type Row = Record<string, string>;

const toWall = (text: string) => parseExpiryComment(isoToMikhmonComment(text) ?? text);

/**
 * Les comptes périmés. Un ticket jamais utilisé (« vc-… »), une note, une date
 * illisible ou un compte du système n'en font jamais partie.
 * `null` : horloge du routeur illisible ou fausse de plus d'un jour ; on ne
 * supprime rien sur une heure en laquelle on ne peut pas croire.
 */
export function expiredTickets(users: readonly Row[], clock: Row | undefined, now = new Date()): Row[] | null {
  const local = toWall(`${clock?.date} ${clock?.time}`);
  if (!local || Math.abs(wallToDate(local).getTime() - now.getTime()) > 86_400_000) return null;
  const limit = wallKey(local);
  return users.filter((u) => {
    const expiry = toWall(u.comment ?? "");
    return u.dynamic !== "true" && u.default !== "true" && expiry !== null && wallKey(expiry) < limit;
  });
}

export async function readExpiredTickets(client: RouterOSClient, timeoutMs = 60_000): Promise<Row[] | null> {
  const [clock] = await client.talk(["/system/clock/print", "=.proplist=date,time"], timeoutMs);
  return expiredTickets(await client.talk(["/ip/hotspot/user/print", "=.proplist=.id,name,profile,comment,dynamic,default"], timeoutMs), clock);
}

export type ComptesProfil = { profil: string; total: number; jamais_utilises: number; en_cours: number; expires: number | null; utilises_sans_date: number; desactives: number };

/**
 * Les tickets comptés profil par profil, les plus nombreux d'abord. `expires`
 * vaut `null` quand l'horloge du routeur est fausse : ils sont alors dans
 * `en_cours`, faute de pouvoir les distinguer.
 */
export function ticketsParProfil(users: readonly Row[], clock: Row | undefined, now = new Date()): ComptesProfil[] {
  const perimes = expiredTickets(users, clock, now);
  const vus = new Set(perimes);
  const profils = new Map<string, ComptesProfil>();
  for (const u of users) {
    if (u.dynamic === "true" || u.default === "true") continue;
    const profil = u.profile || "default";
    const c = profils.get(profil) ?? { profil, total: 0, jamais_utilises: 0, en_cours: 0, expires: perimes && 0, utilises_sans_date: 0, desactives: 0 };
    profils.set(profil, c);
    c.total++;
    if (u.disabled === "true") c.desactives++;
    if (vus.has(u)) c.expires!++;
    else if (toWall(u.comment ?? "")) c.en_cours++;
    else if (u.uptime && u.uptime !== "0s") c.utilises_sans_date++;
    else c.jamais_utilises++;
  }
  return [...profils.values()].sort((a, b) => b.total - a.total || a.profil.localeCompare(b.profil));
}

export type ExpiredPreview = {
  total: number;
  connectes: number;
  /** Les plus anciens d'abord. `fin` : heure du routeur, écrite comme de l'UTC. */
  tickets: { nom: string; forfait: string; fin: string; connecte: boolean }[];
};
const MAX_APERCU = 200;

/** Ce que removeExpiredTickets supprimerait maintenant, sans rien toucher. */
export async function previewExpiredTickets(client: RouterOSClient): Promise<ExpiredPreview | null> {
  const expired = await readExpiredTickets(client);
  if (!expired) return null;
  const actifs = new Set((await client.talk(["/ip/hotspot/active/print", "=.proplist=user"], 60_000)).map((r) => r.user));
  const tickets = expired
    .map((u) => ({ nom: u.name, forfait: u.profile ?? "", fin: wallToDate(toWall(u.comment)!).toISOString(), connecte: actifs.has(u.name) }))
    .sort((a, b) => a.fin.localeCompare(b.fin));
  return { total: tickets.length, connectes: tickets.filter((t) => t.connecte).length, tickets: tickets.slice(0, MAX_APERCU) };
}

/**
 * Supprime par paquets. RouterOS s'arrête au premier identifiant déjà parti
 * (« no such item », vérifié en 7.25) après avoir retiré les précédents : le
 * paquet est alors repris un par un, et un compte absent vaut un compte retiré.
 */
async function removeAll(client: RouterOSClient, menu: string, rows: readonly Row[]): Promise<number> {
  let removed = 0;
  const ids = rows.map((r) => r[".id"]).filter(Boolean);
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const whole = await client.talk([`${menu}/remove`, `=.id=${batch.join(",")}`], 60_000).then(() => true, () => false);
    if (whole) {
      removed += batch.length;
      continue;
    }
    for (const id of batch) {
      removed += await client.talk([`${menu}/remove`, `=.id=${id}`], 20_000).then(() => 1, (err: Error) => (/no such item/i.test(err.message) ? 1 : 0));
    }
  }
  return removed;
}

const freeMb = async (client: RouterOSClient) => {
  const [r] = await client.talk(["/system/resource/print", "=.proplist=free-memory"], 20_000);
  return Math.round(Number(r?.["free-memory"] ?? 0) / 1_048_576);
};

export type ExpiredCleanup = { found: number; removed: number; freeBefore: number; freeAfter: number };

/** Retire les comptes périmés, leurs sessions et leurs cookies. Le journal des ventes n'est pas touché. */
export async function removeExpiredTickets(client: RouterOSClient): Promise<ExpiredCleanup | null> {
  const expired = await readExpiredTickets(client);
  if (!expired) return null;
  const freeBefore = await freeMb(client);
  const removed = await removeAll(client, "/ip/hotspot/user", expired);
  const names = new Set(expired.map((u) => u.name));
  for (const menu of ["/ip/hotspot/active", "/ip/hotspot/cookie"]) {
    const rows = await client.talk([`${menu}/print`, "=.proplist=.id,user"], 60_000).catch(() => [] as Row[]);
    await removeAll(client, menu, rows.filter((r) => names.has(r.user)));
  }
  return { found: expired.length, removed, freeBefore, freeAfter: await freeMb(client) };
}
