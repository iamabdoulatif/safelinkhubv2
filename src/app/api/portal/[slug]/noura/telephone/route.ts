// « J'ai perdu mon ticket », même téléphone : retrouve le dernier ticket encore
// bon que cet appareil a utilisé, papier ou en ligne.
import { corsJson } from "@/lib/portal/cors";
import { ticketDuTelephone, type TicketDuTelephone } from "@/lib/portal/debloquer-ticket";
import { normalizeMac } from "@/lib/portal/fulfill";
import { contactsDuRouteur, routeurAvecNoura } from "@/lib/portal/noura-portail";
import { phraseContacts } from "@/lib/portal/ticket-perdu";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

const PHRASES: Record<TicketDuTelephone["etat"] | "bloque", string> = {
  trouve: "Je reconnais ce téléphone. Voici le dernier ticket qu'il a utilisé, et il est encore bon :",
  bloque: "Je reconnais ce téléphone. Voici le dernier ticket qu'il a utilisé, il est encore bon, mais un autre appareil le retient. Touchez « Débloquer ».",
  deja_connecte: "Ce téléphone est déjà connecté au Wi-Fi. Ouvrez une page internet pour vérifier.",
  termine: "Je retrouve les derniers tickets de ce téléphone, mais ils sont terminés. Il faut un nouveau forfait.",
  aucun:
    "Aucun ticket n'a encore servi sur ce téléphone, ou son adresse Wi-Fi a changé depuis. Si vous avez encore le code, touchez « Mon ticket est bloqué ». Si vous avez acheté en ligne, cherchez avec votre numéro. Si c'est un ticket papier jamais utilisé, demandez-le à votre revendeur.",
  absent: "Je ne reconnais pas ce téléphone sur ce Wi-Fi. Reconnectez-vous au Wi-Fi, rouvrez le portail, puis touchez mon visage.",
  injoignable: "Je n'arrive pas à interroger la borne Wi-Fi pour le moment. Réessayez dans quelques minutes.",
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

  const r = await ticketDuTelephone(ligne.router, mac);
  const contact = r.etat === "injoignable" ? ` ${phraseContacts(contactsDuRouteur(ligne.router))}` : "";
  return corsJson({ etat: r.etat, texte: PHRASES[r.etat === "trouve" && r.bloque ? "bloque" : r.etat] + contact, ...(r.etat === "trouve" && { code: r.code, bloque: r.bloque }) });
}
