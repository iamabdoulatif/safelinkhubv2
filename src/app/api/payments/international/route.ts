// Stripe et Binance Pay (compte plateforme) : retour du client (GET ?id=…) et
// notification du fournisseur (POST). Endpoint public, sans session.
//
// Ni l'un ni l'autre ne PROUVE un paiement : ils donnent l'identifiant de notre
// demande, dont le statut est relu chez le fournisseur avec nos clés. Un appel
// forgé ne débloque donc rien.

import { revalidatePath } from "next/cache";
import { settleAutoSetupIntlPayments } from "@/lib/billing/auto-setup-authorization-service";
import { settleRemoteAccessIntlPayments } from "@/lib/billing/remote-access-authorization-service";
import { fromTradeNo } from "@/lib/payment-gateways/international";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** L'identifiant n'appartient qu'à une des deux tables. */
async function settle(id: string) {
  const setup = await settleAutoSetupIntlPayments({ id });
  const outcome = setup.rows.length > 0 ? setup : await settleRemoteAccessIntlPayments({ id });
  if (outcome.result === "paid") {
    revalidatePath("/admin/authorizations");
    revalidatePath(setup.rows.length > 0 ? "/admin/settings/router-setup" : "/admin/remote-access");
  }
  return outcome.result;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id") ?? "";
  // Une panne ici ne doit pas laisser le client sur une page d'erreur : l'écran
  // d'arrivée relit le paiement de son côté.
  if (UUID.test(id)) await settle(id).catch((e) => console.error("[paiement-international] retour", String(e)));
  const router = params.get("router") ?? "";
  const target = UUID.test(router)
    ? `/admin/settings/router-setup?router=${router}&etape=4`
    : "/admin/remote-access";
  return new Response(null, { status: 303, headers: { Location: target } });
}

/** Stripe : data.object.client_reference_id. Binance : data = JSON en texte, merchantTradeNo. */
function notifiedId(body: unknown): string {
  const data = (body as { data?: unknown } | null)?.data;
  if (typeof data === "string") {
    try {
      return fromTradeNo(String((JSON.parse(data) as { merchantTradeNo?: unknown }).merchantTradeNo ?? ""));
    } catch {
      return "";
    }
  }
  return String((data as { object?: { client_reference_id?: unknown } } | undefined)?.object?.client_reference_id ?? "");
}

export async function POST(request: Request) {
  const id = notifiedId(await request.json().catch(() => null));
  // Accusé attendu par Binance ; Stripe ne lit que le code HTTP.
  const done = Response.json({ returnCode: "SUCCESS", returnMessage: null });
  if (!UUID.test(id)) return done;
  try {
    if ((await settle(id)) !== "retry") return done;
  } catch (e) {
    console.error("[paiement-international] notification", { id, error: String(e) });
  }
  // Pas encore payé à la relecture, ou fournisseur muet : les deux renvoient la
  // notification plus tard.
  return Response.json({ returnCode: "FAIL", returnMessage: "retry" }, { status: 500 });
}
