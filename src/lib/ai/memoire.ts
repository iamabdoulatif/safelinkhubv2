import "server-only";
import { and, desc, eq, ilike, lt, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { agentExchanges } from "@/lib/db/schema";
import type { SessionPayload } from "@/lib/auth/session";
import { MAX_ACQUIS, masquerSecrets, type Echange } from "./memoire-texte";

/* Une mémoire par PERSONNE et par compte : un collègue ne relit pas les
   questions d'un autre, et changer d'organisation ne mélange rien. */
type Qui = Pick<SessionPayload, "userId" | "orgId">;
const aLui = (s: Qui) => and(eq(agentExchanges.userId, s.userId), eq(agentExchanges.orgId, s.orgId));
const JOURS = 90;

/** Du plus récent au plus ancien ; `mots` : l'un d'eux dans la question ou la réponse. */
export async function lireEchanges(session: Qui, limite: number, mots: readonly string[] = []): Promise<Echange[]> {
  const motifs = mots.map((m) => `%${m.replace(/[\\%_]/g, "\\$&")}%`);
  return getDb()
    .select({ question: agentExchanges.question, reponse: agentExchanges.answer, le: agentExchanges.createdAt })
    .from(agentExchanges)
    .where(and(aLui(session), eq(agentExchanges.durable, false), motifs.length ? or(...motifs.flatMap((m) => [ilike(agentExchanges.question, m), ilike(agentExchanges.answer, m)])) : undefined))
    .orderBy(desc(agentExchanges.createdAt))
    .limit(limite);
}

export async function retenir(session: Qui, question: string, reponse: string): Promise<void> {
  const db = getDb();
  await db.insert(agentExchanges).values({ orgId: session.orgId, userId: session.userId, question: masquerSecrets(question), answer: masquerSecrets(reponse) });
  await db.delete(agentExchanges).where(and(eq(agentExchanges.durable, false), lt(agentExchanges.createdAt, new Date(Date.now() - JOURS * 86_400_000))));
}

/** Ses apprentissages : ce que l'utilisateur lui a demandé de retenir, du plus ancien au plus récent. */
export async function lireAcquis(session: Qui): Promise<string[]> {
  const rows = await getDb()
    .select({ fait: agentExchanges.question })
    .from(agentExchanges)
    .where(and(aLui(session), eq(agentExchanges.durable, true)))
    .orderBy(agentExchanges.createdAt)
    .limit(MAX_ACQUIS);
  return rows.map((r) => r.fait);
}

/** `false` : la liste est pleine. */
export async function apprendre(session: Qui, fait: string): Promise<boolean> {
  const net = masquerSecrets(fait);
  const acquis = await lireAcquis(session);
  if (acquis.includes(net)) return true;
  if (acquis.length >= MAX_ACQUIS) return false;
  await getDb().insert(agentExchanges).values({ orgId: session.orgId, userId: session.userId, question: net, answer: "", durable: true });
  return true;
}

/** `false` : aucun apprentissage ne porte exactement ce texte. */
export async function desapprendre(session: Qui, fait: string): Promise<boolean> {
  const retires = await getDb()
    .delete(agentExchanges)
    .where(and(aLui(session), eq(agentExchanges.durable, true), eq(agentExchanges.question, fait)))
    .returning({ id: agentExchanges.id });
  return retires.length > 0;
}

/** Échanges et apprentissages. */
export async function oublier(session: Qui): Promise<void> {
  await getDb().delete(agentExchanges).where(aLui(session));
}
