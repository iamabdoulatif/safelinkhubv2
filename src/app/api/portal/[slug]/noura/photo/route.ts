// Photo prise au portail : le code écrit sur un ticket, ou l'explication d'un
// message d'erreur. Lecture seule : le client relit le code, puis le vérifie
// par ../ticket comme s'il l'avait tapé. La photo n'est ni gardée ni journalisée.
import { corsJson } from "@/lib/portal/cors";
import { getPortalPlansForRouter } from "@/lib/portal/plans";
import { consignePortail, contactsDuRouteur, routeurAvecNoura } from "@/lib/portal/noura-portail";
import { imageAcceptee, MAX_IMAGE_CHARS } from "@/lib/ai/chat-request";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { regarderPhoto } from "@/lib/ai/vision";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (Number(request.headers.get("content-length")) > MAX_IMAGE_CHARS + 10_000) return corsJson({ error: "Photo trop lourde. Reprenez-la, ou tapez le code." }, { status: 413 });
  const body = (await request.json().catch(() => null)) as { routerId?: unknown; image?: unknown } | null;
  if (!imageAcceptee(body?.image)) return corsJson({ error: "Cette photo ne s'ouvre pas. Reprenez-la, ou tapez le code." }, { status: 400 });

  const limite = await enforcePublicSubmissionRateLimit("portal_photo");
  if (!limite.allowed) return corsJson({ error: "Beaucoup de photos en ce moment. Tapez le code du ticket." }, { status: 429 });
  const ligne = await routeurAvecNoura(slug, String(body?.routerId ?? ""), "");
  if (!ligne || !isMistralConfigured()) return corsJson({ error: "Je ne peux pas lire les photos ici. Tapez le code du ticket." }, { status: 404 });

  try {
    const forfaits = await getPortalPlansForRouter(ligne.router.orgId, ligne.router.id);
    const consigne = consignePortail({
      zone: ligne.zone,
      contacts: contactsDuRouteur(ligne.router),
      forfaits: forfaits.map((f) => ({ nom: f.name, prix: f.priceCents })),
    });
    return corsJson(await regarderPhoto(body.image, consigne));
  } catch (error) {
    console.error("[noura:portail] photo", error instanceof Error ? error.message : "échec");
    return corsJson({ error: "Je ne peux pas lire la photo pour le moment. Tapez le code du ticket." }, { status: 502 });
  }
}
