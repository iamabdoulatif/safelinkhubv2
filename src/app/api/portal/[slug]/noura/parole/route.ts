// Réponse écrite → voix de Noura, sur le portail.
import { corsJson, PORTAL_CORS_HEADERS } from "@/lib/portal/cors";
import { routeurAvecNoura } from "@/lib/portal/noura-portail";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { PAROLE_MAX_CHARS, parler } from "@/lib/ai/parole";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

/* Les réponses des boutons sont les mêmes pour tous : la voix n'est payée
   qu'une fois. ponytail: mémoire du process, 40 phrases (~2 Mo) ; base ou
   disque si la facture de voix le demande. */
const dejaDites = new Map<string, Uint8Array<ArrayBuffer>>();

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const body = (await request.json().catch(() => null)) as { texte?: unknown } | null;
  const texte = typeof body?.texte === "string" ? body.texte.trim() : "";
  if (!texte || texte.length > PAROLE_MAX_CHARS) return corsJson({ error: "Texte vide ou trop long." }, { status: 400 });

  // Refusée ou en panne, l'écran lit avec la voix de l'appareil.
  const limite = await enforcePublicSubmissionRateLimit("portal_parole");
  if (!limite.allowed) return corsJson({ error: limite.error }, { status: 429 });
  const ligne = await routeurAvecNoura(slug, new URL(request.url).searchParams.get("routerId") ?? "", "");
  if (!ligne || !isMistralConfigured()) return corsJson({ error: "Voix indisponible." }, { status: 404 });
  try {
    const son = dejaDites.get(texte) ?? (await parler(texte, "fr"));
    dejaDites.delete(texte);
    dejaDites.set(texte, son);
    if (dejaDites.size > 40) dejaDites.delete(dejaDites.keys().next().value!);
    return new Response(son, { headers: { ...PORTAL_CORS_HEADERS, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[noura:portail] parole", error instanceof Error ? error.message : error);
    return corsJson({ error: "Voix indisponible." }, { status: 502 });
  }
}
