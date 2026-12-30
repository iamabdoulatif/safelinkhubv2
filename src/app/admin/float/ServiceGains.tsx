import Link from "next/link";
import { getServiceGains } from "@/lib/admin/platform-gains";
import GainsTable, { xof } from "./GainsTable";

/** Gains de la plateforme : auto-setup, accès distants et commissions. Super-admin seulement. */
export default async function ServiceGains() {
  const g = await getServiceGains();
  return (
    <section className="mt-6">
      <h2 className="text-lg font-semibold text-ink">Gains auto-setup, accès distants</h2>
      <p className="mt-1 max-w-[65ch] text-sm text-ink-soft">
        Ce que les organisateurs vous ont payé. {xof(g.online)} ont été payés en ligne, sur le compte de
        paiement de la plateforme, et {xof(g.manual)} à la main (Wave, Orange…), validés par vous.
      </p>
      <GainsTable caption="Gains auto-setup, accès distants et commissions" unit="paiement" rows={g.rows} />
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink">
        <p>
          Commission sur les retraits :{" "}
          <strong className="font-semibold">{g.commissionBps ? `${(g.commissionBps / 100).toLocaleString("fr-FR")} %` : "0 %, retraits gratuits"}</strong>
          {g.commissionsLost > 0 && <span className="text-warn">{` · ${g.commissionsLost} non perçue${g.commissionsLost > 1 ? "s" : ""}`}</span>}
        </p>
        <Link href="/admin/payouts#commission" className="inline-flex min-h-11 items-center font-semibold underline">Changer la commission</Link>
        <Link href="/admin/analytics" className="inline-flex min-h-11 items-center font-semibold underline">Voir le détail des ventes</Link>
      </div>
    </section>
  );
}
