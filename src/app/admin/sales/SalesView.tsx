"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import DateRangePicker from "../DateRangePicker";
import { salesCsv } from "@/lib/sales/summary";
import type { VueVentes } from "@/lib/sales/grille";
import type { AdminDictionary } from "@/lib/i18n/admin";

type Vente = VueVentes["sales"][number];
type Mode = "zone" | "package" | "gateway";

const ETROIT = "font-[family-name:var(--font-barlow-etroit)]";
const PAR_PAGE = 50;

/* La bande sombre réemploie les composants clairs de l'admin (sélecteur de
   dates, champs) : on retourne leurs jetons au lieu de les redessiner. */
const NUIT = {
  "--ink": "#ffffff",
  "--ink-soft": "#c3d2c8",
  "--paper": "#24462f",
  "--clay": "#2c5438",
  "--line": "#3b5e47",
  "--line-soft": "#0d2415",
  "--line-strong": "#7d9c86",
  colorScheme: "dark",
} as CSSProperties;

/** Plus la case est claire, plus elle a rapporté (part de la plus forte case). */
function teinte(part: number): { background: string; color: string } {
  const [seuilFond, encre] =
    part > 0.8 ? ["#d6f344", "#10160f"]
    : part > 0.5 ? ["#bee045", "#10160f"]
    : part > 0.33 ? ["#a6d049", "#10160f"]
    : part > 0.18 ? ["#7fb04b", "#10160f"]
    : part > 0.09 ? ["#3f7848", "#ffffff"]
    : ["#2f5f3d", "#ffffff"];
  return { background: seuilFond, color: encre };
}

/**
 * La grille des ventes : zones (ou forfaits, ou caisses) en lignes, jours en
 * colonnes. On voit d'un coup d'œil quelle zone vend et laquelle dort ; un clic
 * sur une case, une ligne ou une barre ouvre les ventes en dessous.
 * Sans base ni session (page.tsx cherche les données).
 */
