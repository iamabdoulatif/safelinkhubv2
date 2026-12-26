"use client";

import { useId } from "react";
import { useSearchParams } from "next/navigation";
import ResourcesPanel from "./ResourcesPanel";
import ServicesWizard from "./ServicesWizard";
import AuditPanel from "./AuditPanel";
import ContentFilterPanel from "./ContentFilterPanel";
import CaptivePortalPanel from "./CaptivePortalPanel";
import CapportPanel from "./CapportPanel";
import UsagePanel from "./UsagePanel";
import DualWanPanel from "./DualWanPanel";
import WanStealthPanel from "./WanStealthPanel";
import MultiwanPremiumPanel from "./MultiwanPremiumPanel";
import TrafficHistoryPanel from "./TrafficHistoryPanel";
import TicketDiagnosisPanel from "./TicketDiagnosisPanel";
import MaintenancePanel from "./MaintenancePanel";
import { useTr } from "@/lib/i18n/phrases/client";

export type TabKey = "overview" | "multiwan" | "history" | "diagnostic" | "filter" | "usage" | "resources" | "services";

/* Ordre = fréquence d'usage : ce qu'on regarde tous les jours d'abord, la
   configuration (une fois) en dernier. « Santé » garde la clé diagnostic :
   le parc y envoie les routeurs muets par ?tab=diagnostic.
   Libellés courts : à huit onglets, les longs débordaient même sur grand écran. */
const TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "Vue d'ensemble" },
  { key: "diagnostic", label: "Santé" },
  { key: "history", label: "Historique" },
  { key: "usage", label: "Consommation" },
  { key: "resources", label: "Ressources" },
  { key: "filter", label: "Filtrage" },
  { key: "services", label: "Services" },
  { key: "multiwan", label: "Partage de charge" },
];

/** Ouvre un onglet depuis n'importe où sur la fiche (bouton Maintenance de
 *  l'en-tête) : l'URL porte l'onglet, la barre la suit. */
export function openRouterTab(key: TabKey) {
  const url = new URL(window.location.href);
  url.searchParams.set("tab", key);
  window.history.replaceState(null, "", url);
  document.getElementById("router-sections")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export default function RouterDetailTabs({
  routerId,
  online,
  overview,
  routerName,
  initialTab = "overview",
}: {
  routerId: string;
  routerName: string;
  online: boolean;
  overview: React.ReactNode;
  /* Onglet d'arrivée, porté par ?tab= : le parc envoie « Diagnostiquer » sur
     un routeur muet, et le lien doit ouvrir le diagnostic — pas la vue
     d'ensemble, en laissant l'exploitant chercher l'onglet lui-même. */
  initialTab?: TabKey;
}) {
  const tr = useTr();
  /* L'onglet vit dans l'URL (?tab=) : un lien, un rechargement ou le bouton
     Maintenance de l'en-tête retombent sur le même. */
  const fromUrl = useSearchParams().get("tab");
  const active = TABS.find((t) => t.key === fromUrl)?.key ?? initialTab;
  const setActive = (key: TabKey) => {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", key);
    window.history.replaceState(null, "", url);
  };
  const baseId = useId();

  return (
    <div id="router-sections" className="mt-10 scroll-mt-20">
      <div
        role="tablist"
        aria-label={tr("Sections du routeur")}
        className="-mx-4 flex snap-x scroll-px-4 gap-6 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] md:mx-0 md:gap-4 md:px-0 xl:gap-7 [&::-webkit-scrollbar]:hidden"
      >
        {TABS.map(({ key, label }) => {
          const selected = active === key;
          return (
            <button
              key={key}
              role="tab"
              id={`${baseId}-tab-${key}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${key}`}
              onClick={() => setActive(key)}
              tabIndex={selected ? 0 : -1}
              onKeyDown={(e) => {
                // Flèches ← → entre onglets (motif ARIA « tablist »), Home/End aux bornes.
                const i = TABS.findIndex((t) => t.key === key);
                const next =
                  e.key === "ArrowRight" ? (i + 1) % TABS.length
                  : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length
                  : e.key === "Home" ? 0
                  : e.key === "End" ? TABS.length - 1
                  : -1;
                if (next < 0) return;
                e.preventDefault();
                setActive(TABS[next].key);
                document.getElementById(`${baseId}-tab-${TABS[next].key}`)?.focus();
              }}
              className={`relative shrink-0 snap-start whitespace-nowrap pb-3 pt-1 text-sm transition-colors duration-150 after:absolute after:inset-x-0 after:-bottom-px after:h-[2px] after:rounded-full after:transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-deep ${
                selected
                  ? "font-semibold text-ink after:bg-ink"
                  : "font-medium text-ink-soft after:bg-transparent hover:text-ink hover:after:bg-line-strong"
              }`}
            >
              {tr(label)}
            </button>
          );
        })}
      </div>

      {TABS.map(({ key }) => (
        <div
          key={key}
          role="tabpanel"
          id={`${baseId}-panel-${key}`}
          aria-labelledby={`${baseId}-tab-${key}`}
          hidden={active !== key}
          className="pt-6 md:pt-8"
        >
          {active === key &&
            (key === "overview" ? (
              overview
            ) : key === "history" ? (
              <TrafficHistoryPanel routerId={routerId} />
            ) : key === "multiwan" ? (
              <div className="space-y-10">
                {online && <DualWanPanel routerId={routerId} />}
                <MultiwanPremiumPanel routerId={routerId} />
              </div>
            ) : key === "diagnostic" ? (
              <div className="space-y-10">
                {online ? (
                  <AuditPanel routerId={routerId} />
                ) : (
                  <p className="rounded-2xl border border-line bg-paper px-5 py-8 text-center text-sm text-ink-soft">
                    {tr("Le routeur ne répond pas : l'analyse et l'entretien reviennent dès qu'il est en ligne.")}
                  </p>
                )}
                <MaintenancePanel routerId={routerId} routerName={routerName} online={online} />
                {online && <TicketDiagnosisPanel routerId={routerId} />}
              </div>
            ) : !online ? (
              <p className="rounded-2xl border border-line bg-paper px-5 py-8 text-center text-sm text-ink-soft">
                {tr("Le routeur doit être en ligne pour lire ses informations en direct.")}
              </p>
            ) : key === "filter" ? (
              <ContentFilterPanel routerId={routerId} />
            ) : key === "usage" ? (
              <UsagePanel routerId={routerId} />
            ) : key === "resources" ? (
              <ResourcesPanel routerId={routerId} />
            ) : (
              <>
                <CaptivePortalPanel routerId={routerId} />
                <CapportPanel routerId={routerId} />
                <ServicesWizard routerId={routerId} />
                <WanStealthPanel routerId={routerId} />
              </>
            ))}
        </div>
      ))}
    </div>
  );
}
