import { Suspense } from "react";
import Link from "next/link";
import { and, eq, ne } from "drizzle-orm";
import { HandCoins } from "lucide-react";
import { getDb } from "@/lib/db";
import { paymentGateways } from "@/lib/db/schema";
import { getSession, isSuperAdmin } from "@/lib/auth/session";
import { getMobileMoneyGains } from "@/lib/admin/platform-gains";
import { MERCHANT_ORDER, PROVIDER_LABELS } from "@/lib/payment-gateways/providers";
import BalanceSync from "../settings/payment-gateways/BalanceSync";
import GeniusBalanceCard from "../settings/payment-gateways/GeniusBalanceCard";
import PaydunyaBalanceCard from "../settings/payment-gateways/PaydunyaBalanceCard";
import PayoutSection from "../settings/payment-gateways/PayoutSection";
import GainsTable from "./GainsTable";
import ServiceGains from "./ServiceGains";

/** Ventes du portail du super-admin, pour les lire à côté de ses gains de plateforme. */
async function MobileMoneyGains({ orgId }: { orgId: string }) {
  return (
    <section className="mt-6">
      <h2 className="text-lg font-semibold text-ink">Gains paiement mobile money</h2>
      <p className="mt-1 max-w-[65ch] text-sm text-ink-soft">
        Tickets Wi-Fi payés en mobile money sur vos portails, avant les frais des passerelles.
      </p>
      <GainsTable caption="Gains paiement mobile money par passerelle" unit="vente" rows={await getMobileMoneyGains(orgId)} />
    </section>
  );
}

const TABS = [
  { vue: undefined, label: "Paiement mobile money" },
  { vue: "services", label: "Auto-setup, accès distants" },
];

export default async function FloatPage({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  const superadmin = Boolean(session && isSuperAdmin(session.role));
  const services = superadmin && sp.vue === "services";
  // SebPay n'a pas de solde lisible par API.
  const gateways = session && !services
    ? await getDb()
        .select({ provider: paymentGateways.provider })
        .from(paymentGateways)
        .where(and(eq(paymentGateways.orgId, session.orgId), eq(paymentGateways.enabled, true), ne(paymentGateways.provider, "sebpay")))
    : [];
  const sources = MERCHANT_ORDER.filter((p) => gateways.some((g) => g.provider === p)).map((p) => PROVIDER_LABELS[p]);

  return (
    <div className="mx-auto max-w-5xl animate-fade-in-up">
      <div className="flex items-center gap-2">
        <HandCoins aria-hidden="true" className="h-5 w-5 text-ink" />
        <h1 className="text-ink text-2xl font-semibold tracking-tight">Mes gains</h1>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        {superadmin ? "Vos ventes Wi-Fi d'un côté, vos services aux organisateurs de l'autre." : "Vos wallets chez les agrégateurs et le retrait de vos gains."}
      </p>
      {superadmin && (
        <nav aria-label="Type de gains" className="seg mt-4 max-sm:flex">
          {TABS.map((t) => (
            <Link key={t.label} href={t.vue ? `/admin/float?vue=${t.vue}` : "/admin/float"} aria-current={services === Boolean(t.vue) ? "page" : undefined} className="seg-item h-11! max-sm:flex-1 max-sm:justify-center max-sm:px-2!">
              {t.label}
            </Link>
          ))}
        </nav>
      )}

      {services ? (
        <Suspense fallback={<p className="mt-8 text-sm text-ink-soft">Lecture de vos gains…</p>}>
          <ServiceGains />
        </Suspense>
      ) : (
        <>
          {superadmin && session && (
            <Suspense fallback={<p className="mt-8 text-sm text-ink-soft">Lecture de vos ventes…</p>}>
              <MobileMoneyGains orgId={session.orgId} />
            </Suspense>
          )}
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
        </>
      )}
    </div>
  );
}
