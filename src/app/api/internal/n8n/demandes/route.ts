import { n8nAuthorized, unauthorized } from "@/lib/integrations/n8n-auth";
import { menageAppareils } from "@/lib/portal/carnet-appareils";
import { ETAPES, type Etape } from "@/lib/portal/demande-etapes";
import { menageProtections } from "@/lib/portal/ticket-protege";
import { etapesDues, executerEtape } from "@/lib/portal/demande-suivi";

export const dynamic = "force-dynamic";

/**
 * Le workflow n8n « Noura - Suivi des demandes de tickets ». GET : les étapes à
 * faire, par identifiant. POST : en exécute une. n8n ne choisit jamais un ticket :
 * « rapprocher » applique les mêmes preuves que Noura, sinon un membre décide.
 */
export async function GET(request: Request) {
  if (!n8nAuthorized(request)) return unauthorized();
  return Response.json({ etapes: await etapesDues() });
}

export async function POST(request: Request) {
  if (!n8nAuthorized(request)) return unauthorized();
  const body = (await request.json().catch(() => null)) as { id?: unknown; etape?: unknown } | null;
  // Ménage de nuit : les traces des téléphones ne se gardent pas.
  if (body?.etape === "menage") {
    await menageAppareils();
    await menageProtections();
    return Response.json({ resultat: "fait" });
  }
  if (typeof body?.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id) || !ETAPES.includes(String(body.etape))) {
    return Response.json({ error: "Étape invalide." }, { status: 400 });
  }
  const resultat = await executerEtape(body.id, body.etape as Etape);
  // 503 : n8n réessaie. Les autres réponses sont définitives.
  return Response.json({ resultat }, { status: resultat === "inconnu" ? 404 : resultat === "a_reprendre" ? 503 : 200 });
}
