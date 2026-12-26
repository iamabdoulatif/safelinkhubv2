// Noura sur le portail captif. PUBLIC, sans session : le client n'est pas
// encore connecté. GET = la bulle (ou son retrait, si l'exploitant l'a coupée),
// POST = la conversation écrite. Les actions sur un ticket sont ailleurs
// (./ticket et ../recover-code) : le modèle, lui, ne peut rien déclencher.
import { corsJson } from "@/lib/portal/cors";
import { getPortalPlansForRouter } from "@/lib/portal/plans";
import { consignePortail, contactsDuRouteur, masquer, routeurAvecNoura } from "@/lib/portal/noura-portail";
import { RETIRER_BULLE, scriptBulle } from "@/lib/portal/bulle";
import { getAppUrl } from "@/lib/net/app-url";
import { parseChatRequest } from "@/lib/ai/chat-request";
import { isMistralConfigured, MistralError, streamMistralChat } from "@/lib/ai/mistral";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";

type Ctx = { params: Promise<{ slug: string }> };

export async function GET(request: Request, { params }: Ctx) {
  const { slug } = await params;
  const q = new URL(request.url).searchParams;
  const ligne = await routeurAvecNoura(slug, q.get("routerId") ?? "", q.get("serial") ?? "").catch(() => undefined);
  // Base injoignable (undefined) : on laisse la bulle gravée en place.
  return new Response(ligne ? scriptBulle(getAppUrl(), slug, ligne.router.id) : ligne === null ? RETIRER_BULLE : "", {
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request, { params }: Ctx) {
  const { slug } = await params;
  const body = (await request.json().catch(() => null)) as { routerId?: unknown } | null;
  const verdict = parseChatRequest(body, 600);
  if (!verdict.ok) return corsJson({ error: "Message vide ou trop long." }, { status: 400 });

  const limite = await enforcePublicSubmissionRateLimit("portal_noura");
  if (!limite.allowed) return corsJson({ error: "Beaucoup de demandes en ce moment. Utilisez les boutons, ils marchent toujours." }, { status: 429 });

  const ligne = await routeurAvecNoura(slug, String(body?.routerId ?? ""), "");
  if (!ligne || !isMistralConfigured()) return corsJson({ error: "Noura est indisponible pour le moment." }, { status: 404 });

  const forfaits = await getPortalPlansForRouter(ligne.router.orgId, ligne.router.id);
  const system = consignePortail({
    zone: ligne.zone,
    contacts: contactsDuRouteur(ligne.router),
    forfaits: forfaits.map((f) => ({ nom: f.name, prix: f.priceCents })),
  });
  try {
    const flux = await streamMistralChat({
      messages: [{ role: "system", content: system }, ...verdict.messages.map((m) => ({ ...m, content: masquer(m.content) }))],
      signal: request.signal,
      maxTokens: 250,
    });
    return new Response(flux, {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
    });
  } catch (error) {
    if (!(error instanceof MistralError)) console.error("[noura:portail]", error);
    return corsJson({ error: "Noura ne peut pas répondre pour le moment. Les boutons, eux, marchent." }, { status: 502 });
  }
}
