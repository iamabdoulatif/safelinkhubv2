"use server";

import { and, desc, eq, gte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { routers, ticketRequests } from "@/lib/db/schema";
import { requireCapability } from "@/lib/auth/session";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { libererPourLeClient, ticketsSansTelephone } from "./debloquer-ticket";
import { nomLisible } from "./appareils";
import { DEMANDE_MS } from "./demande-etapes";
import { estUnTicket, PHRASES_TICKET, type TicketPossible } from "./ticket-bloque";

export type DemandeClient = { id: string; zone: string; message: string; phone: string | null; typedCode: string | null; appareil: string | null; probable: string | null; createdAt: Date };

const REFUS = "Votre rôle ne permet pas de gérer les tickets.";
const CLOSE = "Cette demande est déjà traitée ou trop ancienne.";
const MUET = "Le routeur ne répond pas. Vérifiez qu'il est en ligne, puis réessayez.";

/** Demandes ouvertes des zones de ce membre. */
export async function listerDemandes(): Promise<DemandeClient[]> {
  const session = await requireCapability("tickets");
  if (!session) return [];
  const lignes = await getDb()
    .select({
      id: ticketRequests.id,
      zone: routers.name,
      message: ticketRequests.message,
      phone: ticketRequests.phone,
      typedCode: ticketRequests.typedCode,
      device: ticketRequests.device,
      probable: ticketRequests.suggestedCode,
      createdAt: ticketRequests.createdAt,
    })
    .from(ticketRequests)
    .innerJoin(routers, eq(routers.id, ticketRequests.routerId))
    .where(and(eq(ticketRequests.orgId, session.orgId), eq(ticketRequests.status, "open"), gte(ticketRequests.createdAt, new Date(Date.now() - DEMANDE_MS)), await scopeRoutersClause(session)))
    .orderBy(desc(ticketRequests.createdAt))
    .limit(30);
  return lignes.map(({ device, ...d }) => ({ ...d, appareil: nomLisible(device) }));
}

async function ouvrir(id: string) {
  const session = await requireCapability("tickets");
  if (!session) return { error: REFUS };
  const [ligne] = await getDb()
    .select({ demande: ticketRequests, router: routers })
    .from(ticketRequests)
    .innerJoin(routers, eq(routers.id, ticketRequests.routerId))
    .where(and(eq(ticketRequests.id, id), eq(ticketRequests.orgId, session.orgId), eq(ticketRequests.status, "open"), gte(ticketRequests.createdAt, new Date(Date.now() - DEMANDE_MS)), await scopeRoutersClause(session)))
    .limit(1);
  return ligne ? { ...ligne, session } : { error: CLOSE };
}

/** Les tickets encore bons dont le téléphone n'est plus sur ce Wi-Fi. */
export async function ticketsPossibles(id: string): Promise<{ error: string } | { tickets: TicketPossible[] }> {
  const d = await ouvrir(id);
  if ("error" in d) return { error: d.error! };
  try {
    return { tickets: await ticketsSansTelephone(d.router, d.demande.device) };
  } catch (e) {
    console.error("[demande-ticket] lecture", d.router.id, e);
    return { error: MUET };
  }
}

async function fermer(id: string, status: "accepted" | "refused", userId: string, code: string | null) {
  // `open` dans la condition : deux membres qui répondent ensemble ne se contredisent pas.
  const faites = await getDb()
    .update(ticketRequests)
    .set({ status, code, decidedBy: userId, decidedAt: new Date() })
    .where(and(eq(ticketRequests.id, id), eq(ticketRequests.status, "open")))
    .returning({ id: ticketRequests.id });
  revalidatePath("/admin/vouchers");
  return faites.length > 0;
}

/** Rend ce ticket au client : détaché de l'ancien appareil, puis affiché sur son téléphone. */
export async function accepterDemande(id: string, saisi: string): Promise<{ error: string } | { success: true }> {
  const code = saisi.trim();
  if (!estUnTicket(code)) return { error: "Indiquez le code du ticket à rendre." };
  const d = await ouvrir(id);
  if ("error" in d) return { error: d.error! };
  try {
    const r = await libererPourLeClient(d.router, code, d.demande.mac);
    if (!["valide", "libere", "deja_connecte", "mot_de_passe"].includes(r.etat)) return { error: PHRASES_TICKET[r.etat] };
    return (await fermer(id, "accepted", d.session.userId, r.code)) ? { success: true } : { error: CLOSE };
  } catch (e) {
    console.error("[demande-ticket] accord", d.router.id, e);
    return { error: MUET };
  }
}

export async function refuserDemande(id: string): Promise<{ error: string } | { success: true }> {
  const d = await ouvrir(id);
  if ("error" in d) return { error: d.error! };
  return (await fermer(id, "refused", d.session.userId, null)) ? { success: true } : { error: CLOSE };
}
