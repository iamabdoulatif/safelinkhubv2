import { Suspense } from "react";
import { CreditCard } from "lucide-react";
import { listPaymentGateways } from "@/lib/payment-gateways/actions";
import { getSession } from "@/lib/auth/session";
import { PROVIDERS } from "@/lib/payment-gateways/providers";
import GatewayCard from "./GatewayCard";
import ChannelPicker from "./ChannelPicker";
import GeniusBalanceCard from "./GeniusBalanceCard";
import PayoutSection from "./PayoutSection";
import ScrollToPayout from "./ScrollToPayout";

export default async function PaymentGatewaysPage() {
  const gateways = await listPaymentGateways();
  const session = await getSession();
  const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://safelinkhub.io").replace(/\/+$/, "");
  // URL à coller dans dash.geniuspay.ci → application → Intégration → Webhooks.
  const webhookV4Url = session
    ? `${appBase}/api/payments/geniuspay/v4/webhook?org=${session.orgId}`
    : undefined;
  const byProvider = new Map(gateways.map((g) => [g.provider, g]));
  const enabledProviders = PROVIDERS.filter((p) => byProvider.get(p)?.enabled);

  return (
    <div className="mx-auto max-w-4xl animate-fade-in-up">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 items-center justify-center border border-line bg-brand"
        >
          <CreditCard className="h-5 w-5 text-slate-deep" />
        </span>
        <div>
          <h1 className="text-ink text-2xl font-semibold tracking-tight">
            Paiements
          </h1>
          <p className="mt-0.5 text-sm text-ink-soft">
            Canaux de collecte et comptes marchands de votre organisation.
          </p>
        </div>
        <ScrollToPayout className="btn btn-sm btn-secondary ml-auto">Retrait des gains</ScrollToPayout>
      </div>

      <div className="mt-6">
        <ChannelPicker enabledProviders={enabledProviders} />
      </div>

      <h2 className="mt-8 font-display text-lg font-bold text-ink">Passerelles marchandes</h2>
      <p className="mt-1 text-sm text-ink-soft">
        Paystack, Genius Pay, PawaPay et SasPay sont des agrégateurs : chacun
        couvre déjà Wave, Orange Money, Moov Money, MTN MoMo et carte bancaire en
        interne — inutile de configurer ces canaux séparément.
      </p>

      <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {PROVIDERS.map((provider) => {
          const g = byProvider.get(provider);
          return (
            <GatewayCard
              key={provider}
              provider={provider}
              merchantId={g?.merchantId ?? null}
              enabled={g?.enabled ?? false}
              hasApiKey={g?.hasApiKey ?? false}
              hasApiKeyV4={g?.hasApiKeyV4 ?? false}
              hasWebhookSecretV4={g?.hasWebhookSecretV4 ?? false}
              hasPayoutKey={g?.hasPayoutKey ?? false}
              salesToPayoutWallet={g?.salesToPayoutWallet ?? false}
              webhookV4Url={webhookV4Url}
            />
          );
        })}
      </div>

      <Suspense
        fallback={
          <p className="mt-8 text-sm text-ink-soft">Lecture du solde GeniusPay…</p>
        }
      >
        <GeniusBalanceCard />
      </Suspense>

      <Suspense
        fallback={<p className="mt-8 text-sm text-ink-soft">Lecture du wallet payout…</p>}
      >
        <PayoutSection />
      </Suspense>

      <p className="mt-6 border border-line bg-clay px-4 py-3 text-xs leading-5 text-ink rounded-xl">
        Les clés sont chiffrées au repos. <strong>Genius Pay</strong> et{" "}
        <strong>SasPay</strong> sont branchés au portail captif : une fois activés
        avec vos clés, l&apos;achat d&apos;un forfait déclenche un vrai paiement,
        puis le code d&apos;accès est créé sur le routeur et envoyé par SMS.
        Pour l&apos;encaissement, Paystack et PawaPay restent des maquettes
        d&apos;interface (aucun débit) ; ils servent déjà aux retraits.
      </p>
    </div>
  );
}
