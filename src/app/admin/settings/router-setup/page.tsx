import Link from "next/link";
import { ChevronRight, Smartphone } from "lucide-react";
import { and, eq, desc } from "drizzle-orm";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { getDb } from "@/lib/db";
import { routers, bridges } from "@/lib/db/schema";
import { getSession } from "@/lib/auth/session";
import { isIP } from "node:net";
import MethodTabs from "./MethodTabs";
import { getRelayPublicHost } from "@/lib/mikrotik/relay";
import { relayConnectTo } from "@/lib/mikrotik/openvpn-install-script";
import StepIndicator from "./StepIndicator";
import { internetProvider } from "@/lib/mikrotik/internet-providers";
import NouraGuide from "@/components/support/NouraGuide";
import RouterSetupWizard from "./RouterSetupWizard";
import RouterReconnecting from "./RouterReconnecting";
import RouterResetButton from "./RouterResetButton";
import { getAutoSetupProgress } from "@/lib/billing/auto-setup-draft-actions";
import { getTr } from "@/lib/i18n/phrases/server";

// provisionHotspotStack (the "Lancer l'auto-setup complet" Server Action
// on this page) runs dozens of sequential RouterOS API round-trips plus
// a container-image pull/start wait loop that alone can take up to 3
// minutes — comfortably past the platform's default Server Action
// timeout. Without raising it here (Server Actions inherit their
// timeout from the page they're invoked on, not their own file), Vercel
// kills the function mid-run once the MikHmon container step actually
// has to wait on a real Docker Hub pull, and the wizard's "Configuration
// en cours..." button just hangs forever waiting on a response that
// will never arrive.
export const maxDuration = 300;

