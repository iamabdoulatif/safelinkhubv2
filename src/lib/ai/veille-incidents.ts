import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { nouraIncidents, nouraSuivi, routers } from "@/lib/db/schema";
import { dernierContact } from "@/lib/mikrotik/dernier-contact";
import { ROUTER_FIXES } from "@/lib/mikrotik/router-fixes";
import { chuteGenerale, estGenre, fichesPour, GENRES, lireAvis, observer, SUIVI_VIDE, type Mesure } from "./veille";

const JOUR = 86_400_000;
/** Un avis demandé et jamais rendu (n8n ou Mistral en panne) se redemande après ce délai. */
const REPRISE_MS = 10 * 60_000;
const MAX_ESSAIS = 3;
/** Un correctif appliqué est jugé sur ce délai. */
const EFFET_MS = JOUR;

/**
 * Après chaque contrôle de santé : ouvre, met à jour et ferme les incidents.
 * Uniquement en base : aucun routeur n'est contacté, aucune IA non plus.
 */
export async function surveiller(): Promise<{ ouverts: number; fermes: number } | { ignore: string }> {
  const db = getDb();
  const maintenant = new Date();
  const rows = await db
    .select({ r: routers, suivi: nouraSuivi.etat })
    .from(routers)
    .leftJoin(nouraSuivi, eq(nouraSuivi.routerId, routers.id))
    .where(inArray(routers.status, ["online", "offline"]));
  const enLigneAvant = rows.filter((x) => x.suivi?.enLigne);
  if (chuteGenerale(enLigneAvant.length, enLigneAvant.filter((x) => x.r.status === "offline").length)) return { ignore: "chute générale : liaison du serveur suspecte" };

  const dejaLa = await db.select().from(nouraIncidents).where(isNull(nouraIncidents.closedAt));
  let ouverts = 0;
  let fermes = 0;
  for (const { r, suivi } of rows) {
    if (!r.lastSyncAt) continue;
    const mesure: Mesure = {
      enLigne: r.status === "online", lu: r.lastSyncAt.getTime(), vu: dernierContact(r)?.getTime() ?? null,
      allumeSecondes: r.uptimeSeconds ?? 0, cpu: r.cpuLoad ?? 0, memoire: Number(r.memoryUsage ?? 0),
      mikhmonArrete: Boolean(r.mikhmonImage) && r.mikhmonContainerRunning === false,
    };
    const vu = observer(suivi ?? SUIVI_VIDE, mesure, maintenant.getTime());
    await db.insert(nouraSuivi).values({ routerId: r.id, etat: vu.suivi }).onConflictDoUpdate({ target: nouraSuivi.routerId, set: { etat: vu.suivi } });

    const siens = dejaLa.filter((i) => i.routerId === r.id);
    for (const { genre, mesures } of vu.constats) {
      const connu = siens.find((i) => i.kind === genre);
      if (connu) {
        await db.update(nouraIncidents).set({ measures: mesures, lastSeenAt: maintenant }).where(eq(nouraIncidents.id, connu.id));
        continue;
      }
      // Muet depuis des semaines : ce n'est plus une nouvelle.
      if (genre === "hors_ligne" && maintenant.getTime() - (mesure.vu ?? 0) > 7 * JOUR) continue;
      await db.insert(nouraIncidents).values({ routerId: r.id, kind: genre, measures: mesures }).onConflictDoNothing();
      ouverts++;
    }
    const finis = siens.filter((i) => !vu.constats.some((c) => c.genre === i.kind)).map((i) => i.id);
    if (finis.length) await db.update(nouraIncidents).set({ closedAt: maintenant }).where(inArray(nouraIncidents.id, finis));
    fermes += finis.length;
  }
  await db.delete(nouraIncidents).where(lt(nouraIncidents.closedAt, new Date(maintenant.getTime() - 180 * JOUR)));
  return { ouverts, fermes };
}

/** Ce que les correctifs ont réellement donné sur ce genre de panne, tous routeurs confondus : des comptes, aucun nom. */
async function experience(genre: string) {
  const jugeable = or(isNotNull(nouraIncidents.closedAt), lt(nouraIncidents.fixedAt, new Date(Date.now() - EFFET_MS)));
  const reussi = sql<number>`count(*) filter (where ${nouraIncidents.closedAt} <= ${nouraIncidents.fixedAt} + interval '24 hours')`.mapWith(Number);
  return getDb()
    .select({ correctif: nouraIncidents.fix, essais: count(), resolus_en_24h: reussi })
    .from(nouraIncidents)
    .where(and(eq(nouraIncidents.kind, genre), isNotNull(nouraIncidents.fix), jugeable))
    .groupBy(nouraIncidents.fix);
}

