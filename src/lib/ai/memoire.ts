import "server-only";
import { and, desc, eq, ilike, lt, or } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { agentExchanges } from "@/lib/db/schema";
import type { SessionPayload } from "@/lib/auth/session";
import { masquerSecrets, type Echange } from "./memoire-texte";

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
    .where(and(aLui(session), motifs.length ? or(...motifs.flatMap((m) => [ilike(agentExchanges.question, m), ilike(agentExchanges.answer, m)])) : undefined))
    .orderBy(desc(agentExchanges.createdAt))
    .limit(limite);
}

export async function retenir(session: Qui, question: string, reponse: string): Promise<void> {
  const db = getDb();
  await db.insert(agentExchanges).values({ orgId: session.orgId, userId: session.userId, question: masquerSecrets(question), answer: masquerSecrets(reponse) });
  await db.delete(agentExchanges).where(lt(agentExchanges.createdAt, new Date(Date.now() - JOURS * 86_400_000)));
}

export async function oublier(session: Qui): Promise<void> {
  await getDb().delete(agentExchanges).where(aLui(session));
}