export default async function RouterSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; router?: string; etape?: string }>;
}) {
  const tr = await getTr();
  const session = await getSession();
  const db = getDb();
  const params = await searchParams;

  const orgRouters = session
    ? await db
        .select()
        .from(routers)
        .where(and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
        .orderBy(desc(routers.createdAt))
    : [];

  // "?new=1" (bouton « Lier un MikroTik ») force l'Étape 1 de connexion
  // même quand un routeur déjà configuré est en ligne — sans ce mode, la
  // page rouvrait toujours le wizard du dernier routeur et il était
  // impossible d'en lier un deuxième. "?router=<id>" ouvre le wizard d'un
  // routeur précis. Par défaut : le plus récent (comportement historique).
  const forceNew = params.new === "1";
  const router = params.router
    ? orgRouters.find((r) => r.id === params.router) ?? orgRouters[0]
    : orgRouters[0];

  // Dans le mode « nouveau », la bannière d'état ne doit référencer qu'une
  // liaison encore en cours (routeur pas encore en ligne) — jamais le
  // routeur déjà configuré.
  const pendingRouter = orgRouters.find((r) => r.status !== "online");
  const onlineRouter = orgRouters.find((r) => r.status === "online");

  const isOnline = !forceNew && Boolean(router && router.status === "online");
  // Routeur déjà passé par l'étape 1 et coupé en plein parcours (redémarrage,
  // coupure de courant du device-mode) : on attend son retour au lieu de
  // réafficher le script de connexion.
  const reconnecting =
    !isOnline &&
    !forceNew &&
    (params.etape === "3" || params.etape === "4") &&
    router?.id === params.router &&
    router?.lastSyncAt != null;
  const bannerRouter = forceNew ? pendingRouter : router;

  const routerBridges = isOnline
    ? await db.select().from(bridges).where(eq(bridges.routerId, router!.id))
    : [];
  // Saisie enregistrée sur le serveur : retrouvée sur n'importe quel appareil.
  const savedSetup = isOnline ? (await getAutoSetupProgress(router!.id)).setup : null;

  return (
    <div className={`avec-noura mx-auto ${isOnline ? "max-w-6xl" : "max-w-3xl"}`}>
      <div className="text-center">
        <h1 className="text-ink text-2xl font-semibold tracking-tight">
          {tr("Configuration automatique du routeur")}
        </h1>
        <p className="mx-auto mt-2 max-w-xl text-sm text-ink-soft">
          {tr("Configurez votre appareil MikroTik RouterOS avec SafeLinkHub en quatre étapes : connexion de l'appareil, topologie réseau, configuration automatique, puis installation — cette dernière démarre toute seule.")}
        </p>
      </div>

      {reconnecting ? (
        <div className="mt-6 flex flex-col gap-4 sm:mt-8">
          <StepIndicator steps={[1, 2, 3, 4]} currentStep={params.etape === "4" ? 4 : 3} />
          <RouterReconnecting routerId={router!.id} routerName={router!.name} />
          <Link href={`/admin/settings/router-setup?router=${router!.id}`} className="self-center text-sm text-ink-soft underline hover:text-ink">
            {tr("Le routeur a été réinitialisé ? Relier à nouveau")}
          </Link>
        </div>
      ) : !isOnline ? (
        <>
          <StepIndicator steps={[1, 2, 3, 4]} currentStep={1} />
          <NouraGuide />

          {forceNew && onlineRouter && (
            <div className="mt-4 rounded-lg border border-line-soft bg-clay px-4 py-2.5 text-sm text-ink-soft">
              {tr("Vous liez un nouvel appareil. \"")}{onlineRouter.name}{tr("\" reste configuré —")}{" "}
              <a
                href={`/admin/settings/router-setup?router=${onlineRouter.id}`}
                className="font-medium text-ink underline"
              >
                {tr("reprendre sa configuration")}
              </a>
              .
            </div>
          )}

          {bannerRouter && (
            <div className="mt-4 flex items-center justify-between rounded-lg border border-line-soft bg-clay px-4 py-2.5">
              <span className="text-sm text-ink-soft">
                {tr("Configuration en cours pour \"")}{bannerRouter.name}&quot;
                {bannerRouter.status === "pending" || bannerRouter.status === "installing"
                  ? tr(" (en attente de connexion)")
                  : ""}
                .
              </span>
              <RouterResetButton
                routerId={bannerRouter.id}
                label={tr("Réinitialiser le processus")}
                confirmLabel={tr("Annuler cette configuration et repartir de zéro")}
              />
            </div>
          )}
          <Link
            href="/admin/settings/router-setup/telephone"
            className="my-4 flex items-center gap-3 rounded-xl border border-brand-deep/25 bg-brand/15 px-4 py-3"
          >
            <Smartphone aria-hidden="true" className="h-5 w-5 shrink-0 text-ink" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">{tr("Installer depuis mon téléphone")}</span>
              <span className="block text-[13px] text-ink-soft">
                {tr("Android ou iPhone, sans ordinateur.")}
              </span>
            </span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-ink-soft" />
          </Link>

          <MethodTabs serverIp={await safelinkhubEgressIp()} />
        </>
      ) : (
        <>
          <div className="mt-2 text-center">
            <a
              href="/admin/settings/router-setup?new=1"
              className="text-sm text-ink-soft underline hover:text-ink"
            >
              {tr("Lier un autre MikroTik")}
            </a>
          </div>
          <RouterSetupWizard
            routerId={router!.id}
            routerName={router!.name}
            routerModel={router!.model}
            savedProvider={internetProvider(router!.internetProvider)?.id ?? (router!.linkType === "starlink" ? "starlink" : null)}
            savedSetup={savedSetup}
            initialBridges={routerBridges.map((b) => ({
              id: b.id,
              name: b.name,
              gatewayIp: b.gatewayIp,
              subnetBits: b.subnetBits,
              ports: b.ports,
              hotspotEnabled: b.hotspotEnabled,
            }))}
            savedHotspotNames={{
              serverName: router!.hotspotServerName,
            }}
            initialStep={params.etape === "4" ? 4 : params.etape === "3" ? 3 : 2}
          />
        </>
      )}
    </div>
  );
}

/**
 * L'IP par laquelle SafeLinkHub joint un routeur en connexion directe — celle
 * que le routeur doit autoriser sur son API.
 * ponytail: l'app et le relais partagent le VPS (sortie mesurée le 25/09/2026 =
 * relay.safelinkhub.io = 31.97.153.83) ; SAFELINKHUB_EGRESS_IP prend le relais
 * le jour où on les sépare.
 */
async function safelinkhubEgressIp(): Promise<string | null> {
  const ip = process.env.SAFELINKHUB_EGRESS_IP || (await relayConnectTo(getRelayPublicHost()));
  return isIP(ip) ? ip : null;
}
