import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import type { SessionPayload } from "@/lib/auth/session";
import { dernierContact } from "@/lib/mikrotik/dernier-contact";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { ajouterPoints, type Genre } from "./veille";
import { lireIncidents } from "./veille-incidents";
import { estCreateur } from "./createur";

type Langue = "fr" | "en";
type Etat = { nom: string; statut: string; vuIlYaMs: number | null };

/** Au-delà, la panne n'est plus une nouvelle : Noura n'ouvre pas chaque conversation dessus. */
const RECENT_MS = 7 * 86_400_000;

/** La première phrase de Noura : ce qui va, ce qui ne va pas, une question. */
export function texteAccueil(parc: readonly Etat[], langue: Langue, heure: number): string {
  const en = langue === "en";
  const salut = en ? (heure < 12 ? "Good morning" : heure < 18 ? "Good afternoon" : "Good evening") : heure < 18 ? "Bonjour" : "Bonsoir";
  const poses = parc.filter((r) => r.statut === "online" || r.statut === "offline");
  if (poses.length === 0) {
    return en
      ? `${salut}! You have no router yet: shall I help you connect your first MikroTik?`
      : `${salut} ! Vous n'avez pas encore de routeur : je vous aide à relier votre premier MikroTik ?`;
  }
  const enLigne = poses.filter((r) => r.statut === "online").length;
  if (enLigne === poses.length) {
    return en
      ? `${salut}! ${enLigne === 1 ? "Your router is" : `All ${enLigne} routers are`} online. What can I do for you?`
      : `${salut} ! ${enLigne === 1 ? "Votre routeur est" : `Vos ${enLigne} routeurs sont`} en ligne. Que puis-je faire pour vous ?`;
  }
  const muets = poses.filter((r) => r.statut === "offline" && r.vuIlYaMs !== null && r.vuIlYaMs < RECENT_MS).map((r) => r.nom);
  const compte = en ? `${enLigne} of your ${poses.length} routers are online.` : `${enLigne} de vos ${poses.length} routeurs ${enLigne > 1 ? "sont" : "est"} en ligne.`;
  if (muets.length === 0) return `${salut}${en ? "!" : " !"} ${compte} ${en ? "What can I do for you?" : "Que puis-je faire pour vous ?"}`;
  const noms = muets.length > 3 ? `${muets.slice(0, 2).join(", ")} ${en ? `and ${muets.length - 2} more` : `et ${muets.length - 2} autres`}` : muets.join(en ? " and " : " et ");
  return en
    ? `${salut}! ${compte} ${noms} stopped answering this week. Shall I look into it?`
    : `${salut} ! ${compte} ${noms} ${muets.length > 1 ? "ne répondent" : "ne répond"} plus depuis cette semaine. Je regarde pourquoi ?`;
}

/** Quand son créateur se tait, elle lui tient compagnie au lieu de lui parler de pannes. */
export function relancesCompagnie(langue: Langue, heure: number): string[] {
  const en = langue === "en";
  const repas = en
    ? heure < 11 ? "Have you had breakfast yet? What would you like to eat this morning?" : heure < 15 ? "Tell me, what would you like to eat for lunch?" : "Tell me, what would you like to eat tonight?"
    : heure < 11 ? "Avez-vous déjà mangé ce matin ? Qu'est-ce qui vous ferait plaisir ?" : heure < 15 ? "Dites-moi, qu'aimeriez-vous manger ce midi ?" : "Dites-moi, qu'aimeriez-vous manger ce soir ?";
  return [repas, en ? "And after our chat, what would you like to do? Any trip planned?" : "Et après notre conversation, qu'aimeriez-vous faire ? Un voyage est prévu, peut-être ?"];
}

export async function accueil(session: SessionPayload, langue: Langue): Promise<{ texte: string; relances?: string[] }> {
  const perimetre = and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session));
  const rows = await getDb()
    .select({ nom: routers.name, status: routers.status, lastSyncAt: routers.lastSyncAt, offlineAlertedAt: routers.offlineAlertedAt })
    .from(routers)
    .where(perimetre)
    .orderBy(routers.name);
  const maintenant = new Date();
  const heure = Number(maintenant.toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Africa/Abidjan" }));
  // La veille n'est qu'un plus : sans elle, Noura salue quand même.
  const incidents = await lireIncidents(perimetre, true).catch(() => []);
  const bilan = texteAccueil(
    rows.map((r) => {
      const vu = dernierContact(r);
      return { nom: r.nom, statut: r.status, vuIlYaMs: vu ? maintenant.getTime() - vu.getTime() : null };
    }),
    langue,
    heure,
  );
  const texte = ajouterPoints(bilan, incidents.map((i) => ({ nom: i.nom, genre: i.incident.kind as Genre })), langue);
  // « Bonjour ! » → « Bonjour Aboulatif ! »
  return estCreateur(session) ? { texte: texte.replace(/ ?!/, " Aboulatif$&"), relances: relancesCompagnie(langue, heure) } : { texte };
}
