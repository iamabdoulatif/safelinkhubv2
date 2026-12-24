/**
 * L'agent de l'espace client. Réservé aux membres connectés ; chaque appel est
 * payant, d'où la limite par utilisateur et la taille bornée.
 */

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { isMemberRole } from "@/lib/auth/roles";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { parseChatRequest } from "@/lib/ai/chat-request";
import { isMistralConfigured, MistralError } from "@/lib/ai/mistral";
import { buildAgentInstructions, runAgentTurn } from "@/lib/ai/saas-agent";
import { agentTools } from "@/lib/ai/saas-agent-tools";
import { getDictionary } from "@/lib/i18n/dictionaries";

export const maxDuration = 90;

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !isMemberRole(session.role)) return NextResponse.json({ error: "Connectez-vous." }, { status: 401 });
  if (!isMistralConfigured()) return NextResponse.json({ error: "L'assistant n'est pas activé." }, { status: 503 });

  const verdict = parseChatRequest(await request.json().catch(() => null));
  if (!verdict.ok) return NextResponse.json({ error: "Message vide ou trop long." }, { status: 400 });

  const limit = await enforcePublicSubmissionRateLimit("agent", `user:${session.userId}`);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Trop de messages. Réessayez dans une heure, ou écrivez à l'équipe depuis /admin/support." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const dict = await getDictionary("fr");
    const reply = await runAgentTurn(buildAgentInstructions(dict.content.faqs), verdict.messages, agentTools(session));
    return NextResponse.json({ reply });
  } catch (error) {
    if (!(error instanceof MistralError)) console.error("[agent]", error);
    return NextResponse.json({ error: "L'assistant est indisponible pour le moment." }, { status: error instanceof MistralError ? error.status : 500 });
  }
}
