import { asc, eq } from "drizzle-orm";
import { MapPin } from "lucide-react";
import { getDb } from "@/lib/db";
import { routers } from "@/lib/db/schema";
import { getSession } from "@/lib/auth/session";
import {
  availablePortalGateways,
  pickPortalGateway,
  type PortalGateway,
} from "@/lib/portal/router-gateway";
import ZoneGatewaySelect from "./ZoneGatewaySelect";

const LABEL: Record<PortalGateway, string> = { genius_pay: "Genius Pay", saspay: "SasPay" };

/**
 * « Passerelle par zone » : chaque routeur (zone Wi-Fi) choisit l'agrégateur
 * qui encaisse les achats de SON portail. Automatique = SasPay s'il est
 * activé, sinon Genius Pay.
 */
export default async function ZoneGateways() {
  const session = await getSession();
  if (!session) return null;

  const [zones, available] = await Promise.all([
    getDb()
      .select({ id: routers.id, name: routers.name, portalGateway: routers.portalGateway })
      .from(routers)
      .where(eq(routers.orgId, session.orgId))
      .orderBy(asc(routers.name)),
    availablePortalGateways(session.orgId),
  ]);
  if (zones.length === 0) return null;

  const auto = pickPortalGateway(null, available);
  const options = [
    { value: "", label: `Automatique${auto ? ` (${LABEL[auto]})` : ""}` },
    ...(["genius_pay", "saspay"] as const).map((g) => ({
      value: g,
      label: available.has(g) ? LABEL[g] : `${LABEL[g]} (non activé)`,
    })),
  ];

  return (
    <section className="mt-8">
      <div className="flex items-center gap-2">
        <MapPin aria-hidden="true" className="h-5 w-5 text-ink" />
        <h2 className="font-display text-lg font-bold text-ink">Passerelle par zone</h2>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        Choisissez l&apos;agrégateur qui encaisse les achats du portail de chaque zone. Une
        passerelle choisie mais désactivée bascule sur une passerelle active : le client peut
        toujours payer.
      </p>
      <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-paper">
        {zones.map((z) => {
          const effective = pickPortalGateway(z.portalGateway, available);
          const fallback = z.portalGateway && effective !== z.portalGateway;
          return (
            <li key={z.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="font-medium text-ink">{z.name}</p>
                <p className="text-xs text-ink-soft">
                  {effective ? `Encaisse par ${LABEL[effective]}` : "Aucune passerelle active"}
                  {fallback ? " (repli : la passerelle choisie n'est pas activée)" : ""}
                </p>
              </div>
              <ZoneGatewaySelect
                routerId={z.id}
                routerName={z.name}
                value={z.portalGateway ?? ""}
                options={options}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
