import { TriangleAlert, Wallet } from "lucide-react";
import { requireCapability } from "@/lib/auth/session";
import { getOrgPaydunyaCreds, getPaydunyaBalances } from "@/lib/payment-gateways/paydunya";
import { formatPayoutAmount } from "@/lib/payment-gateways/payout-catalog";

/** Solde PayDunya par pays (lecture seule). Rien si PayDunya n'est pas activé. */
export default async function PaydunyaBalanceCard() {
  const session = await requireCapability("billing");
  const creds = session && (await getOrgPaydunyaCreds(session.orgId));
  if (!creds) return null;
  const res = await getPaydunyaBalances(creds);

  return (
    <section className="mt-8">
      <div className="flex items-center gap-2">
        <Wallet aria-hidden="true" className="h-5 w-5 text-ink" />
        <h2 className="font-display text-lg font-bold text-ink">Solde PayDunya</h2>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        PayDunya précise que ce montant est approximatif : le solde exact est celui de votre compte
        PayDunya. Les retraits PayDunya se font sur leur site.
      </p>
      {res.ok ? (
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {res.balances.map((b) => (
            <div key={b.label ?? b.currency} className="rounded-xl border border-line bg-paper p-4">
              <p className="text-sm text-ink-soft">{b.label ?? "Tous les pays"}</p>
              <p className="mt-1 font-display text-2xl font-extrabold text-ink">{formatPayoutAmount(Math.round(b.amount), b.currency)}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 flex items-center gap-2 rounded-xl border border-warn bg-warn/10 px-4 py-3 text-sm text-ink">
          <TriangleAlert aria-hidden="true" className="h-4 w-4 shrink-0 text-warn" />
          Solde momentanément indisponible : {res.error}
        </p>
      )}
    </section>
  );
}
