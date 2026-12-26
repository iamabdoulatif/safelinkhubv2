import type { RouterFixKind } from "@/lib/mikrotik/router-fixes";
import { masquer } from "@/lib/mikrotik/router-observe";
import { DEPANNAGE } from "./depannage";

/**
 * La veille de Noura, partie sans base : comparer chaque relevé au précédent,
 * en tirer des constats, relire l'avis de l'IA. Les constats sont MESURÉS ici ;
 * Mistral (par n8n) n'explique que ce qui est déjà constaté.
 */
export const GENRES = {
  hors_ligne: { fr: "ne répond plus", en: "is not responding", fiches: ["Liaison et routeur hors ligne"], correctifs: [] },
  coupures: { fr: "perd souvent sa liaison", en: "keeps losing its link", fiches: ["Liaison et routeur hors ligne"], correctifs: [] },
  redemarrages: { fr: "redémarre souvent", en: "keeps restarting", fiches: ["Liaison et routeur hors ligne", "MikHmon"], correctifs: [] },
  processeur: { fr: "a son processeur saturé", en: "has a saturated processor", fiches: ["Wi-Fi et débit"], correctifs: ["throughput", "cap", "redemarrage"] },
  memoire: { fr: "manque de mémoire", en: "is low on memory", fiches: ["Wi-Fi et débit", "MikHmon"], correctifs: ["tickets-expires", "menage", "redemarrage"] },
  mikhmon: { fr: "a son MikHmon arrêté", en: "has MikHmon stopped", fiches: ["MikHmon"], correctifs: ["mikhmon-start"] },
} as const satisfies Record<string, { fr: string; en: string; fiches: string[]; correctifs: RouterFixKind[] }>;
export type Genre = keyof typeof GENRES;
export const estGenre = (v: string): v is Genre => Object.hasOwn(GENRES, v);

const JOUR = 86_400_000;
/** Une coupure de quelques minutes revient seule : ce n'est pas encore un incident. */
const COUPURE_MS = 15 * 60_000;
/** Trois relevés de suite, soit une quinzaine de minutes : un pic n'est pas une panne. */
const DE_SUITE = 3;
const SEUIL = 90;
/** L'heure de démarrage se déduit de l'uptime : elle bouge de quelques secondes d'un relevé à l'autre. */
const JEU_MS = 5 * 60_000;

export type Mesure = {
  enLigne: boolean;
  /** Date du relevé : le même relu deux fois ne compte qu'une. */
  lu: number;
  /** Dernière réponse du routeur ; `null` : jamais vu. */
  vu: number | null;
  allumeSecondes: number;
  cpu: number;
  memoire: number;
  mikhmonArrete: boolean;
};
export type Suivi = {
  lu?: number; enLigne?: boolean; demarre?: number;
  coupures: number[]; redemarrages: number[];
  cpu: number; memoire: number; mikhmon: number;
};
export type Constat = { genre: Genre; mesures: Record<string, number | string> };

export const SUIVI_VIDE: Suivi = { coupures: [], redemarrages: [], cpu: 0, memoire: 0, mikhmon: 0 };