/** Pour n8n : jusqu'à cinq incidents à expliquer, réservés dix minutes. Sans nom, adresse ni donnée de client. */
export async function prendreIncidents() {
  const db = getDb();
  const maintenant = new Date();
  const libres = db
    .select({ id: nouraIncidents.id })
    .from(nouraIncidents)
    .where(and(
      isNull(nouraIncidents.closedAt), isNull(nouraIncidents.advice), lt(nouraIncidents.attempts, MAX_ESSAIS),
      or(isNull(nouraIncidents.claimedAt), lt(nouraIncidents.claimedAt, new Date(maintenant.getTime() - REPRISE_MS))),
    ))
    .orderBy(desc(nouraIncidents.openedAt))
    .limit(5)
    .for("update", { skipLocked: true });
  const pris = await db
    .update(nouraIncidents)
    .set({ claimedAt: maintenant, attempts: sql`${nouraIncidents.attempts} + 1` })
    .where(inArray(nouraIncidents.id, libres))
    .returning();

  return Promise.all(pris.filter((i) => estGenre(i.kind)).map(async (i) => {
    const genre = i.kind as keyof typeof GENRES;
    const [r] = await db.select().from(routers).where(eq(routers.id, i.routerId)).limit(1);
    const [{ n: avant }] = await db.select({ n: count() }).from(nouraIncidents)
      .where(and(eq(nouraIncidents.routerId, i.routerId), eq(nouraIncidents.kind, genre), isNotNull(nouraIncidents.closedAt)));
    const [{ n: voisins }] = await db.select({ n: count() }).from(nouraIncidents).innerJoin(routers, eq(routers.id, nouraIncidents.routerId))
      .where(and(eq(routers.orgId, r.orgId), eq(nouraIncidents.kind, genre), isNull(nouraIncidents.closedAt), gte(nouraIncidents.openedAt, new Date(i.openedAt.getTime() - 3_600_000))));
    return {
      id: i.id,
      constat: `Le routeur ${GENRES[genre].fr}.`,
      mesures: i.measures,
      routeur: {
        modele: r.model, liaison: r.connectionMethod, internet: r.linkType ?? "inconnu", clients_au_dernier_releve: r.activeUsers,
        cpu_pourcent: r.cpuLoad, memoire_utilisee_pourcent: Math.round(Number(r.memoryUsage ?? 0)), numero_de_serie_bloque: Boolean(r.serialBlocked),
        mikhmon_sur_cle_usb: r.mikhmonRootDir ? /usb/i.test(r.mikhmonRootDir) : false,
      },
      deja_arrive_sur_ce_routeur: avant,
      autres_routeurs_du_compte_touches_en_meme_temps: Math.max(0, voisins - 1),
      experience: await experience(genre),
      fiches: fichesPour(genre),
      correctifs_permis: GENRES[genre].correctifs.map((c) => ({ code: c, nom: ROUTER_FIXES[c].label, effet: ROUTER_FIXES[c].effet })),
    };
  }));
}

/** L'avis revient de n8n. Le premier rendu gagne ; un avis mal formé sera redemandé. */
export async function rendreAvis(id: string, brut: unknown): Promise<"ok" | "inconnu" | "refuse"> {
  const db = getDb();
  const [i] = await db.select().from(nouraIncidents).where(eq(nouraIncidents.id, id)).limit(1);
  if (!i || !estGenre(i.kind)) return "inconnu";
  const avis = lireAvis(brut, i.kind);
  if (!avis) return "refuse";
  await db.update(nouraIncidents).set({ advice: avis }).where(and(eq(nouraIncidents.id, id), isNull(nouraIncidents.advice)));
  return "ok";
}

/** Ce que Noura lit : les incidents en cours, et ceux finis depuis une semaine. */
export function lireIncidents(perimetre: SQL | undefined, seulementEnCours = false) {
  const enCours = isNull(nouraIncidents.closedAt);
  return getDb()
    .select({ nom: routers.name, incident: nouraIncidents })
    .from(nouraIncidents)
    .innerJoin(routers, eq(routers.id, nouraIncidents.routerId))
    .where(and(perimetre, seulementEnCours ? enCours : or(enCours, gte(nouraIncidents.closedAt, new Date(Date.now() - 7 * JOUR)))))
    .orderBy(sql`${nouraIncidents.closedAt} is not null`, desc(nouraIncidents.openedAt))
    .limit(30);
}
