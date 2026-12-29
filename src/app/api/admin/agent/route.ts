/**
 * L'agent de l'espace client. Réservé aux membres connectés ; chaque appel est
 * payant, d'où la limite par utilisateur et la taille bornée.
 *
 * La réponse arrive en lignes JSON : {etape} à chaque fonction lancée (un
 * diagnostic en direct prend jusqu'à 30 s), puis {reply, cartes} ou {error}.
 */

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { isMemberRole } from "@/lib/auth/roles";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { AGENT_MAX_CHARS, parseChatDocument, parseChatImage, parseChatRequest, parseEcran, parseFormulaire } from "@/lib/ai/chat-request";
import { questionAvecDocument } from "@/lib/ai/document";
import { accueil } from "@/lib/ai/accueil";
import { estCreateur } from "@/lib/ai/createur";
import { lireAcquis, lireEchanges, oublier, retenir } from "@/lib/ai/memoire";
import { rappel, rappelAcquis } from "@/lib/ai/memoire-texte";
import { isMistralConfigured, MistralError } from "@/lib/ai/mistral";
import { buildAgentInstructions, runAgentTurn, type AgentQuestion } from "@/lib/ai/saas-agent";
import { readText } from "@/lib/ai/saas-agent-args";
import { agentTools } from "@/lib/ai/saas-agent-tools";
import { getDictionary } from "@/lib/i18n/dictionaries";

export const maxDuration = 120;

/** À l'ouverture, Noura parle la première : l'état du parc, lu en base, sans appel payant. */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session || !isMemberRole(session.role)) return NextResponse.json({ error: "Connectez-vous." }, { status: 401 });
  const langue = new URL(request.url).searchParams.get("langue") === "en" ? "en" : "fr";
  return NextResponse.json(await accueil(session, langue), { headers: { "Cache-Control": "no-store" } });
}

/** « Effacer sa mémoire » : tous les échanges de cet utilisateur, tout de suite. */
export async function DELETE() {
  const session = await getSession();
  if (!session || !isMemberRole(session.role)) return NextResponse.json({ error: "Connectez-vous." }, { status: 401 });
  await oublier(session);
  return NextResponse.json({ ok: true });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !isMemberRole(session.role)) return NextResponse.json({ error: "Connectez-vous." }, { status: 401 });
  if (!isMistralConfigured()) return NextResponse.json({ error: "L'assistant n'est pas activé." }, { status: 503 });

  const body = await request.json().catch(() => null);
  const verdict = parseChatRequest(body, AGENT_MAX_CHARS);
  if (!verdict.ok) return NextResponse.json({ error: "Message vide ou trop long." }, { status: 400 });
  const image = parseChatImage(body);
  if (image === false) return NextResponse.json({ error: "Image refusée : une photo JPEG, PNG ou WebP, 1,5 Mo au plus." }, { status: 400 });
  const document = parseChatDocument(body);
  if (document === false) return NextResponse.json({ error: "Document refusé : joignez-le de nouveau." }, { status: 400 });

  const limit = await enforcePublicSubmissionRateLimit("agent", `user:${session.userId}`);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Trop de messages. Réessayez dans une heure, ou écrivez à l'équipe depuis /admin/support." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const questions: AgentQuestion[] = verdict.messages.map((m, i) => {
    const content = i === document?.index ? questionAvecDocument(m.content, document) : m.content;
    return i === image?.index ? { role: "user", content: [{ type: "text", text: content }, { type: "image_url", image_url: image.url }] } : { ...m, content };
  });
  const formulaire = parseFormulaire(body);
  const ecran = parseEcran(body);
  const vocal = (body as { vocal?: unknown }).vocal === true;
  const vue = image !== null && (body as { vue?: unknown }).vue === true;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const envoyer = (ligne: object) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(ligne)}\n`));
        } catch {
          // Conversation fermée entre-temps : plus personne ne lit.
        }
      };
      try {
        const [dict, passes, acquis] = await Promise.all([
          getDictionary("fr"),
          // Sans sa mémoire, elle répond quand même.
          lireEchanges(session, 14).catch((e) => (console.error("[agent mémoire]", e instanceof Error ? e.message : e), [])),
          lireAcquis(session).catch((e) => (console.error("[agent mémoire]", e instanceof Error ? e.message : e), [])),
        ]);
        const posees = verdict.messages.filter((m) => m.role === "user").map((m) => m.content);
        const memoire = [rappelAcquis(acquis), rappel(passes.reverse(), posees)].filter(Boolean).join("\n\n");
        const fin = await runAgentTurn(
          buildAgentInstructions(dict.content.faqs, new Date(), { formulaire, ecran, vocal, vue, createur: estCreateur(session), memoire }),
          questions,
          agentTools(session, ecran, image?.url ?? null),
          (fonction, args) => envoyer({ etape: fonction, routeur: readText(args.nom, 60) }),
          formulaire,
        );
        envoyer(fin);
        await retenir(session, posees[posees.length - 1], fin.reply).catch((e) => console.error("[agent mémoire]", e instanceof Error ? e.message : e));
      } catch (error) {
        if (!(error instanceof MistralError)) console.error("[agent]", error);
        envoyer({ error: "L'assistant est indisponible pour le moment." });
      }
      try {
        controller.close();
      } catch {
        // Déjà fermé par le navigateur.
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