export function observer(avant: Suivi, m: Mesure, maintenant: number): { suivi: Suivi; constats: Constat[] } {
  const recents = (dates: number[]) => dates.filter((d) => maintenant - d < JOUR);
  const s: Suivi = { ...avant, coupures: recents(avant.coupures), redemarrages: recents(avant.redemarrages) };
  if (m.lu !== avant.lu) {
    if (avant.enLigne && !m.enLigne) s.coupures.push(maintenant);
    if (m.enLigne) {
      const demarre = m.lu - m.allumeSecondes * 1000;
      if (avant.demarre !== undefined && demarre - avant.demarre > JEU_MS) s.redemarrages.push(demarre);
      s.demarre = demarre;
      s.cpu = m.cpu >= SEUIL ? s.cpu + 1 : 0;
      s.memoire = m.memoire >= SEUIL ? s.memoire + 1 : 0;
      s.mikhmon = m.mikhmonArrete ? s.mikhmon + 1 : 0;
    }
    s.lu = m.lu;
    s.enLigne = m.enLigne;
  }

  const constats: Constat[] = [];
  const minutes = m.vu === null ? 0 : Math.round((maintenant - m.vu) / 60_000);
  if (!m.enLigne && m.vu !== null && maintenant - m.vu >= COUPURE_MS) constats.push({ genre: "hors_ligne", mesures: { silence_minutes: minutes } });
  if (s.redemarrages.length >= 3) constats.push({ genre: "redemarrages", mesures: { redemarrages_24h: s.redemarrages.length } });
  // Un redémarrage coupe aussi la liaison : une seule panne, un seul incident.
  else if (s.coupures.length >= 3) constats.push({ genre: "coupures", mesures: { coupures_24h: s.coupures.length, redemarrages_24h: s.redemarrages.length } });
  if (s.cpu >= DE_SUITE) constats.push({ genre: "processeur", mesures: { cpu_pourcent: m.cpu, releves_de_suite: s.cpu } });
  if (s.memoire >= DE_SUITE) constats.push({ genre: "memoire", mesures: { memoire_utilisee_pourcent: Math.round(m.memoire), releves_de_suite: s.memoire } });
  if (s.mikhmon >= DE_SUITE) constats.push({ genre: "mikhmon", mesures: { releves_de_suite: s.mikhmon } });
  return { suivi: s, constats };
}

/** Le relais tombé fait croire que tout le parc l'est : on n'en tire rien. */
export const chuteGenerale = (avant: number, tombes: number) => tombes >= 5 && tombes > avant / 2;

/** Les fiches de dépannage utiles à ce genre de panne, et elles seules. */
export const fichesPour = (genre: Genre) =>
  DEPANNAGE.split(/^### /m).filter((f) => GENRES[genre].fiches.some((titre) => f.startsWith(`${titre}\n`))).join("\n").trim();

export type Avis = {
  cause: string; preuves: string[]; geste: string;
  confiance: "faible" | "moyenne" | "forte"; gravite: "faible" | "moyenne" | "critique";
  correctif: RouterFixKind | null;
};

/** L'avis rendu par l'IA : de la donnée à vérifier, champ par champ. `null` : à refaire. */
export function lireAvis(brut: unknown, genre: Genre): Avis | null {
  if (!brut || typeof brut !== "object") return null;
  const a = brut as Record<string, unknown>;
  const texte = (v: unknown, max: number) =>
    typeof v === "string" ? masquer(v.replace(/https?:\/\/\S+|[<>`*#[\]]/g, " ")).replace(/\s+/g, " ").trim().slice(0, max) : "";
  const cause = texte(a.cause, 300);
  const geste = texte(a.geste, 250);
  const { confiance, gravite } = a;
  if (!cause || !geste) return null;
  if (confiance !== "faible" && confiance !== "moyenne" && confiance !== "forte") return null;
  if (gravite !== "faible" && gravite !== "moyenne" && gravite !== "critique") return null;
  const permis: readonly RouterFixKind[] = GENRES[genre].correctifs;
  return {
    cause, geste, confiance, gravite,
    preuves: (Array.isArray(a.preuves) ? a.preuves : []).map((p) => texte(p, 160)).filter(Boolean).slice(0, 3),
    correctif: permis.find((c) => c === a.correctif) ?? null,
  };
}

/** L'accueil dit déjà les routeurs muets : on n'ajoute que ce qui se dégrade en silence. */
export function ajouterPoints(accueil: string, incidents: readonly { nom: string; genre: Genre }[], langue: "fr" | "en"): string {
  const points = incidents.filter((i) => i.genre !== "hors_ligne").map((i) => `${i.nom} ${GENRES[i.genre][langue]}`);
  if (points.length === 0) return accueil;
  const en = langue === "en";
  const reste = points.length - 3;
  const liste = points.slice(0, 3).join(", ") + (reste > 0 ? (en ? `, and ${reste} more` : `, et ${reste} autre${reste > 1 ? "s" : ""}`) : "");
  // La question finale change : on parle d'abord de ce qui cloche.
  const debut = accueil.replace(/[^.!]*\?\s*$/, "").trim();
  return en ? `${debut} I also noticed: ${liste}. Shall we look at it?` : `${debut} J'ai aussi remarqué ceci : ${liste}. On regarde ensemble ?`;
}
