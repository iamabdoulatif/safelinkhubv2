// « Mon ticket est bloqué » : vérifie un code sur le routeur du client et le
// rend au premier téléphone qui l'a connecté, ou au client revenu avec une
// nouvelle adresse MAC, si un autre le retient. Avec « verifier », on
// répond seulement s'il est valable, sans rien changer.
import { corsJson } from "@/lib/portal/cors";
import { debloquerTicket, verifierTicket } from "@/lib/portal/debloquer-ticket";
import { normalizeMac } from "@/lib/portal/fulfill";
import { contactsDuRouteur, routeurAvecNoura } from "@/lib/portal/noura-portail";
import { PHRASES_TICKET, POUR_LE_RESPONSABLE } from "@/lib/portal/ticket-bloque";
import { phraseContacts } from "@/lib/portal/ticket-perdu";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const code = String(body?.code ?? "").trim();
  // Pas de « : » : un compte nommé d'après une adresse MAC (itinérance) reste hors de portée.
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(code)) return corsJson({ error: "Ce code n'a pas la bonne forme. Recopiez-le tel qu'il est écrit." }, { status: 400 });

  const limite = await enforcePublicSubmissionRateLimit("portal_ticket");
  if (!limite.allowed) return corsJson({ error: "Beaucoup de vérifications en ce moment. Réessayez dans une heure." }, { status: 429 });

  const ligne = await routeurAvecNoura(slug, String(body?.routerId ?? ""), "");
  if (!ligne) return corsJson({ error: "Noura n'est pas activée sur ce Wi-Fi." }, { status: 404 });

  const mac = normalizeMac(String(body?.mac ?? ""));
  if (body?.verifier === true) {
    const r = await verifierTicket(ligne.router, code, mac);
    return corsJson({ ...r, ok: r.valable === true });
  }
  const { etat, code: exact, zone } = await debloquerTicket(ligne.router, code, mac);
  const demande = mac !== "" && (etat === "injoignable" || POUR_LE_RESPONSABLE.includes(etat));
  const contact = demande || etat === "horloge" || etat === "autre_zone" ? ` ${phraseContacts(contactsDuRouteur(ligne.router))}` : "";
  return corsJson({ etat, ok: etat === "libere" || etat === "libere_retour" || etat === "valide" || etat === "deja_connecte", code: exact, demande, texte: PHRASES_TICKET[etat] + (zone ? ` Zone : ${zone}.` : "") + contact });
}
