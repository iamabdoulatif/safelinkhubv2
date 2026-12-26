// Diffusion WhatsApp aux organisations (superadmin).
//
// Deux voies, le même contenu :
//   1. lien wa.me prêt à envoyer (clic → WhatsApp s'ouvre, l'opérateur envoie) ;
//   2. envoi automatique via l'API WhatsApp de Kapso (si configurée).
//
// Aucun secret n'est codé en dur : l'API lit KAPSO_API_KEY, WHATSAPP_PHONE_ID
// et (pour un envoi « à froid ») WHATSAPP_TEMPLATE_NAME — un modèle APPROUVÉ par
// Meta est obligatoire hors fenêtre de 24 h. Sans ces variables, seule la voie
// wa.me (manuelle) fonctionne.
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, routers, users } from "@/lib/db/schema";
import { toInternationalDigits, type WhatsappRecipient } from "./whatsapp-shared";

// Les bouts purs (type, helpers sans BD) vivent dans whatsapp-shared.ts pour
// que le composant client puisse les importer sans tirer la BD. Réexportés ici
// par commodité pour les appelants serveur.
export { toInternationalDigits, waMeLink, defaultBroadcastMessage, type WhatsappRecipient } from "./whatsapp-shared";

/** Organisations ayant au moins un routeur MikHmon (mot de passe posé) + leur numéro. */
export async function getWhatsappRecipients(): Promise<WhatsappRecipient[]> {
  const db = getDb();
  const rows = await db
    .select({
      orgId: organizations.id,
      orgName: organizations.name,
      dialCode: sql<string | null>`(select phone_dial_code from users where org_id = ${organizations.id} order by created_at limit 1)`,
      whatsapp: sql<string | null>`(select whatsapp from users where org_id = ${organizations.id} order by created_at limit 1)`,
      phone: sql<string | null>`(select phone from users where org_id = ${organizations.id} order by created_at limit 1)`,
      mikhmonRouters: sql<number>`count(${routers.id})::int`,
    })
    .from(organizations)
    .innerJoin(
      routers,
      and(eq(routers.orgId, organizations.id), isNotNull(routers.mikhmonAdminPasswordEncrypted)),
    )
    .groupBy(organizations.id, organizations.name)
    .orderBy(organizations.name);

  void users; // référencé par les sous-requêtes SQL ci-dessus.
  return rows.map((r) => {
    const number = r.whatsapp ?? r.phone ?? null;
    return {
      orgId: r.orgId,
      orgName: r.orgName,
      digits: toInternationalDigits(number, r.dialCode),
      display: number ? `${r.dialCode ? r.dialCode + " " : ""}${number}` : null,
      mikhmonRouters: r.mikhmonRouters,
    };
  });
}

export type WhatsappSendResult = { ok: boolean; error?: string; configured: boolean; messageId?: string };

/** API WhatsApp de la plateforme (Kapso) branchée ? WHATSAPP_PHONE_ID = phone_number_id Kapso. */
export function isWhatsappConfigured(): boolean {
  return Boolean(process.env.KAPSO_API_KEY && process.env.WHATSAPP_PHONE_ID);
}

/** Envoi WhatsApp via Kapso. Modèle approuvé requis pour un envoi à froid (hors fenêtre de 24 h). */
export async function sendWhatsappCloud(
  digits: string,
  message: string | string[], // tableau = un paramètre {{n}} du modèle par case
  opts: { template?: string } = {},
): Promise<WhatsappSendResult> {
  const apiKey = process.env.KAPSO_API_KEY;
  const phoneId = process.env.WHATSAPP_PHONE_ID;
  const template = opts.template ?? process.env.WHATSAPP_TEMPLATE_NAME;
  const lang = process.env.WHATSAPP_TEMPLATE_LANG || "fr";
  if (!apiKey || !phoneId) {
    return { ok: false, configured: false, error: "KAPSO_API_KEY / WHATSAPP_PHONE_ID absents." };
  }
  // Avec modèle approuvé : notification à froid. Sinon texte (fenêtre 24 h only).
  const body = template
    ? {
        messaging_product: "whatsapp",
        to: digits,
        type: "template",
        template: {
          name: template,
          language: { code: lang },
          components: [{ type: "body", parameters: [message].flat().map((text) => ({ type: "text", text })) }],
        },
      }
    : { messaging_product: "whatsapp", to: digits, type: "text", text: { body: [message].flat().join(" ") } };
  try {
    // Kapso relaie l'API Meta à l'identique (même corps, même réponse).
    const res = await fetch(`https://api.kapso.ai/meta/whatsapp/v24.0/${phoneId}/messages`, {
      method: "POST",
      headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      return { ok: false, configured: true, error: data.error?.message ?? `HTTP ${res.status}` };
    }
    const data = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[] };
    return { ok: true, configured: true, messageId: data.messages?.[0]?.id };
  } catch (err) {
    return { ok: false, configured: true, error: err instanceof Error ? err.message : "Envoi impossible." };
  }
}
