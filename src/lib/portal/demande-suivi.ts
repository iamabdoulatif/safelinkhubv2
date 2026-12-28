import { and, eq, gte, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers, ticketRequests } from "@/lib/db/schema";
import { isOrgSmsEnabled, sendOrgSms } from "@/lib/sms/send";
import { DEMANDE_MS, etapeDue, type Etape } from "./demande-etapes";
import { prevenirResponsable } from "./demande-ticket";
import { getOrgDial } from "./org-dial";
import { toInternational } from "./otp";

/**
 * Suivi des demandes de tickets, cadencé par n8n (docs/n8n/demandes-tickets.md).
 * n8n ne reçoit que des identifiants : ni code, ni numéro, ni message. Chaque
 * étape est prise UNE fois en base avant d'envoyer, même si n8n rejoue.
 */
const ESSAIS = 3;

const COLONNES = {
  id: ticketRequests.id,
  status: ticketRequests.status,
  step: ticketRequests.step,
  attempts: ticketRequests.attempts,
  phone: ticketRequests.phone,
  clientNotifiedAt: ticketRequests.clientNotifiedAt,
  createdAt: ticketRequests.createdAt,
} as const;

/** Lecture seule : ce qu'il y a à faire maintenant. */
export async function etapesDues(): Promise<{ id: string; etape: Etape }[]> {
  const lignes = await getDb()
    .select(COLONNES)
    .from(ticketRequests)
    .where(
      or(
        eq(ticketRequests.status, "open"),
        and(
          inArray(ticketRequests.status, ["accepted", "refused"]),
          isNotNull(ticketRequests.phone),
          isNull(ticketRequests.clientNotifiedAt),
          gte(ticketRequests.createdAt, new Date(Date.now() - DEMANDE_MS)),
        ),
      ),
    )
    .orderBy(ticketRequests.createdAt)
    .limit(200);
  return lignes.flatMap((d) => {
    const etape = etapeDue(d);
    return etape ? [{ id: d.id, etape }] : [];
  }).slice(0, 20);
}

export type Resultat = "fait" | "deja_fait" | "a_reprendre" | "inconnu";

export async function executerEtape(id: string, etape: Etape): Promise<Resultat> {
  const db = getDb();
  const [d] = await db
    .select({ ...COLONNES, router: { name: routers.name, orgId: routers.orgId } })
    .from(ticketRequests)
    .innerJoin(routers, eq(routers.id, ticketRequests.routerId))
    .where(eq(ticketRequests.id, id))
    .limit(1);
  if (!d) return "inconnu";

  // L'application envoie la première alerte tout de suite, sans attendre n8n.
  const due = etapeDue(d) ?? (d.status === "open" && d.step === 0 ? "alerte" : null);
  if (due !== etape) return "deja_fait";

  // `prendre` réserve l'étape : la condition ne passe que pour le premier appel.
  const prendre = async (valeurs: Partial<typeof ticketRequests.$inferInsert>, tant: ReturnType<typeof eq>) =>
    (await db.update(ticketRequests).set(valeurs).where(and(eq(ticketRequests.id, id), eq(ticketRequests.status, d.status), tant)).returning({ id: ticketRequests.id })).length > 0;

  if (etape === "expirer") return (await prendre({ status: "expired" }, eq(ticketRequests.step, d.step))) ? "fait" : "deja_fait";

  if (etape === "client") {
    if (!(await prendre({ clientNotifiedAt: new Date() }, isNull(ticketRequests.clientNotifiedAt)))) return "deja_fait";
    return conclure(await prevenirClient(d.router, d.phone!, d.status === "accepted"), { clientNotifiedAt: null });
  }

  if (!(await prendre({ step: d.step + 1 }, eq(ticketRequests.step, d.step)))) return "deja_fait";
  return conclure(await prevenirResponsable(d.router, etape === "rappel").catch(() => false), { step: d.step });

  /** Échec d'envoi : l'étape redevient à faire, trois essais au plus. */
  async function conclure(parti: boolean, annuler: Partial<typeof ticketRequests.$inferInsert>): Promise<Resultat> {
    const reprendre = !parti && d.attempts + 1 < ESSAIS;
    await db
      .update(ticketRequests)
      .set({ attempts: parti ? 0 : sql`${ticketRequests.attempts} + 1`, ...(reprendre && annuler) })
      .where(eq(ticketRequests.id, id));
    return reprendre ? "a_reprendre" : "fait";
  }
}

/** Le code n'est pas dans le message : le numéro n'a pas été vérifié. */
async function prevenirClient(router: { name: string; orgId: string }, phone: string, accepte: boolean): Promise<boolean> {
  try {
    // SMS coupés par l'exploitant : rien à envoyer, le client voit la réponse au portail.
    if (!(await isOrgSmsEnabled(router.orgId))) return true;
    const { dialCode } = await getOrgDial(router.orgId);
    const to = phone.trim().startsWith("+") ? phone.replace(/\D/g, "") : toInternational(phone, dialCode);
    if (to.length < 10 || to.length > 15) return true;
    const content = accepte
      ? `Wi-Fi ${router.name} : votre ticket est retrouve. Reconnectez-vous a ce Wi-Fi, touchez Noura, puis "Chercher avec ce telephone".`
      : `Wi-Fi ${router.name} : le responsable n'a pas reconnu votre ticket. Voyez avec lui directement.`;
    return (await sendOrgSms({ orgId: router.orgId, to, content })).ok;
  } catch {
    return false;
  }
}
