import { Suspense } from "react";
import { and, eq, ne } from "drizzle-orm";
import { Droplet } from "lucide-react";
import { getDb } from "@/lib/db";
import { paymentGateways } from "@/lib/db/schema";
import { getSession } from "@/lib/auth/session";
import { MERCHANT_ORDER, PROVIDER_LABELS } from "@/lib/payment-gateways/providers";
import BalanceSync from "../settings/payment-gateways/BalanceSync";
import GeniusBalanceCard from "../settings/payment-gateways/GeniusBalanceCard";
import PaydunyaBalanceCard from "../settings/payment-gateways/PaydunyaBalanceCard";
import PayoutSection from "../settings/payment-gateways/PayoutSection";

export default async function FloatPage() {
  const session = await getSession();
  // SebPay n'a pas de solde lisible par API.
  const gateways = session
    ? await getDb()
        .select({ provider: paymentGateways.provider })
        .from(paymentGateways)
        .where(and(eq(paymentGateways.orgId, session.orgId), eq(paymentGateways.enabled, true), ne(paymentGateways.provider, "sebpay")))
    : [];
  const sources = MERCHANT_ORDER.filter((p) => gateways.some((g) => g.provider === p)).map((p) => PROVIDER_LABELS[p]);

  return (
    <div className="mx-auto max-w-4xl animate-fade-in-up">
      <div className="flex items-center gap-2">
        <Droplet className="h-5 w-5 text-ink" />
        <h1 className="text-ink text-2xl font-semibold tracking-tight">Solde flottant</h1>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        Vos wallets chez les agrégateurs et le retrait de vos gains.
      </p>
      {sources.length > 0 && <BalanceSync syncedAt={new Date().toISOString()} sources={sources} />}

      <Suspense fallback={<p className="mt-8 text-sm text-ink-soft">Lecture du solde GeniusPay…</p>}>
        <GeniusBalanceCard />
      </Suspense>
      <Suspense fallback={null}>
        <PaydunyaBalanceCard />
      </Suspense>
      <Suspense fallback={<p className="mt-8 text-sm text-ink-soft">Lecture du wallet payout…</p>}>
        <PayoutSection />
      </Suspense>
    </div>
  );
}