export default function SalesView({
  vue,
  t,
  locale,
  picker,
  datePickerLabels,
  gateways,
  gateway,
}: {
  vue: VueVentes;
  t: AdminDictionary["finance"]["sales"]["grid"];
  locale: string;
  picker: { from: string; to: string; activePreset: string | null };
  datePickerLabels: AdminDictionary["dashboard"]["datePicker"];
  /** Passerelles présentes sur la période (filtre « caisse »). */
  gateways: { label: string; slug: string; count: number }[];
  /** Passerelle filtrée (?gw=), ou null = toutes. */
  gateway: string | null;
}) {
  const [mode, setMode] = useState<Mode>("zone");
  const [choix, setChoix] = useState<{ ligne: string | null; col: number | null }>({ ligne: null, col: null });
  const [limite, setLimite] = useState(PAR_PAGE);
  const bande = useRef<HTMLDivElement>(null);
  const defilant = useRef<HTMLDivElement>(null);
  const { columns, sales } = vue;

  // Période longue sur téléphone : la grille défile, on montre d'abord la fin.
  useEffect(() => {
    if (defilant.current) defilant.current.scrollLeft = defilant.current.scrollWidth;
  }, [columns.length]);

  // Pas de toLocaleString ici : le serveur et le navigateur n'écrivent pas
  // tous l'espace des milliers pareil, et React le signale.
  const nombre = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, locale === "fr" ? " " : ",");
  const argent = (n: number) => `${nombre(n)} ${t.currency}`;
  const compte = (n: number) => `${nombre(n)} ${n > 1 ? t.sales : t.sale}`;

  const cle = (v: Vente) => (mode === "zone" ? (v.routerId ?? "—") : mode === "package" ? v.packageName : v.gateway);
  const nom = (v: Vente) => (mode === "zone" ? (v.routerName ?? t.unknownZone) : cle(v));
  const groupes = new Map<string, { cle: string; nom: string; total: number; derniere: string; cases: number[] }>();
  const parColonne = columns.map(() => 0);
  for (const v of sales) {
    const k = cle(v);
    // Ventes rangées de la plus récente à la plus ancienne : la première vue est la dernière faite.
    const g = groupes.get(k) ?? { cle: k, nom: nom(v), total: 0, derniere: v.when, cases: columns.map(() => 0) };
    g.total += v.priceCents;
    g.cases[v.col] += v.priceCents;
    parColonne[v.col] += v.priceCents;
    groupes.set(k, g);
  }
  const lignes = [...groupes.values()].sort((a, b) => b.total - a.total);
  const maxCase = Math.max(1, ...lignes.flatMap((l) => l.cases));
  const maxColonne = Math.max(1, ...parColonne);

  // Une sélection d'une autre période ou d'un autre filtre ne veut plus rien dire.
  const ligne = choix.ligne !== null && groupes.has(choix.ligne) ? choix.ligne : null;
  const col = choix.col !== null && choix.col < columns.length ? choix.col : null;
  const choisi = ligne !== null || col !== null;
  const visibles = sales.filter((v) => (ligne === null || cle(v) === ligne) && (col === null || v.col === col));
  const revenu = visibles.reduce((s, v) => s + v.priceCents, 0);
  const net = visibles.reduce((s, v) => s + v.priceCents - v.commissionCents, 0);
  const tous = { zone: t.allZones, package: t.allPackages, gateway: t.allGateways }[mode];

  function choisir(l: string | null, c: number | null) {
    const meme = l === ligne && c === col;
    setChoix(meme ? { ligne: null, col: null } : { ligne: l, col: c });
    setLimite(PAR_PAGE);
    // Juste assez pour que le résultat du clic soit à l'écran, grille comprise si possible.
    requestAnimationFrame(() => bande.current?.scrollIntoView({ block: "nearest" }));
  }

  function exporter() {
    // BOM UTF-8 pour qu'Excel lise les accents.
    const url = URL.createObjectURL(new Blob([`﻿${salesCsv(visibles)}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ventes-${picker.from}_${picker.to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const dansChoix = (l: string, c: number) => choisi && (ligne === null || ligne === l) && (col === null || col === c);

  return (
    <div className="@container -mx-4 -mb-4 -mt-4 flex min-h-[calc(100dvh-3.5rem)] flex-col font-[family-name:var(--font-barlow)] text-base md:-mx-6 md:-mb-6 lg:-mx-8 lg:-mb-8 lg:-mt-8">
      <section style={NUIT} className={`bg-slate-deep px-4 pb-8 pt-7 text-white @3xl:px-8 @3xl:pb-10 @3xl:pt-10 ${sales.length ? "" : "flex-1"}`}>
        <h1 className={`${ETROIT} max-w-4xl text-balance text-[34px] font-semibold leading-[1.05] tracking-[-0.015em] @3xl:text-[52px]`}>
          {vue.title}
        </h1>
        <p className="mt-3 max-w-2xl text-[17px] leading-snug text-[#d5e0d8]">{vue.text}</p>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
          <DateRangePicker from={picker.from} to={picker.to} activePreset={picker.activePreset} labels={datePickerLabels} />
          {gateways.length > 1 || gateway ? (
            <nav aria-label={t.gatewayFilter} className="flex flex-wrap gap-x-5">
              {[{ label: t.allGateways, slug: null as string | null, count: 0 }, ...gateways].map((g) => (
                <Link
                  key={g.slug ?? "all"}
                  href={`?from=${picker.from}&to=${picker.to}${g.slug ? `&gw=${g.slug}` : ""}`}
                  scroll={false}
                  aria-current={gateway === g.slug ? "page" : undefined}
                  className="inline-flex min-h-11 items-center border-b-[3px] border-transparent text-slate-deep-soft hover:text-white aria-[current=page]:border-brand aria-[current=page]:font-semibold aria-[current=page]:text-white"
                >
                  {g.label}
                  {g.slug ? <span className="ml-1.5 tabular-nums">{g.count}</span> : null}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>

        {sales.length > 0 && (
          <div ref={defilant} className="mt-8 overflow-x-auto">
            <table
              // Largeur minimale d'une colonne ; en dessous, la grille défile.
              className="w-full min-w-[calc(11.5rem+var(--n)*var(--pas))] table-fixed border-collapse @3xl:min-w-[calc(17.5rem+var(--n)*max(1.25rem,var(--pas)))] @4xl:min-w-[calc(27.5rem+var(--n)*max(1.25rem,var(--pas)))]"
              style={{ "--n": columns.length, "--pas": vue.byDay ? "1rem" : "2.75rem" } as CSSProperties}
            >
              <caption className="sr-only">{vue.period}</caption>
              <thead>
                <tr className="border-b-2 border-[#eef4ea]">
                  <td className="sticky left-0 z-10 w-[6.75rem] bg-slate-deep align-bottom @3xl:w-[11.5rem]">
                    <div role="group" aria-label={t.rows} className="flex flex-col items-start pb-1">
                      {(
                        [
                          ["zone", t.zones],
                          ["package", t.packages],
                          ["gateway", t.gateways],
                        ] as const
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={mode === m}
                          onClick={() => {
                            setMode(m);
                            setChoix({ ligne: null, col: null });
                          }}
                          className="min-h-8 pr-3 text-left text-slate-deep-soft hover:text-white aria-pressed:font-semibold aria-pressed:text-white"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </td>
                  {parColonne.map((total, c) => (
                    <td key={c} className="h-36 px-[1.5px] align-bottom">
                      {total > 0 && (
                        <button
                          type="button"
                          aria-pressed={ligne === null && col === c}
                          aria-label={`${columns[c].name} : ${argent(total)}`}
                          title={`${columns[c].name} : ${argent(total)}`}
                          onClick={() => choisir(null, c)}
                          className="group @container flex h-36 w-full flex-col justify-end text-center"
                        >
                          <span className={`${ETROIT} hidden text-[clamp(11px,25cqi,15px)] font-medium leading-relaxed tabular-nums @min-[34px]:block`}>
                            {nombre(total)}
                          </span>
                          <span
                            className={`block w-full ${col === c ? "bg-brand" : "bg-[#eef4ea] group-hover:bg-white"}`}
                            style={{ height: Math.max(3, Math.round((total / maxColonne) * 104)) }}
                          />
                        </button>
                      )}
                    </td>
                  ))}
                  <td className="w-[4.75rem] @3xl:w-24" />
                  <td className="hidden w-40 @4xl:table-cell" />
                </tr>
                <tr className="text-[15px] text-slate-deep-soft">
                  <td className="sticky left-0 z-10 bg-slate-deep" />
                  {columns.map((c) => (
                    <th key={c.name} scope="col" className="px-px py-1.5 font-normal" title={c.name}>
                      <span className="@container block whitespace-nowrap">
                        {c.weekday && <span className="hidden @min-[46px]:inline">{c.weekday} </span>}
                        <span className="text-[13px] @min-[34px]:text-[15px]">{c.label}</span>
                      </span>
                    </th>
                  ))}
                  <th scope="col" className="py-1.5 text-right font-normal">{t.total}</th>
                  <th scope="col" className="hidden py-1.5 text-right font-normal @4xl:table-cell">{t.lastSale}</th>
                </tr>
              </thead>
              <tbody>
                {lignes.map((l) => (
                  <tr key={l.cle}>
                    <th scope="row" className="sticky left-0 z-10 bg-slate-deep p-0 text-left font-medium">
                      <button
                        type="button"
                        aria-pressed={ligne === l.cle && col === null}
                        title={l.nom}
                        onClick={() => choisir(l.cle, null)}
                        className={`${ETROIT} block min-h-9 w-full truncate pr-2 text-left text-[13px] hover:underline aria-pressed:text-brand @3xl:font-[family-name:var(--font-barlow)] @3xl:text-base`}
                      >
                        {l.nom}
                      </button>
                    </th>
                    {l.cases.map((p, c) => (
                      <td key={c} className="p-[1.5px]">
                        {p > 0 ? (
                          <button
                            type="button"
                            aria-pressed={ligne === l.cle && col === c}
                            aria-label={`${l.nom}, ${columns[c].name} : ${argent(p)}`}
                            title={`${l.nom}, ${columns[c].name} : ${argent(p)}`}
                            onClick={() => choisir(l.cle, c)}
                            style={teinte(p / maxCase)}
                            className={`${ETROIT} @container block h-[34px] w-full overflow-hidden hover:brightness-110 @3xl:h-12 ${dansChoix(l.cle, c) ? "ring-2 ring-inset ring-white" : ""}`}
                          >
                            <span className="hidden text-[clamp(11px,26cqi,17px)] font-semibold tabular-nums @min-[34px]:inline">
                              {nombre(p)}
                            </span>
                          </button>
                        ) : (
                          <span className={`block h-[34px] bg-[#183d25] @3xl:h-12 ${dansChoix(l.cle, c) ? "ring-2 ring-inset ring-white/60" : ""}`} />
                        )}
                      </td>
                    ))}
                    <td className={`${ETROIT} whitespace-nowrap pl-2 text-right text-[15px] font-semibold tabular-nums @3xl:text-[19px]`}>
                      {argent(l.total)}
                    </td>
                    <td className="hidden whitespace-nowrap pl-3 text-right text-[15px] text-[#d5e0d8] @4xl:table-cell">{l.derniere}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {mode === "zone" && vue.silent.length > 0 && (
          <ul role="list" className="mt-5 text-[#c3d2c8]">
            {vue.silent.map((z) => (
              <li key={z.id} className="flex min-h-8 items-center gap-4 py-0.5">
                <span className="max-w-[55%] shrink-0 truncate @3xl:w-[11.5rem]">{z.name}</span>
                <span aria-hidden="true" className="h-px flex-1 bg-[#3b5e47] @max-3xl:bg-transparent" />
                <span className={`${ETROIT} text-right text-[15px] @3xl:font-[family-name:var(--font-barlow)] @3xl:text-base`}>{z.note}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {sales.length > 0 && (
        <section className="flex flex-1 flex-wrap content-start gap-x-14 gap-y-7 bg-paper px-4 py-9 text-ink @3xl:px-8 @3xl:py-11">
          <div ref={bande} aria-live="polite" className="flex-[1_1_15rem] scroll-mb-6 scroll-mt-20">
            <h2 className={`${ETROIT} text-[28px] font-semibold leading-tight`}>
              {ligne !== null ? groupes.get(ligne)!.nom : col !== null ? tous : t.allSales}
            </h2>
            <p className="mt-1 text-ink-soft">{col !== null ? columns[col].name : vue.period}</p>
            <p className={`${ETROIT} mt-4 whitespace-nowrap text-[46px] font-semibold leading-none tabular-nums`}>{argent(revenu)}</p>
            <dl className="mt-5 max-w-72 tabular-nums">
              {[
                [t.sales.charAt(0).toUpperCase() + t.sales.slice(1), nombre(visibles.length)],
                [t.average, argent(visibles.length ? Math.round(revenu / visibles.length) : 0)],
                [t.net, argent(net)],
              ].map(([label, valeur]) => (
                <div key={label} className="flex justify-between gap-4 border-b border-line py-2">
                  <dt className="text-ink-soft">{label}</dt>
                  <dd className="whitespace-nowrap font-medium">{valeur}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 flex flex-col items-start">
              {choisi && (
                <button
                  type="button"
                  onClick={() => setChoix({ ligne: null, col: null })}
                  className="min-h-11 text-brand-deep underline underline-offset-4 hover:text-ink"
                >
                  {t.wholePeriod}
                </button>
              )}
              {visibles.length > 0 && (
                <button type="button" onClick={exporter} className="min-h-11 text-brand-deep underline underline-offset-4 hover:text-ink">
                  {t.exportCsv} ({compte(visibles.length)})
                </button>
              )}
            </div>
          </div>

          <div className="min-w-0 flex-[999_1_34rem]">
            {visibles.length === 0 ? (
              <p className="mt-1 text-ink-soft">{t.none}</p>
            ) : (
              <>
                {/* Sous 768 px : sept colonnes sépareraient le forfait de son prix. */}
                <ul role="list" className="@3xl:hidden">
                  {visibles.slice(0, limite).map((v) => (
                    <li key={v.id} className="border-b border-line py-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate font-semibold">{v.packageName}</span>
                        <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">{argent(v.priceCents)}</span>
                      </div>
                      <p className="mt-0.5 flex justify-between gap-3 text-[15px]">
                        <span className="min-w-0 truncate">{v.routerName ?? t.unknownZone}</span>
                        <span className="shrink-0 text-ink-soft">{v.when}</span>
                      </p>
                      <p className="mt-0.5 flex justify-between gap-3 text-[15px] text-ink-soft">
                        <span className="min-w-0 truncate tabular-nums">
                          {(v.customerName || v.customerEmail) && (
                            <span className="mr-3 font-medium text-ink">{v.customerName || v.customerEmail}</span>
                          )}
                          {v.phone}
                          {v.username !== v.phone && <span className="ml-3 font-medium text-ink">{v.username}</span>}
                        </span>
                        <span className="shrink-0">{v.gateway}</span>
                      </p>
                      {v.paymentReference && <p className="mt-0.5 truncate font-mono text-xs text-ink-soft">{v.paymentReference}</p>}
                    </li>
                  ))}
                </ul>

                <table className="hidden w-full text-left tabular-nums @3xl:table">
                  <thead>
                    <tr className="border-b border-line text-[15px] text-ink-soft">
                      {[t.when, t.zone, t.package, t.customer, t.code, t.gateway].map((h) => (
                        <th key={h} scope="col" className="pb-2 pr-4 font-normal">{h}</th>
                      ))}
                      <th scope="col" className="pb-2 text-right font-normal">{t.paid}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.slice(0, limite).map((v) => (
                      <tr key={v.id} className="border-b border-line text-[15px] hover:bg-clay">
                        <td className="whitespace-nowrap py-2 pr-4">{v.when}</td>
                        <td className="py-2 pr-4">{v.routerName ?? t.unknownZone}</td>
                        <td className="whitespace-nowrap py-2 pr-4">{v.packageName}</td>
                        <td className="whitespace-nowrap py-2 pr-4">
                          {v.customerName || v.customerEmail ? (
                            <>
                              <span className="block">{v.customerName || v.customerEmail}</span>
                              <span className="block text-xs text-ink-soft">{v.phone}</span>
                            </>
                          ) : (
                            v.phone
                          )}
                        </td>
                        <td className="py-2 pr-4 font-medium">{v.username === v.phone ? "—" : v.username}</td>
                        <td className="py-2 pr-4">
                          {v.gateway}
                          {v.paymentReference && (
                            <span title={v.paymentReference} className="block max-w-[9rem] truncate font-mono text-xs text-ink-soft">
                              {v.paymentReference}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-2 text-right font-semibold">{argent(v.priceCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {visibles.length > limite && (
                  <button
                    type="button"
                    onClick={() => setLimite(limite + PAR_PAGE)}
                    className="mt-3 min-h-11 text-brand-deep underline underline-offset-4 hover:text-ink"
                  >
                    {t.showMore}
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
