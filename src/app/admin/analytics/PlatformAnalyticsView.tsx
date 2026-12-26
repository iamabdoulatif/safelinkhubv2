"use client";

import Link from "next/link";
import { ArrowRight, Download } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import Badge, { type BadgeTone } from "@/components/ui/Badge";
import { Segments } from "@/components/ui/Filters";
import { Table, Td, Th, Tr } from "@/components/ui/Table";
import { colonnesVentes } from "@/lib/admin/colonnes-ventes";
import {
  buildPlatformSalesCsv,
  variation,
  type PlatformAnalyticsReport,
  type PlatformSaleRow,
} from "@/lib/admin/platform-analytics";
import { PAYMENT_METHODS } from "@/lib/billing/auto-setup-gate-config";
import { periodLabel, serviceLabel } from "@/lib/billing/remote-access-gate-config";
import type { AdminDictionary } from "@/lib/i18n/admin/fr";
import DateRangePicker from "../DateRangePicker";
import { NUIT } from "../nuit";
import ColonnesVentes, { nomColonne } from "./ColonnesVentes";
import { argent, compte, COULEUR_SERIE, dateHeure, nombre, pourcent } from "./format";

const ETROIT = "font-[family-name:var(--font-barlow-etroit)]";
const PAR_PAGE = 12;

type Ligne = PlatformSaleRow & { day: string };
type Filtre = "all" | "pending" | "approved" | "unused" | "rejected";

const inutilisee = (row: Ligne) => row.status === "approved" && row.consumedAt === null;
const FILTRES: Record<Filtre, (row: Ligne) => boolean> = {
  all: () => true,
  pending: (row) => row.status === "pending",
  approved: (row) => row.status === "approved",
  unused: inutilisee,
  rejected: (row) => row.status !== "approved" && row.status !== "pending",
};

const ETATS: Record<string, { tone: BadgeTone; label: string }> = {
  approved: { tone: "ok", label: "Payée" },
  pending: { tone: "warn", label: "À valider" },
};
const etat = (status: string) => ETATS[status] ?? { tone: "err" as const, label: "Refusée" };

const CAISSES: Record<string, string> = { geniuspay: "GeniusPay", stripe: "Stripe", binance: "Binance Pay" };
const caisse = (method: string) =>
  CAISSES[method] ?? PAYMENT_METHODS.find((item) => item.id === method)?.label ?? method;

const produit = (row: Ligne) =>
  row.kind === "auto_setup"
    ? "Auto-Setup"
    : ["VPN", row.service && serviceLabel(row.service), row.billingPeriod && periodLabel(row.billingPeriod)]
        .filter(Boolean)
        .join(" · ");

/**
 * Ventes de la plateforme. Même langage que la page Ventes : une bande sombre
 * qui donne le résultat en une phrase, puis de quoi l'expliquer, puis le détail.
 * Sans base ni session (page.tsx cherche les données).
 */
