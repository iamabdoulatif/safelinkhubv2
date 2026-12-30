import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { payoutSettings } from "@/lib/db/schema";

/** Commission de la plateforme sur les retraits, en centièmes de pour cent. Serveur uniquement. */
export async function getPayoutCommissionBps(): Promise<number> {
  const [row] = await getDb().select({ bps: payoutSettings.commissionBps }).from(payoutSettings).where(eq(payoutSettings.id, 1)).limit(1);
  return row?.bps ?? 0;
}
