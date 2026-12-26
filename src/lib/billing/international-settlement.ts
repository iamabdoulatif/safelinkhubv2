import { getIntlPaymentStatus } from "@/lib/payment-gateways/international";
import { isIntlProvider } from "./international-providers";

export type OpenPayment = { id: string; paymentMethod: string; paymentReference: string | null };

/**
 * Relit chez Stripe / Binance des paiements encore « en attente » et tranche :
 * payé → `approve` ; expiré ou annulé → `reject`. « retry » = à relire : pas
 * encore payé, fournisseur muet, ou référence pas encore enregistrée.
 */
export async function settleIntlPayments(
  rows: OpenPayment[],
  on: { approve: (reference: string, label: string) => Promise<unknown>; reject: (id: string) => Promise<unknown> },
  readStatus = getIntlPaymentStatus,
): Promise<"paid" | "retry" | "none"> {
  const results = await Promise.all(
    rows.map(async ({ id, paymentMethod, paymentReference }) => {
      if (!isIntlProvider(paymentMethod)) return "none" as const;
      if (!paymentReference) return "retry" as const;
      const status = await readStatus(paymentMethod, paymentReference);
      if (status === "paid") {
        await on.approve(paymentReference, paymentMethod === "stripe" ? "Stripe" : "Binance Pay");
        return "paid" as const;
      }
      if (status !== "failed") return "retry" as const;
      await on.reject(id);
      return "none" as const;
    }),
  );
  return results.includes("paid") ? "paid" : results.includes("retry") ? "retry" : "none";
}
