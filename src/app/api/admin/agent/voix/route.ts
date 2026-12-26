/** Question parlée → texte (Mistral Voxtral). L'enregistrement n'est pas gardé. */

import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { isMemberRole } from "@/lib/auth/roles";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { isMistralConfigured } from "@/lib/ai/mistral";
import { lireAcquis } from "@/lib/ai/memoire";
import { motsAppris } from "@/lib/ai/memoire-texte";
import { transcrire } from "@/lib/ai/transcription";
import { AGENT_MAX_CHARS } from "@/lib/ai/chat-request";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { scopeRoutersClause } from "@/lib/org/member-sites";

/** Une minute de voix : 500 Ko sur Android, 1 Mo sur iPhone. */
const MAX_AUDIO = 3_000_000;

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !isMemberRole(session.role)) return NextResponse.json({ error: "Connectez-vous." }, { status: 401 });
  if (!isMistralConfigured()) return NextResponse.json({ error: "L'assistant n'est pas activé." }, { status: 503 });
  if (Number(request.headers.get("content-length")) > MAX_AUDIO + 10_000) {
    return NextResponse.json({ error: "Message vocal trop long : une minute au plus." }, { status: 413 });
  }

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof File) || audio.size === 0 || audio.size > MAX_AUDIO || !/^audio\/(webm|mp4|ogg|mpeg|wav|x-m4a|aac)/.test(audio.type)) {
    return NextResponse.json({ error: "Message vocal illisible. Réessayez, ou écrivez." }, { status: 400 });
  }

  const limit = await enforcePublicSubmissionRateLimit("agent_voix", `user:${session.userId}`);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Trop de messages vocaux. Écrivez, ou réessayez dans une heure." }, { status: 429 });
  }

  try {
    // Un indice, pas une condition : sans la base, on transcrit quand même.
    const [noms, acquis] = await Promise.all([(async () =>
      getDb().select({ nom: routers.name }).from(routers).where(and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session))).orderBy(desc(routers.lastSyncAt)).limit(35)
    )().catch(() => []), lireAcquis(session).catch(() => [])]);
    const texte = (await transcrire(audio, form?.get("langue") === "en" ? "en" : "fr", noms.map((r) => r.nom), motsAppris(acquis))).slice(0, AGENT_MAX_CHARS);
    return texte
      ? NextResponse.json({ texte })
      : NextResponse.json({ error: "Je n'ai rien entendu. Parlez plus près du micro." }, { status: 422 });
  } catch (error) {
    console.error("[agent voix]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "La voix est indisponible pour le moment. Écrivez votre question." }, { status: 502 });
  }
}
