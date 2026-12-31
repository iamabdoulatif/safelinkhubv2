import { and, asc, desc, eq, gte, ilike, inArray, lt, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { ticketDevices, ticketRequests } from "@/lib/db/schema";
import type { RouterOSClient } from "@/lib/mikrotik/client";
import type { FicheAppareil } from "./appareils";
import { connexionsDuJournal, ecritures, estUnTicket, type Connexion } from "./ticket-bloque";

/**
 * Carnet « quel téléphone utilise quel ticket ». Écrit au passage du contrôle de
 * santé et du relevé des ventes, sur leur connexion déjà ouverte : aucun script
 * n'est posé sur le routeur, et Noura n'a plus à lire le journal des ventes.
 * Un nom d'appareil peut contenir un prénom : 45 jours au plus, effacé par n8n.
 */
const JOURS = 45;
const RELEVE_MS = 4 * 60_000;
/** ponytail: en mémoire ; un redémarrage relève une fois de trop, sans effet. */
const releves = new Map<string, number>();

export async function noterAppareils(client: RouterOSClient, routerId: string, actifs: Record<string, string>[], timeoutMs: number): Promise<void> {
  if (Date.now() - (releves.get(routerId) ?? 0) < RELEVE_MS) return;
  const lignes = new Map<string, { routerId: string; code: string; mac: string; name: string | null }>();
  for (const a of actifs) {
    const mac = (a["mac-address"] ?? "").toUpperCase();
    if (mac && estUnTicket(a.user)) lignes.set(`${a.user} ${mac}`, { routerId, code: a.user, mac, name: null });
  }
  if (lignes.size === 0) return;
  releves.set(routerId, Date.now());
  const baux = await client.talk(["/ip/dhcp-server/lease/print", "=.proplist=mac-address,host-name"], timeoutMs).catch(() => []);
  const noms = new Map(baux.map((b) => [(b["mac-address"] ?? "").toUpperCase(), b["host-name"]?.slice(0, 64) || null]));
  const valeurs = [...lignes.values()].map((l) => ({ ...l, name: noms.get(l.mac) ?? null }));
  for (let i = 0; i < valeurs.length; i += 500) {
    await getDb()
      .insert(ticketDevices)
      .values(valeurs.slice(i, i + 500))
      .onConflictDoUpdate({
        target: [ticketDevices.routerId, ticketDevices.mac, ticketDevices.code],
        set: { lastSeenAt: sql`now()`, name: sql`coalesce(excluded.name, ${ticketDevices.name})` },
      });
  }
}

/** Le journal des ventes, déjà lu par le relevé : la vraie date de première connexion. */
export async function noterConnexions(routerId: string, journal: (string | undefined)[]): Promise<void> {
  const valeurs = connexionsDuJournal(journal, new Date(), JOURS).map((c) => ({ routerId, code: c.code, mac: c.mac, firstSeenAt: c.quand, lastSeenAt: c.quand }));
  for (let i = 0; i < valeurs.length; i += 500) {
    await getDb()
      .insert(ticketDevices)
      .values(valeurs.slice(i, i + 500))
      .onConflictDoUpdate({
        target: [ticketDevices.routerId, ticketDevices.mac, ticketDevices.code],
        set: { firstSeenAt: sql`excluded.first_seen_at` },
        // Relu chaque heure : rien n'est réécrit quand rien n'a changé.
        setWhere: sql`excluded.first_seen_at < ${ticketDevices.firstSeenAt}`,
      });
  }
}

const FICHE = { code: ticketDevices.code, mac: ticketDevices.mac, name: ticketDevices.name, lastSeenAt: ticketDevices.lastSeenAt } as const;
const recent = () => gte(ticketDevices.lastSeenAt, new Date(Date.now() - JOURS * 86_400_000));

/** Les tickets utilisés par cette adresse, le dernier d'abord. */
export const fichesDeLAdresse = (routerId: string, mac: string): Promise<FicheAppareil[]> =>
  getDb().select(FICHE).from(ticketDevices).where(and(eq(ticketDevices.routerId, routerId), eq(ticketDevices.mac, mac), recent())).orderBy(desc(ticketDevices.lastSeenAt)).limit(20);

/** Le premier téléphone à avoir connecté ce ticket ; "" si personne. */
export async function premierTelephone(routerId: string, code: string): Promise<string> {
  const [f] = await getDb().select({ mac: ticketDevices.mac }).from(ticketDevices).where(and(eq(ticketDevices.routerId, routerId), eq(ticketDevices.code, code))).orderBy(asc(ticketDevices.firstSeenAt)).limit(1);
  return f?.mac ?? "";
}

/** Le code écrit au milieu d'une phrase, s'il a déjà servi ici : « iphone12 » n'en est pas un. */
export async function codeDansMessage(routerId: string, message: string): Promise<string | null> {
  const mots = (message.match(/[A-Za-z0-9._-]{4,32}/g) ?? []).filter((m) => /\d/.test(m) && estUnTicket(m)).slice(0, 4);
  for (const c of mots.flatMap(ecritures)) if (await premierTelephone(routerId, c)) return c;
  return null;
}

/** Toutes les connexions du dernier mois : un ticket de revendeur dure un mois au plus. */
export const connexionsRecentes = (routerId: string): Promise<Connexion[]> =>
  getDb()
    .select({ code: ticketDevices.code, mac: ticketDevices.mac, quand: ticketDevices.firstSeenAt })
    .from(ticketDevices)
    .where(and(eq(ticketDevices.routerId, routerId), gte(ticketDevices.lastSeenAt, new Date(Date.now() - 31 * 86_400_000))));

/** Les tickets utilisés par des appareils du même nom. */
export const fichesDuNom = (routerId: string, name: string): Promise<FicheAppareil[]> =>
  getDb()
    .select(FICHE)
    .from(ticketDevices)
    .where(and(eq(ticketDevices.routerId, routerId), ilike(ticketDevices.name, name.replace(/[\\%_]/g, "\\$&")), recent()))
    .orderBy(desc(ticketDevices.lastSeenAt))
    .limit(60);

/** Le dernier téléphone de chacun de ces tickets. */
export async function appareilsDesTickets(routerId: string, codes: string[]): Promise<Map<string, FicheAppareil>> {
  if (codes.length === 0) return new Map();
  const fiches = await getDb().select(FICHE).from(ticketDevices).where(and(eq(ticketDevices.routerId, routerId), inArray(ticketDevices.code, codes))).orderBy(ticketDevices.lastSeenAt);
  return new Map(fiches.map((f) => [f.code, f]));
}

/** Ménage de nuit, lancé par n8n : on ne garde pas les traces des clients. */
export async function menageAppareils(): Promise<void> {
  const db = getDb();
  await db.delete(ticketDevices).where(lt(ticketDevices.lastSeenAt, new Date(Date.now() - JOURS * 86_400_000)));
  await db.delete(ticketRequests).where(lt(ticketRequests.createdAt, new Date(Date.now() - 90 * 86_400_000)));
}
