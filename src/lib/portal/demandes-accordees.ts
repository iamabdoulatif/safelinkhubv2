import { and, desc, eq, gte } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { ticketRequests } from "@/lib/db/schema";
import { DEMANDE_MS } from "./demande-etapes";

/** Les tickets que le responsable a rendus à ce téléphone, le dernier d'abord. */
export async function codesAccordes(routerId: string, mac: string): Promise<string[]> {
  const lignes = await getDb()
    .select({ code: ticketRequests.code })
    .from(ticketRequests)
    .where(and(eq(ticketRequests.routerId, routerId), eq(ticketRequests.mac, mac), eq(ticketRequests.status, "accepted"), gte(ticketRequests.createdAt, new Date(Date.now() - DEMANDE_MS))))
    .orderBy(desc(ticketRequests.decidedAt))
    .limit(3);
  return lignes.flatMap((l) => (l.code ? [l.code] : []));
}
