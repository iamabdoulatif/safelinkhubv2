// Question parlée au portail → texte. L'enregistrement n'est pas gardé.
import { corsJson } from "@/lib/portal/cors";
import { routeurAvecNoura } from "@/lib/portal/noura-portail";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { transcrire } from "@/lib/ai/transcription";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

/** Une minute de voix : 500 Ko sur Android, 1 Mo sur iPhone. */
const MAX_AUDIO = 1_500_000;

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (Number(request.headers.get("content-length")) > MAX_AUDIO + 10_000) return corsJson({ error: "Message vocal trop long." }, { status: 413 });

  const limite = await enforcePublicSubmissionRateLimit("portal_voix");
  if (!limite.allowed) return corsJson({ error: "Beaucoup de messages vocaux en ce moment. Écrivez, ou utilisez les boutons." }, { status: 429 });
  const ligne = await routeurAvecNoura(slug, new URL(request.url).searchParams.get("routerId") ?? "", "");
  if (!ligne || !isMistralConfigured()) return corsJson({ error: "La voix est indisponible." }, { status: 404 });

  const audio = (await request.formData().catch(() => null))?.get("audio");
  if (!(audio instanceof File) || audio.size === 0 || audio.size > MAX_AUDIO || !/^audio\/(webm|mp4|ogg|mpeg|wav|x-m4a|aac)/.test(audio.type)) {
    return corsJson({ error: "Message vocal illisible. Réessayez, ou écrivez." }, { status: 400 });
  }
  try {
    const texte = (await transcrire(audio, "fr", ["ticket", "forfait", "Noura", ligne.zone])).slice(0, 600);
    return texte ? corsJson({ texte }) : corsJson({ error: "Je n'ai rien entendu. Parlez plus près du micro." }, { status: 422 });
  } catch (error) {
    console.error("[noura:portail] voix", error instanceof Error ? error.message : error);
    return corsJson({ error: "La voix est indisponible pour le moment. Écrivez, ou utilisez les boutons." }, { status: 502 });
  }
}
