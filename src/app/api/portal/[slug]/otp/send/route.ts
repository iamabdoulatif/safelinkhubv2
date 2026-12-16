// Endpoint PUBLIC appelé par le portail captif. La vérification du numéro par
// code SMS est DÉSACTIVÉE sur tout le SaaS (2026-12-01) : plus aucun code n'est
// envoyé, tout numéro valide est accepté et le portail passe droit au paiement.
// Conservé (et répond `verified`) pour que les portails DÉJÀ installés sur le
// parc, qui l'appellent encore, sautent proprement l'étape sans réinstallation.
// Le SMS du TICKET après paiement n'est pas concerné (voir fulfill.ts).
// Aucune session (c'est le client final).

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations } from "@/lib/db/schema";
import { corsJson, corsPreflight } from "@/lib/portal/cors";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { getOrgDial } from "@/lib/portal/org-dial";
import { sanitizeClientDial, toInternational } from "@/lib/portal/otp";

export function OPTIONS() {
  return corsPreflight();
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return corsJson({ error: "Corps JSON invalide." }, { status: 400 });
  }

  const limit = await enforcePublicSubmissionRateLimit("portal_sms");
  if (!limit.allowed) return corsJson({ error: limit.error }, { status: 429 });

  const db = getDb();
  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  if (!org) return corsJson({ error: "Organisation inconnue." }, { status: 404 });

  // Le portail envoie l'indicatif choisi par le client (sélecteur de pays) ;
  // repli sur celui de l'org pour les portails non ré-uploadés.
  const { dialCode: orgDial } = await getOrgDial(org.id);
  const dialCode = sanitizeClientDial(body.dialCode, orgDial);
  const phone = toInternational(String(body.phone ?? ""), dialCode);
  if (phone.length < 8) return corsJson({ error: "Numéro invalide." }, { status: 400 });

  /* VÉRIFICATION PAR CODE SMS DÉSACTIVÉE SUR TOUT LE SAAS (2026-12-01).
     On n'envoie plus aucun code : tout numéro valide est considéré vérifié et
     le portail passe droit au paiement. `/initiate` n'exige plus de code non
     plus. Réponse `verified` = le portail saute l'étape sans rien promettre.
     Le SMS DU TICKET (après paiement) n'est pas concerné — il vit dans
     fulfill.ts et reste gouverné par la passerelle de l'org. */
  return corsJson({ status: "verified" });

}
