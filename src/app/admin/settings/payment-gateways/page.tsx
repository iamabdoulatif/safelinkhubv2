import Link from "next/link";
import { CreditCard } from "lucide-react";
import { listPaymentGateways } from "@/lib/payment-gateways/actions";
import { getSession } from "@/lib/auth/session";
import { MERCHANT_ORDER } from "@/lib/payment-gateways/providers";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { getOrgGeniusV4Key } from "@/lib/payment-gateways/geniuspay-v4";
import {
  availablePortalGateways,
  pickPortalGateway,
  type PortalGateway,
} from "@/lib/portal/router-gateway";
import GatewayCard from "./GatewayCard";
import PaymentRoutes from "./PaymentRoutes";
import ZoneGateways from "./ZoneGateways";

export default async function PaymentGatewaysPage() {
  const gateways = await listPaymentGateways();
  const session = await getSession();
  const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://safelinkhub.io").replace(/\/+$/, "");
  // URL à coller dans dash.geniuspay.ci → application → Intégration → Webhooks.
  const webhookV4Url = session
    ? `${appBase}/api/payments/geniuspay/v4/webhook?org=${session.orgId}`
    : undefined;
  // Et celle de app-v2.feexpay.me → Webhook.
  const feexpayWebhookUrl = session ? `${appBase}/api/payments/feexpay/webhook?org=${session.orgId}` : undefined;
  const byProvider = new Map(gateways.map((g) => [g.provider, g]));

  const [zoneRows, available, hasGeniusV4] = session
    ? await Promise.all([
        getDb()
          .select({ id: routers.id, name: routers.name, chosen: routers.portalGateway })
          .from(routers)
          .where(eq(routers.orgId, session.orgId))
          .orderBy(asc(routers.name)),
        availablePortalGateways(session.orgId),
        getOrgGeniusV4Key(session.orgId).then(Boolean),
      ])
    : [[], new Set<PortalGateway>(), false];
  const zones = zoneRows.map((z) => ({ ...z, effective: pickPortalGateway(z.chosen, available) }));

  // Une colonne par passerelle effectivement utilisée (sans zone : l'automatique).
  const groupCount = new Map<PortalGateway | null, number>();
  for (const z of zones) groupCount.set(z.effective, (groupCount.get(z.effective) ?? 0) + 1);
  if (groupCount.size === 0) groupCount.set(pickPortalGateway(null, available), 0);
  const groups = [...groupCount].map(([gateway, count]) => ({ gateway, count }));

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
        <Link href="/admin/float#retrait" className="btn btn-sm btn-secondary ml-auto">Retrait des gains</Link>
      </div>

      <div className="mt-6">
        <PaymentRoutes groups={groups} available={available} hasGeniusV4={hasGeniusV4} />
      </div>

      <ZoneGateways zones={zones} available={[...available]} auto={pickPortalGateway(null, available)} />

      <h2 className="mt-8 font-display text-lg font-bold text-ink">Passerelles marchandes</h2>
      <p className="mt-1 text-sm text-ink-soft">
        Genius Pay, SasPay, SebPay, FeexPay et PayDunya encaissent au portail ; Paystack et PawaPay servent
        aux retraits seulement. Touchez une passerelle pour saisir ses clés.
      </p>

      <div className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper">
        {MERCHANT_ORDER.map((provider) => {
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
              webhookUrl={provider === "feexpay" ? feexpayWebhookUrl : webhookV4Url}
            />
          );
        })}
      </div>

      <p className="mt-8 text-sm text-ink-soft">
        Soldes GeniusPay et retraits des gains :{" "}
        <Link href="/admin/float#retrait" className="underline">Finances → Solde flottant</Link>.
      </p>

      <p className="mt-6 border border-line bg-clay px-4 py-3 text-xs leading-5 text-ink rounded-xl">
        Les clés sont chiffrées au repos. <strong>Genius Pay</strong>,{" "}
        <strong>SasPay</strong>, <strong>SebPay</strong>, <strong>FeexPay</strong> et <strong>PayDunya</strong> sont branchés au portail captif : une fois activés
        avec vos clés, l&apos;achat d&apos;un forfait déclenche un vrai paiement,
        puis le code d&apos;accès est créé sur le routeur et envoyé par SMS.
        Paystack et PawaPay n&apos;encaissent pas au portail ; ils servent aux
        retraits.
      </p>
    </div>
  );
}
