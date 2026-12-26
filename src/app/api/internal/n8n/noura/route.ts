import { prendreIncidents, rendreAvis } from "@/lib/ai/veille-incidents";
import { n8nAuthorized, unauthorized } from "@/lib/integrations/n8n-auth";

export const dynamic = "force-dynamic";

/**
 * Le workflow n8n « Noura - Diagnostic des incidents » (docs/n8n/noura.md).
 * POST : prend les incidents à expliquer. PUT : rend l'avis de Mistral.
 * Aucune des deux ne touche un routeur.
 */
export async function POST(request: Request) {
  if (!n8nAuthorized(request)) return unauthorized();
  return Response.json({ incidents: await prendreIncidents() });
}

export async function PUT(request: Request) {
  if (!n8nAuthorized(request)) return unauthorized();
  const body = (await request.json().catch(() => null)) as { id?: unknown; avis?: unknown } | null;
  if (typeof body?.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) return Response.json({ error: "Incident invalide." }, { status: 400 });
  const rendu = await rendreAvis(body.id, body.avis);
  if (rendu === "inconnu") return Response.json({ error: "Incident introuvable." }, { status: 404 });
  if (rendu === "refuse") return Response.json({ error: "Avis incomplet ou mal formé." }, { status: 422 });
  return Response.json({ ok: true });
}
