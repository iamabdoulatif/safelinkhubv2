import { and, desc, eq, gte } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { ticketRequests, users, type routers } from "@/lib/db/schema";
import { sendNoticeEmail } from "@/lib/auth/email";
import { sendAlertExtras, wantsAlertEmail } from "@/lib/notifications/notification-delivery";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { DEMANDE_MS } from "./demande-etapes";
import { executerEtape } from "./demande-suivi";

/**
 * « Demander au responsable ». Un ticket MikHmon ne porte ni nom ni numéro : sans
 * le même téléphone ni le code, rien ne prouve à qui il est, et répondre sur une
 * date ou un forfait donnerait le ticket d'un autre. Un humain tranche donc.
 */

const recente = () => gte(ticketRequests.createdAt, new Date(Date.now() - DEMANDE_MS));

export async function creerDemande(
  router: typeof routers.$inferSelect,
  d: { mac: string; code: string | null; message: string; phone: string | null },
): Promise<{ id: string } | { error: string }> {
  const db = getDb();
  const [ouverte] = await db
    .select({ id: ticketRequests.id })
    .from(ticketRequests)
    .where(and(eq(ticketRequests.routerId, router.id), eq(ticketRequests.mac, d.mac), eq(ticketRequests.status, "open"), recente()))
    .limit(1);
  const contenu = { typedCode: d.code, message: d.message, phone: d.phone };
  if (ouverte) {
    // Il précise sa demande : pas de deuxième ligne ni de deuxième alerte.
    await db.update(ticketRequests).set(contenu).where(eq(ticketRequests.id, ouverte.id));
    return ouverte;
  }
  const permis =
    (await enforcePublicSubmissionRateLimit("portal_demande", `${router.id}:${d.mac}`)).allowed &&
    (await enforcePublicSubmissionRateLimit("portal_demande_zone", router.id)).allowed;
  if (!permis) return { error: "Vous avez déjà envoyé plusieurs demandes aujourd'hui." };
  const [cree] = await db
    .insert(ticketRequests)
    .values({ orgId: router.orgId, routerId: router.id, mac: d.mac, ...contenu })
    .returning({ id: ticketRequests.id });
  // n8n rattrape cette alerte si elle échoue ou si le serveur redémarre ici (demande-suivi.ts).
  void executerEtape(cree.id, "alerte").catch(() => {});
  return cree;
}

/** true = parti, ou rien à envoyer par e-mail (canal coupé par le responsable). */
export async function prevenirResponsable(router: { name: string; orgId: string }, rappel: boolean): Promise<boolean> {
  const texte = `${router.name} : un client ${rappel ? "attend toujours" : "demande"} votre aide pour son ticket. Ouvrez la page Tickets pour répondre.`;
  await sendAlertExtras(router.orgId, "ticket_request", `SafeLinkHub : ${texte}`);
  if (!(await wantsAlertEmail(router.orgId, "ticket_request"))) return true;
  const membres = await getDb()
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.orgId, router.orgId), eq(users.emailVerified, true)));
  // Un envoi par membre : leurs adresses ne se voient pas entre elles.
  const partis = await Promise.all(
    membres.map((m) => sendNoticeEmail(m.email, rappel ? "rappel, un client attend son ticket" : "un client demande son ticket", "Un client attend votre réponse", [texte], "Voir la demande", "/admin/vouchers").catch(() => false)),
  );
  return membres.length === 0 || partis.some(Boolean);
}

/** Suivi par le client. Le code n'est pas rendu ici : c'est la borne qui reconnaît le téléphone. */
export async function suivreDemande(id: string) {
  const [d] = await getDb()
    .select({ status: ticketRequests.status })
    .from(ticketRequests)
    .where(and(eq(ticketRequests.id, id), recente()))
    .limit(1);
  return d?.status ?? null;
}

/** Les tickets que le responsable a rendus à ce téléphone, le dernier d'abord. */
export async function codesAccordes(routerId: string, mac: string): Promise<string[]> {
  const lignes = await getDb()
    .select({ code: ticketRequests.code })
    .from(ticketRequests)
    .where(and(eq(ticketRequests.routerId, routerId), eq(ticketRequests.mac, mac), eq(ticketRequests.status, "accepted"), recente()))
    .orderBy(desc(ticketRequests.decidedAt))
    .limit(3);
  return lignes.flatMap((l) => (l.code ? [l.code] : []));
}
