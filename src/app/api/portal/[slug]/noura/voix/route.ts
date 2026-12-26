// Question parlée au portail → texte. L'enregistrement n'est pas gardé.
import { corsJson } from "@/lib/portal/cors";
import { routeurAvecNoura } from "@/lib/portal/noura-portail";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { audioRecu, transcrire } from "@/lib/ai/transcription";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const limite = await enforcePublicSubmissionRateLimit("portal_voix");
  if (!limite.allowed) return corsJson({ error: "Beaucoup de messages vocaux en ce moment. Écrivez, ou utilisez les boutons." }, { status: 429 });
  const ligne = await routeurAvecNoura(slug, new URL(request.url).searchParams.get("routerId") ?? "", "");
  if (!ligne || !isMistralConfigured()) return corsJson({ error: "La voix est indisponible." }, { status: 404 });

  const recu = await audioRecu(request);
  if (!recu) return corsJson({ error: "Message vocal illisible ou trop long. Réessayez, ou écrivez." }, { status: 400 });
  try {
    const texte = (await transcrire(recu.audio, "fr", ["ticket", "forfait", "Noura", ligne.zone])).slice(0, 600);
    return texte ? corsJson({ texte }) : corsJson({ error: "Je n'ai rien entendu. Parlez plus près du micro." }, { status: 422 });
  } catch (error) {
    console.error("[noura:portail] voix", error instanceof Error ? error.message : error);
    return corsJson({ error: "La voix est indisponible pour le moment. Écrivez, ou utilisez les boutons." }, { status: 502 });
  }
}
