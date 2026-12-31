// « J'ai perdu mon ticket », même téléphone : retrouve le dernier ticket encore
// bon que cet appareil a utilisé, papier ou en ligne. Avec « deconnecte », dit
// aussi pourquoi la connexion s'est coupée.
import { corsJson } from "@/lib/portal/cors";
import { ticketDuTelephone, type TicketDuTelephone } from "@/lib/portal/debloquer-ticket";
import { normalizeMac } from "@/lib/portal/fulfill";
import { contactsDuRouteur, routeurAvecNoura } from "@/lib/portal/noura-portail";
import { nomLisible } from "@/lib/portal/appareils";
import { estUnTicket } from "@/lib/portal/ticket-bloque";
import { phraseContacts } from "@/lib/portal/ticket-perdu";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

const PHRASES: Record<TicketDuTelephone["etat"] | "bloque", string> = {
  trouve: "Je reconnais ce téléphone. Voici le dernier ticket qu'il a utilisé, et il est encore bon :",
  bloque: "Je reconnais ce téléphone. Voici le dernier ticket qu'il a utilisé, il est encore bon, mais un autre appareil le retient. Touchez « Débloquer ».",
  deja_connecte: "Ce téléphone est déjà connecté au Wi-Fi. Ouvrez une page internet pour vérifier.",
  termine: "Je retrouve les derniers tickets de ce téléphone, mais ils sont terminés. Il faut un nouveau forfait. Si vous en aviez un autre, encore bon, touchez « Demander au responsable ».",
  aucun:
    "Je ne reconnais pas encore ce téléphone : son adresse Wi-Fi a sans doute changé. Si vous avez toujours le code, touchez « Mon ticket est bloqué ». Si vous avez payé en ligne, cherchez avec votre numéro. Sinon, touchez « Demander au responsable » : il peut vous rendre votre ticket ici même.",
  absent: "Je ne reconnais pas ce téléphone sur ce Wi-Fi. Reconnectez-vous au Wi-Fi, rouvrez le portail, puis touchez mon visage.",
  injoignable: "Je n'arrive pas à interroger la borne Wi-Fi pour le moment. Réessayez dans quelques minutes, ou touchez « Demander au responsable ».",
};

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const mac = normalizeMac(String(body?.mac ?? ""));
  if (!mac) return corsJson({ etat: "absent", texte: PHRASES.absent });

  const limite = await enforcePublicSubmissionRateLimit("portal_ticket");
  if (!limite.allowed) return corsJson({ error: "Beaucoup de vérifications en ce moment. Réessayez dans une heure." }, { status: 429 });

  const ligne = await routeurAvecNoura(slug, String(body?.routerId ?? ""), "");
  if (!ligne) return corsJson({ error: "Noura n'est pas activée sur ce Wi-Fi." }, { status: 404 });

  const memoire = Array.isArray(body?.codes) ? body.codes.filter((c): c is string => typeof c === "string" && estUnTicket(c)) : [];
  const deconnecte = body?.deconnecte === true;
  const r = await ticketDuTelephone(ligne.router, mac, memoire, deconnecte);
  const contact = r.etat === "injoignable" ? ` ${phraseContacts(contactsDuRouteur(ligne.router))}` : "";
  const modele = nomLisible(r.appareil);
  const phrase = PHRASES[r.etat === "trouve" && r.bloque ? "bloque" : r.etat].replace("ce téléphone.", modele ? `ce téléphone (${modele}).` : "ce téléphone.");
  // « Déconnecté » : la raison d'abord. Aucune trace, on ne l'invente pas.
  const texte = [r.motif, phrase].filter(Boolean).join("\n") + contact;
  // `r.probable` ne sort pas d'ici : un même modèle de téléphone n'est pas une preuve.
  return corsJson({ etat: r.etat, demande: r.etat === "aucun" || r.etat === "termine" || r.etat === "injoignable", texte, ...(r.etat === "trouve" && { code: r.code, motDePasse: r.motDePasse, bloque: r.bloque }) });
}