export default function PlatformAnalyticsView({
  report,
  previousKpis,
  rows,
  period,
  picker,
  datePickerLabels,
}: {
  report: PlatformAnalyticsReport;
  /** Mêmes indicateurs sur la fenêtre de même durée qui précède. */
  previousKpis: PlatformAnalyticsReport["kpis"];
  rows: Ligne[];
  /** « du 1er au 25 décembre » */
  period: string;
  picker: { from: string; to: string; activePreset: string | null };
  datePickerLabels: AdminDictionary["dashboard"]["datePicker"];
}) {
  const [filtre, setFiltre] = useState<Filtre>("all");
  const [colonne, setColonne] = useState<number | null>(null);
  const [limite, setLimite] = useState(PAR_PAGE);
  const journal = useRef<HTMLElement>(null);
  const { kpis } = report;
  const colonnes = useMemo(() => colonnesVentes(report.daily), [report.daily]);

  // Une colonne choisie sur une autre période ne veut plus rien dire.
  const choix = colonne !== null && colonne < colonnes.length ? colonne : null;
  const duJour = choix === null ? rows : rows.filter((row) => colonnes[choix].days.includes(row.day));
  const visibles = duJour.filter(FILTRES[filtre]);
  const options = (
    [
      ["all", "Toutes"],
      ["pending", "À valider"],
      ["approved", "Payées"],
      ["unused", "Pas utilisées"],
      ["rejected", "Refusées"],
    ] as const
  )
    .map(([value, label]) => ({ value, label, count: duJour.filter(FILTRES[value]).length }))
    .filter((o) => o.value === "all" || o.value === filtre || o.count > 0);

  function filtrer(f: Filtre) {
    setFiltre(f);
    setLimite(PAR_PAGE);
  }

  function exporter() {
    const url = URL.createObjectURL(new Blob([buildPlatformSalesCsv(rows)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `safelinkhub-ventes-${picker.from}_${picker.to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="@container -mx-4 -mb-4 -mt-4 flex min-h-[calc(100dvh-3.5rem)] flex-col font-[family-name:var(--font-barlow)] text-base md:-mx-6 md:-mb-6 lg:-mx-8 lg:-mb-8 lg:-mt-8">
      <section style={NUIT} className="bg-slate-deep px-4 pb-7 pt-7 text-white @3xl:px-8 @3xl:pb-9 @3xl:pt-10">
        <h1 className={`${ETROIT} max-w-4xl text-balance text-[34px] font-semibold leading-[1.05] tracking-[-0.015em] @3xl:text-[52px]`}>
          {kpis.approvedCount > 0 ? `${argent(kpis.totalAmountFcfa)} encaissés` : "Aucune vente encaissée"}
        </h1>
        <p className="mt-3 max-w-2xl text-[17px] leading-snug text-[#d5e0d8]">
          {phrase(kpis, previousKpis.totalAmountFcfa, period, report.daily.length)}
        </p>
        <div className="mt-6">
          <DateRangePicker {...picker} labels={datePickerLabels} />
        </div>
      </section>

      <div className="flex-1 bg-paper px-4 pb-12 text-ink @3xl:px-8">
        <ATraiter
          enAttente={kpis.pendingCount}
          inutilisees={kpis.unconsumedApprovedCount}
          onInutilisees={() => {
            setColonne(null);
            filtrer("unused");
            journal.current?.scrollIntoView({ block: "start" });
          }}
        />

        {kpis.approvedCount > 0 && (
          <>
            <section aria-label="Recettes" className="grid gap-x-14 gap-y-7 pt-8 @4xl:grid-cols-[15rem_minmax(0,1fr)] @4xl:pt-10">
              {/* La légende du graphique, c'est ce partage : pas de seconde. */}
              <dl className="grid grid-cols-2 gap-x-6 @4xl:grid-cols-1 @4xl:content-start @4xl:gap-y-7">
                <Produit
                  nom="Auto-Setup"
                  serie="auto_setup"
                  montant={kpis.autoSetupAmountFcfa}
                  avant={previousKpis.autoSetupAmountFcfa}
                  detail={compte(kpis.autoSetupSalesCount, "installation")}
                />
                <Produit
                  nom="VPN"
                  serie="vpn"
                  montant={kpis.vpnAmountFcfa}
                  avant={previousKpis.vpnAmountFcfa}
                  detail={`${nombre(kpis.vpnSalesCount)} accès distant${kpis.vpnSalesCount > 1 ? "s" : ""}`}
                />
              </dl>
              <ColonnesVentes
                colonnes={colonnes}
                choix={choix}
                onChoix={(i) => {
                  setColonne(i);
                  filtrer("all");
                }}
              />
            </section>

            <div className="mt-10 grid gap-x-14 gap-y-10 border-t border-line pt-8 @3xl:grid-cols-2 @5xl:grid-cols-3">
              <Bloc titre="De la demande à l’utilisation">
                <Barre nom="Demandes" valeur={nombre(kpis.requestCount)} part={1} />
                <Barre nom="Payées" valeur={nombre(kpis.approvedCount)} note={pourcent(kpis.conversionRate)} part={kpis.approvedCount / kpis.requestCount} />
                <Barre nom="Utilisées" valeur={nombre(kpis.consumedCount)} note={`${pourcent(kpis.activationRate)} des payées`} part={kpis.consumedCount / kpis.requestCount} />
              </Bloc>
              <Bloc titre="Moyens de paiement">
                {report.paymentMethods.map((m) => (
                  <Barre key={m.method} nom={caisse(m.method)} valeur={argent(m.amountFcfa)} note={compte(m.count, "vente")} part={m.amountFcfa / Math.max(1, report.paymentMethods[0].amountFcfa)} />
                ))}
              </Bloc>
              <Bloc titre="Accès VPN vendus">
                {report.services.length === 0 ? (
                  <li className="text-ink-soft">Aucun sur cette période.</li>
                ) : (
                  report.services.map((s) => (
                    <Barre key={s.service} nom={serviceLabel(s.service)} valeur={argent(s.amountFcfa)} note={compte(s.count, "vente")} part={s.amountFcfa / Math.max(1, report.services[0].amountFcfa)} />
                  ))
                )}
              </Bloc>
            </div>
          </>
        )}

        <section ref={journal} aria-labelledby="journal" className="mt-10 scroll-mt-20 border-t border-line pt-8">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <h2 id="journal" className={`${ETROIT} text-[28px] font-semibold leading-tight`}>Demandes</h2>
            {rows.length > 0 && (
              <button type="button" onClick={exporter} className="btn btn-md btn-outline">
                <Download aria-hidden="true" className="h-4 w-4" /> Exporter en CSV
              </button>
            )}
          </div>
          {rows.length === 0 ? (
            <p className="mt-2 text-ink-soft">Aucune demande {period}. Élargissez la période.</p>
          ) : (
            <>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1">
                <Segments label="Filtrer par état" value={filtre} onChange={filtrer} options={options} />
                {choix !== null && (
                  <button type="button" onClick={() => setColonne(null)} className="min-h-11 text-left text-brand-deep underline underline-offset-4 hover:text-ink">
                    Seulement {nomColonne(colonnes[choix])}. Tout revoir
                  </button>
                )}
              </div>
              <p role="status" className="sr-only">{compte(visibles.length, "demande")}</p>
              <Journal rows={visibles.slice(0, limite)} />
              {visibles.length > limite && (
                <button type="button" onClick={() => setLimite(visibles.length)} className="btn btn-md btn-outline mt-4 w-full @3xl:w-auto">
                  Afficher les {nombre(visibles.length - limite)} autres
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/** Le résultat en clair : la période, le nombre, et la comparaison. */
function phrase(kpis: PlatformAnalyticsReport["kpis"], avant: number, period: string, jours: number) {
  if (kpis.approvedCount === 0) {
    return `Rien d’encaissé ${period}${avant > 0 ? `, contre ${argent(avant)} sur les ${jours} jours d’avant` : ""}.`;
  }
  const debut = `${compte(kpis.approvedCount, "vente")} ${period}, à ${compte(kpis.activeOrganizations, "client")}, soit ${argent(kpis.totalAmountFcfa / kpis.approvedCount)} en moyenne.`;
  const v = variation(kpis.totalAmountFcfa, avant);
  const avantLabel = jours === 1 ? "la veille" : `les ${jours} jours d’avant`;
  // Rien avant : aucune comparaison plutôt qu'un chiffre inventé.
  if (!v.comparable) return debut;
  // « 19 418 % de plus » ne parle à personne : au-delà du triple, on compte en fois.
  if (v.pourcent >= 200) return `${debut} C’est ${nombre(kpis.totalAmountFcfa / avant)} fois la recette ${jours === 1 ? "de la veille" : `des ${jours} jours d’avant`} (${argent(avant)}).`;
  if (v.sens === "stable") return `${debut} Autant que ${avantLabel}.`;
  return `${debut} C’est ${pourcent(Math.abs(v.pourcent))} de ${v.sens === "hausse" ? "plus" : "moins"} que ${avantLabel} (${argent(avant)}).`;
}

/** Ce qui attend un geste. Rien à faire : rien à l'écran. */
function ATraiter({ enAttente, inutilisees, onInutilisees }: { enAttente: number; inutilisees: number; onInutilisees: () => void }) {
  if (enAttente + inutilisees <= 0) return null;
  const ligne = "group flex min-h-14 w-full items-center gap-3 py-2 text-left";
  const fleche = <ArrowRight aria-hidden="true" className="ml-auto h-4 w-4 shrink-0 text-ink-soft transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />;
  return (
    <ul role="list" aria-label="À traiter" className="divide-y divide-line border-b border-line @3xl:flex @3xl:divide-x @3xl:divide-y-0">
      {enAttente > 0 && (
        <li className="@3xl:flex-1 @3xl:pr-6">
          <Link href="/admin/authorizations" className={ligne}>
            <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-warn px-2 text-sm font-semibold tabular-nums text-white">{enAttente}</span>
            <span className="font-medium">{enAttente > 1 ? "demandes attendent" : "demande attend"} votre décision</span>
            {fleche}
          </Link>
        </li>
      )}
      {inutilisees > 0 && (
        <li className="@3xl:flex-1 @3xl:pl-6 @3xl:first:pl-0">
          <button type="button" onClick={onInutilisees} className={ligne}>
            <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-line px-2 text-sm font-semibold tabular-nums">{inutilisees}</span>
            <span className="font-medium">{inutilisees > 1 ? "ventes payées ne sont" : "vente payée n’est"} pas encore {inutilisees > 1 ? "utilisées" : "utilisée"}</span>
            {fleche}
          </button>
        </li>
      )}
    </ul>
  );
}

function Produit({ nom, serie, montant, avant, detail }: { nom: string; serie: keyof typeof COULEUR_SERIE; montant: number; avant: number; detail: string }) {
  return (
    <div>
      <dt className="flex items-center gap-2 font-medium">
        <span aria-hidden="true" className="h-3 w-3 rounded-[3px]" style={{ background: COULEUR_SERIE[serie] }} />
        {nom}
      </dt>
      <dd className={`${ETROIT} mt-1 whitespace-nowrap text-[30px] font-semibold leading-none @3xl:text-[36px]`}>{argent(montant)}</dd>
      <dd className="mt-2 text-[15px] leading-5 text-ink-soft">
        {detail}
        <br />
        {avant > 0 ? `${argent(avant)} avant` : "rien avant"}
      </dd>
    </div>
  );
}

function Bloc({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className={`${ETROIT} text-[21px] font-semibold leading-tight`}>{titre}</h2>
      <ul role="list" className="mt-4 space-y-4">{children}</ul>
    </section>
  );
}

function Barre({ nom, valeur, note, part }: { nom: string; valeur: string; note?: string; part: number }) {
  return (
    <li>
      <p className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 truncate">{nom}</span>
        <span className="shrink-0 tabular-nums">
          {note && <span className="mr-2 text-[15px] text-ink-soft">{note}</span>}
          <span className="font-semibold">{valeur}</span>
        </span>
      </p>
      <span aria-hidden="true" className="mt-1.5 block h-2 rounded-r-[3px] bg-slate-deep" style={{ width: `max(3px, ${Math.min(part, 1) * 100}%)` }} />
    </li>
  );
}

function Pastille({ row }: { row: Ligne }) {
  return <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: COULEUR_SERIE[row.kind] }} />;
}

/** Liste au doigt, tableau dès qu'il y a la place : jamais de défilement de côté. */
function Journal({ rows }: { rows: Ligne[] }) {
  if (rows.length === 0) return <p className="mt-4 text-ink-soft">Aucune demande avec ce filtre.</p>;
  return (
    <>
      <ul role="list" className="mt-3 divide-y divide-line @3xl:hidden">
        {rows.map((row) => (
          <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 py-3.5">
            <p className="truncate font-semibold">{row.orgName}</p>
            <p className="text-right font-semibold tabular-nums">{argent(row.amountFcfa)}</p>
            <p className="flex min-w-0 items-center gap-2 text-[15px] text-ink-soft">
              <Pastille row={row} />
              <span className="truncate">{produit(row)}</span>
            </p>
            <p className="justify-self-end"><Badge tone={etat(row.status).tone}>{etat(row.status).label}</Badge></p>
            <p className="col-span-2 truncate text-[15px] text-ink-soft">
              {dateHeure(row.createdAt)} · {caisse(row.paymentMethod)}
              {inutilisee(row) && " · pas encore utilisée"}
            </p>
          </li>
        ))}
      </ul>
      <Table className="mt-4 hidden @3xl:block" caption="Demandes VPN et Auto-Setup">
        <thead>
          <tr>
            <Th>Client</Th>
            <Th>Produit</Th>
            <Th>Date</Th>
            <Th>Paiement</Th>
            <Th>État</Th>
            <Th numeric>Montant</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Tr key={row.id}>
              <Td>
                <p className="max-w-64 truncate font-semibold">{row.orgName}</p>
                <p className="max-w-64 truncate text-[13px] text-ink-soft" title={row.requesterEmail}>{row.requesterName}, {row.requesterEmail}</p>
              </Td>
              <Td>
                <span className="flex items-center gap-2"><Pastille row={row} />{produit(row)}</span>
              </Td>
              <Td className="whitespace-nowrap tabular-nums text-ink-soft">{dateHeure(row.createdAt)}</Td>
              <Td className="text-ink-soft">{caisse(row.paymentMethod)}</Td>
              <Td>
                <Badge tone={etat(row.status).tone}>{etat(row.status).label}</Badge>
                {inutilisee(row) && <span className="mt-0.5 block text-[13px] text-ink-soft">pas encore utilisée</span>}
              </Td>
              <Td numeric className="whitespace-nowrap font-semibold">{argent(row.amountFcfa)}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
