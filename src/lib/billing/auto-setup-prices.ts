import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { autoSetupPrices } from "@/lib/db/schema";
import { DEFAULT_AUTO_SETUP_PRICES, type AutoSetupPrices } from "./auto-setup-gate-config";

/** Tarifs en vigueur. Serveur uniquement (la base ne va pas dans un bundle client). */
export async function getAutoSetupPrices(): Promise<AutoSetupPrices> {
  const [row] = await getDb()
    .select({
      mobileMoneyFcfa: autoSetupPrices.mobileMoneyFcfa,
      simpleFcfa: autoSetupPrices.simpleFcfa,
      dualWanFcfa: autoSetupPrices.dualWanFcfa,
    })
    .from(autoSetupPrices)
    .where(eq(autoSetupPrices.id, 1))
    .limit(1);
  return row ?? DEFAULT_AUTO_SETUP_PRICES;
}

/** Pages publiques : une base muette ne doit pas les faire tomber. Jamais pour débiter. */
export const getPublicAutoSetupPrices = () => getAutoSetupPrices().catch(() => DEFAULT_AUTO_SETUP_PRICES);
