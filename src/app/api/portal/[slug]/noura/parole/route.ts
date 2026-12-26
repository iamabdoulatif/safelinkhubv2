// Réponse écrite → voix de Noura, sur le portail.
import { corsJson, PORTAL_CORS_HEADERS } from "@/lib/portal/cors";
import { routeurAvecNoura } from "@/lib/portal/noura-portail";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { dejaDite, PAROLE_MAX_CHARS, parlerEtRetenir } from "@/lib/ai/parole";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const body = (await request.json().catch(() => null)) as { texte?: unknown } | null;
  const texte = typeof body?.texte === "string" ? body.texte.trim() : "";
  if (!texte || texte.length > PAROLE_MAX_CHARS) return corsJson({ error: "Texte vide ou trop long." }, { status: 400 });

  const rendre = (son: Uint8Array<ArrayBuffer>) =>
    new Response(son, { headers: { ...PORTAL_CORS_HEADERS, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  // Déjà payée : l'accueil de chaque visiteur n'entame pas le quota de la zone.
  const connue = dejaDite(texte, "fr");
  if (connue) return rendre(connue);

  // Refusée ou en panne, l'écran lit avec la voix de l'appareil.
  const limite = await enforcePublicSubmissionRateLimit("portal_parole");
  if (!limite.allowed) return corsJson({ error: limite.error }, { status: 429 });
  const ligne = await routeurAvecNoura(slug, new URL(request.url).searchParams.get("routerId") ?? "", "");
  if (!ligne || !isMistralConfigured()) return corsJson({ error: "Voix indisponible." }, { status: 404 });
  try {
    return rendre(await parlerEtRetenir(texte, "fr"));
  } catch (error) {
    console.error("[noura:portail] parole", error instanceof Error ? error.message : error);
    return corsJson({ error: "Voix indisponible." }, { status: 502 });
  }
}
