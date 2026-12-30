import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { payoutSettings } from "@/lib/db/schema";
import { commissionBpsOn, commissionToday, type CommissionSettings } from "./payout-view";

/** Réglage de la commission : taux permanent et période, tant qu'elle n'est pas finie. Serveur uniquement. */
export async function getCommissionSettings(): Promise<CommissionSettings> {
  const [row] = await getDb().select().from(payoutSettings).where(eq(payoutSettings.id, 1)).limit(1);
  if (!row) return { bps: 0, period: null };
  const { periodBps: bps, periodFrom: from, periodTo: to } = row;
  return { bps: row.commissionBps, period: bps !== null && from && to && to >= commissionToday() ? { bps, from, to } : null };
}

/** Taux du jour, en centièmes de pour cent. */
export async function getPayoutCommissionBps(): Promise<number> {
  return commissionBpsOn(await getCommissionSettings(), commissionToday());
}
