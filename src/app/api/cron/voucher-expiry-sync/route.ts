import { NextRequest, after } from "next/server";
import { reconcileVoucherExpiries } from "@/lib/vouchers/reconcile";
import { reconcilePortalOrders } from "@/lib/portal/reconcile";
import { retryAllPendingRoamingBindings } from "@/lib/roaming/pending-binding-retry";
import { bearerMatches } from "@/lib/auth/bearer";
import { readStalestMikhmonSales } from "@/lib/sales/zone-revenue";
import { resumeAutoSetups } from "@/lib/billing/auto-setup-launch";
import { activatePendingPaidAccesses } from "@/lib/billing/remote-access-authorization-service";
import { closeExpiredRemoteAccess, remindExpiringRemoteAccess } from "@/lib/remote-access/expiry";

export const maxDuration = 300;

/**
 * Décompte PARTAGÉ des vouchers multi-routeurs (voir reconcile.ts).
 *
 * À déclencher périodiquement (toutes les ~2-5 min). Sur Vercel : cron défini
 * dans vercel.json. En self-hosted (conteneur Docker safelinkhub.io, hors
 * Vercel), planifier un appel externe toutes les 2 min via crontab, p. ex. :
 *   curl -sS -H "Authorization: Bearer $CRON_SECRET" \
 *     https://safelinkhub.io/api/cron/voucher-expiry-sync
 *
 * Lit les commentaires d'expiration sur chaque routeur, fige la 1ʳᵉ connexion
 * en base et propage la même expiration à toutes les zones du ticket.
 */
export async function GET(request: NextRequest) {
  if (!bearerMatches(request, process.env.CRON_SECRET)) {
    return new Response("Unauthorized", { status: 401 });
  }

  // Journal des ventes MikHmon, deux routeurs par passage : après la réponse, pour
  // qu'une lecture lente ne retarde ni les tickets ni les paiements.
  after(() => readStalestMikhmonSales().catch((e) => console.warn("[ventes mikhmon]", e instanceof Error ? e.message : e)));

  // Auto-setups accordés ou payés : lancés, repris ou clos sans leur utilisateur.
  after(() => resumeAutoSetups().catch((e) => console.error("[auto-setup] reprise", String(e))));

  try {
    const [vouchers, portalOrders, roamingBindings, remoteAccess, remoteAccessReminders] = await Promise.all([
      reconcileVoucherExpiries(),
      reconcilePortalOrders(),
      retryAllPendingRoamingBindings(),
      // Accès distants arrivés à leur date de fin : fermés (voir expiry.ts).
      // D'abord les accès payés pas encore ouverts : un accès gratuit qui finit
      // est prolongé par ce qui est payé, au lieu d'être fermé.
      activatePendingPaidAccesses()
        .catch((e) => console.error("[acces-distant] rattrapage", String(e)))
        .then(async (paid) => ({ paid, ...(await closeExpiredRemoteAccess()) })),
      // … et rappelés par e-mail 7 jours avant.
      remindExpiringRemoteAccess(),
    ]);
    return Response.json({ vouchers, portalOrders, roamingBindings, remoteAccess, remoteAccessReminders });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "reconcile failed" },
      { status: 500 },
    );
  }
}
