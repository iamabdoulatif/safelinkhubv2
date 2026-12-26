import { getOrgDial } from "@/lib/portal/org-dial";
import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { buttonClass } from "@/components/ui/Button";
import { can } from "@/lib/auth/roles";
import { getSession } from "@/lib/auth/session";
import { isReadyType, readSaved, TARIFF_UNITS, type AssistantRouter } from "@/lib/atelier/assistant";
import { getAutoSetupGateConfigPublic } from "@/lib/billing/auto-setup-authorization-actions";
import { listCaptiveTemplates } from "@/lib/captive-templates/actions";
import { getDb } from "@/lib/db";
import { bridges, packages, routerBackups, routerPortForwards, routers, sites } from "@/lib/db/schema";
import { routerOsWifiCountry } from "@/lib/mikrotik/wifi-compat";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { listPaymentGateways } from "@/lib/payment-gateways/actions";
import ConfigAssistant from "./ConfigAssistant";
import { getTr } from "@/lib/i18n/phrases/server";

export const generateMetadata = async (): Promise<Metadata> => ({ title: (await getTr())("Assistant de configuration") });

// L'application (réseau puis auto-setup) hérite du délai de la page qui l'appelle.
export const maxDuration = 300;

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ type?: string; router?: string }> }) {
  const tr = await getTr();
  const [session, params] = await Promise.all([getSession(), searchParams]);
  if (!session || !can(session.role, "routers")) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="text-xl font-semibold text-ink">{tr("Réservé aux gestionnaires du parc")}</h1>
        <p className="mt-2 text-sm text-ink-soft">{tr("Votre rôle permet de consulter les routeurs, pas de changer leurs réglages. Demandez à un administrateur de votre compte.")}</p>
        <Link href="/admin/atelier" className={buttonClass({ variant: "outline", className: "mt-6" })}>{tr("Retour à l’Atelier")}</Link>
      </div>
    );
  }

  const db = getDb();
  const rows = await db
    .select({ id: routers.id, name: routers.name, model: routers.model, status: routers.status, serverName: routers.hotspotServerName, config: routers.lastAutoSetupConfig, wifiSsid: routers.wifiSsid, templateId: routers.captiveTemplateId, whatsapp: routers.portalSupportWhatsapp, phone: routers.portalSupportPhone, vendors: routers.portalVendors, site: sites.name })
    .from(routers)
    .leftJoin(sites, eq(sites.id, routers.siteId))
    .where(and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
    .orderBy(asc(routers.name));
  const ids = rows.map((r) => r.id);
  const [nets, copies, forwards, gateways, tariffs, portals, prices, dial] = ids.length
    ? await Promise.all([
        db.select().from(bridges).where(inArray(bridges.routerId, ids)),
        db
          .selectDistinctOn([routerBackups.routerId], { routerId: routerBackups.routerId, at: routerBackups.createdAt })
          .from(routerBackups)
          .where(inArray(routerBackups.routerId, ids))
          .orderBy(routerBackups.routerId, desc(routerBackups.createdAt)),
        db
          .select({ routerId: routerPortForwards.routerId, service: routerPortForwards.service })
          .from(routerPortForwards)
          .where(and(inArray(routerPortForwards.routerId, ids), eq(routerPortForwards.status, "active"))),
        listPaymentGateways().catch(() => []),
        db.select().from(packages).where(eq(packages.orgId, session.orgId)).orderBy(asc(packages.priceCents)),
        listCaptiveTemplates(),
        getAutoSetupGateConfigPublic(),
        getOrgDial(session.orgId),
      ])
    : [[], [], [], [], [], [], null, null];
  const templates = portals.filter((t) => t.templateType === "package").map((t) => ({ id: t.id, name: t.name, isDefault: t.isDefault }));
  const fallback = (templates.find((t) => t.isDefault) ?? templates[0])?.id ?? null;

  const list: AssistantRouter[] = rows.map(({ config, wifiSsid, templateId, whatsapp, phone, vendors, ...r }) => {
    const own = nets.filter((b) => b.routerId === r.id);
    const net = own.find((b) => b.hotspotEnabled) ?? null;
    const saved = readSaved(config, wifiSsid);
    // Comme le portail : les forfaits du routeur, sinon ceux partagés par le compte.
    const mine = tariffs.filter((t) => t.routerId === r.id);
    const shown = mine.length ? mine : tariffs.filter((t) => !t.routerId && t.active);
    const known = (id: string | null | undefined) => (templates.some((t) => t.id === id) ? id! : null);
    return {
      ...r,
      saved,
      templateId: known(templateId) ?? known(saved?.templateId) ?? fallback,
      tariffs: shown.flatMap((t) => {
        const unit = TARIFF_UNITS.find((u) => u.stored === t.durationUnit)?.id;
        return unit ? [{ name: t.name, price: t.priceCents, amount: t.durationValue, unit, owned: Boolean(t.routerId), active: t.active }] : [];
      }),
      contact: { whatsapp: whatsapp ?? "", phone: phone ?? "", vendors: Array.isArray(vendors) ? vendors : [] },
      backupAt: copies.find((c) => c.routerId === r.id)?.at.getTime() ?? null,
      bridge: net && net.gatewayIp !== "Not configured" ? { name: net.name, gatewayIp: net.gatewayIp, subnetBits: net.subnetBits, ports: net.ports } : null,
      services: forwards.filter((f) => f.routerId === r.id).map((f) => f.service),
    };
  });

  return (
    <ConfigAssistant
      routers={list}
      templates={templates}
      prices={prices && { full: prices.priceWithContainerFcfa, light: prices.priceWithoutContainerFcfa }}
      country={routerOsWifiCountry(dial?.iso2) ? new Intl.DisplayNames(tr.locale, { type: "region" }).of(dial!.iso2) ?? null : null}
      gateways={gateways.some((g) => g.enabled)}
      initialType={isReadyType(params.type) ? params.type : null}
      initialRouter={list.some((r) => r.id === params.router) ? params.router! : null}
    />
  );
}
