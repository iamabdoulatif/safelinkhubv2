/** Réponse écrite → voix de Noura (MP3). Rien n'est gardé. */

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { isMemberRole } from "@/lib/auth/roles";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { PAROLE_MAX_CHARS, parler } from "@/lib/ai/parole";
import { lireTonConnu } from "@/lib/ai/ton";

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !isMemberRole(session.role)) return NextResponse.json({ error: "Connectez-vous." }, { status: 401 });
  if (!isMistralConfigured()) return NextResponse.json({ error: "L'assistant n'est pas activé." }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { texte?: unknown; langue?: unknown; ton?: unknown } | null;
  const texte = typeof body?.texte === "string" ? body.texte.trim() : "";
  if (!texte || texte.length > PAROLE_MAX_CHARS) return NextResponse.json({ error: "Texte vide ou trop long." }, { status: 400 });

  // Refusée ou en panne, l'écran lit avec la voix de l'appareil.
  const limit = await enforcePublicSubmissionRateLimit("agent_parole", `user:${session.userId}`);
  if (!limit.allowed) return NextResponse.json({ error: limit.error }, { status: 429 });
  try {
    return new Response(await parler(texte, body?.langue === "en" ? "en" : "fr", lireTonConnu(body?.ton)), {
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[agent parole]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Voix indisponible." }, { status: 502 });
  }
}
