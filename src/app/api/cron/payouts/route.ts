import { NextRequest } from "next/server";
import { bearerMatches } from "@/lib/auth/bearer";
import { runPayoutCron } from "@/lib/payment-gateways/payout-flow";

export const maxDuration = 300;

/**
 * Exécution des retraits dont la réserve est échue + suivi des retraits en
 * cours chez GeniusPay (aucun webhook payout documenté en Live). Déclenché par
 * le cron VPS : `slh-cron payouts` toutes les 2 minutes, sous flock.
 * Idempotent : la réclamation « scheduled → submitting » est atomique.
 */
export async function GET(request: NextRequest) {
  if (!bearerMatches(request, process.env.CRON_SECRET)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const result = await runPayoutCron();
  return Response.json(result);
}
