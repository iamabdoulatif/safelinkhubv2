/** Question parlée d'un visiteur du site → texte. L'enregistrement n'est pas gardé. */

import { NextResponse } from "next/server";
import { MAX_CHARS } from "@/lib/ai/chat-request";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { audioRecu, transcrire } from "@/lib/ai/transcription";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

const ERREURS = {
  fr: { panne: "La voix est indisponible pour le moment. Écrivez votre question.", trop: "Trop de messages vocaux. Écrivez, ou réessayez dans une heure.", vide: "Je n'ai rien entendu. Parlez plus près du micro." },
  en: { panne: "Voice is unavailable right now. Type your question.", trop: "Too many voice messages. Type, or try again in an hour.", vide: "I didn't hear anything. Speak closer to the microphone." },
};

export async function POST(request: Request) {
  const limite = await enforcePublicSubmissionRateLimit("chat_voix");
  const recu = limite.allowed ? await audioRecu(request) : null;
  const t = ERREURS[recu?.langue ?? "fr"];
  if (!limite.allowed) return NextResponse.json({ error: t.trop }, { status: 429 });
  if (!isMistralConfigured()) return NextResponse.json({ error: t.panne }, { status: 503 });
  if (!recu) return NextResponse.json({ error: t.panne }, { status: 400 });
  try {
    const texte = (await transcrire(recu.audio, recu.langue, ["SafeLinkHub", "Noura", "Safecoin"])).slice(0, MAX_CHARS);
    return texte ? NextResponse.json({ texte }) : NextResponse.json({ error: t.vide }, { status: 422 });
  } catch (error) {
    console.error("[chat voix]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: t.panne }, { status: 502 });
  }
}
