import Image from "next/image";
import {
  PORTAL_METHODS,
  portalRoute,
  type PortalExperience,
  type PortalGateway,
} from "@/lib/portal/router-gateway";

export const GATEWAY_LABEL: Record<PortalGateway, string> = {
  genius_pay: "Genius Pay",
  saspay: "SasPay",
  sebpay: "SebPay",
  feexpay: "FeexPay",
  paydunya: "PayDunya",
};

const EXPERIENCE: Record<PortalExperience, { label: string; tone: string }> = {
  app: { label: "Ouvre l'app", tone: "text-ok" },
  push: { label: "PIN sur le téléphone", tone: "text-warn" },
  code: { label: "Code #144*82# avant", tone: "text-warn" },
  web: { label: "Page web", tone: "text-ink-soft" },
  card: { label: "Page carte 3-D Secure", tone: "text-ink" },
  none: { label: "Indisponible", tone: "text-err" },
};

/**
 * Vue « par moyen de paiement » : une ligne par moyen du portail, avec la
 * passerelle qui l'encaisse et ce que voit le client. Une colonne par
 * passerelle effectivement utilisée par les zones (souvent une seule).
 */
export default function PaymentRoutes({
  groups,
  available,
  hasGeniusV4,
}: {
  /** Passerelles effectives des zones, avec leur nombre de zones. */
  groups: { gateway: PortalGateway | null; count: number }[];
  available: ReadonlySet<PortalGateway>;
  hasGeniusV4: boolean;
}) {
  const multi = groups.length > 1;
  return (
    <section className="rounded-xl border border-line bg-paper">
      <div className="p-4 sm:p-6">
        <h2 className="font-display text-lg font-bold text-ink">Moyens de paiement</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Ce que voit le client au portail, et qui encaisse. L&apos;argent arrive sur votre
          compte marchand : SafeLinkHub ne touche jamais les fonds.
        </p>
      </div>
      <ul className="divide-y divide-line border-t border-line">
        {PORTAL_METHODS.map((m) => (
          <li
            key={m.id}
            className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-center sm:px-6"
          >
            <div className="flex items-center gap-2.5">
              <Image src={m.logo} alt="" width={28} height={28} className="h-7 w-7 rounded-md object-contain" />
              <span className="font-medium text-ink" translate="no">
                {m.label}
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {groups.map((g) => {
                const r = portalRoute(g.gateway, m.id, available, hasGeniusV4);
                const exp = EXPERIENCE[r.experience];
                return (
                  <div key={g.gateway ?? "none"} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    {multi ? (
                      <span className="text-xs text-ink-soft">
                        Zones {g.gateway ? GATEWAY_LABEL[g.gateway] : "sans passerelle"} ({g.count})
                      </span>
                    ) : null}
                    <span className="text-ink">{r.via ? GATEWAY_LABEL[r.via] : "Aucune passerelle"}</span>
                    <span className={`rounded-full border border-line bg-clay px-2.5 py-0.5 text-xs font-bold ${exp.tone}`}>
                      {exp.label}
                    </span>
                    {r.via ? (
                      <a href={`#passerelle-${r.via}`} className="ml-auto text-xs text-ink-soft underline underline-offset-2 hover:text-ink">
                        Réglages
                      </a>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
