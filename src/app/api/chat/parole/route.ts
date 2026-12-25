/** Réponse écrite → voix de Noura, sur le site public. */

import { NextResponse } from "next/server";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { dejaDite, PAROLE_MAX_CHARS, parlerEtRetenir } from "@/lib/ai/parole";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { texte?: unknown; langue?: unknown } | null;
  const texte = typeof body?.texte === "string" ? body.texte.trim() : "";
  if (!texte || texte.length > PAROLE_MAX_CHARS) return NextResponse.json({ error: "Texte vide ou trop long." }, { status: 400 });
  const langue = body?.langue === "en" ? "en" : "fr";
  const rendre = (son: Uint8Array<ArrayBuffer>) => new Response(son, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });

  const connue = dejaDite(texte, langue);
  if (connue) return rendre(connue);
  // Refusée ou en panne, l'écran lit avec la voix de l'appareil.
  const limite = await enforcePublicSubmissionRateLimit("chat_parole");
  if (!limite.allowed) return NextResponse.json({ error: limite.error }, { status: 429 });
  if (!isMistralConfigured()) return NextResponse.json({ error: "Voix indisponible." }, { status: 503 });
  try {
    return rendre(await parlerEtRetenir(texte, langue));
  } catch (error) {
    console.error("[chat parole]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Voix indisponible." }, { status: 502 });
  }
}
