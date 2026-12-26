/** Document joint → texte, pour que Noura en parle. Le fichier n'est pas gardé. */

import { NextResponse } from "next/server";
import { documentAccepte, lireDocument, MAX_DOCUMENT } from "@/lib/ai/document";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { isMemberRole } from "@/lib/auth/roles";
import { getSession } from "@/lib/auth/session";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

export const maxDuration = 90;

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !isMemberRole(session.role)) return NextResponse.json({ error: "Connectez-vous." }, { status: 401 });
  if (!isMistralConfigured()) return NextResponse.json({ error: "L'assistant n'est pas activé." }, { status: 503 });
  const lourd = () => NextResponse.json({ error: "Document trop lourd : 10 Mo au plus." }, { status: 413 });
  if (Number(request.headers.get("content-length")) > MAX_DOCUMENT + 10_000) return lourd();

  const form = await request.formData().catch(() => null);
  const fichier = form?.get("document");
  if (!(fichier instanceof File) || fichier.size === 0) return NextResponse.json({ error: "Document vide ou illisible." }, { status: 400 });
  if (fichier.size > MAX_DOCUMENT) return lourd();
  if (!documentAccepte(fichier.name)) {
    return NextResponse.json({ error: "Format non lu. Envoyez un PDF, un fichier Word, Excel (.xlsx), CSV ou texte." }, { status: 415 });
  }

  const limit = await enforcePublicSubmissionRateLimit("agent_document", `user:${session.userId}`);
  if (!limit.allowed) return NextResponse.json({ error: "Trop de documents. Réessayez dans une heure." }, { status: 429 });
  try {
    const lu = await lireDocument(fichier);
    if (!lu.texte) return NextResponse.json({ error: "Aucun texte trouvé dans ce document." }, { status: 422 });
    return NextResponse.json({ nom: fichier.name.slice(0, 120), ...lu }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[agent document]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Lecture du document indisponible pour le moment. Réessayez." }, { status: 502 });
  }
}
