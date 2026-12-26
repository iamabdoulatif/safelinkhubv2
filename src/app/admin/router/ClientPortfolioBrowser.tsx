"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { WifiOff, X } from "lucide-react";
import { SearchField, Segments } from "@/components/ui/Filters";
import { ClientPortfolioBoard } from "./ClientPortfolioBoard";
import { ClientPortfolioList } from "./ClientPortfolioList";
import {
  filterAndSortClients,
  summarizePortfolios,
  type PortfolioSort,
} from "./client-portfolio-browser";
import type { ClientPortfolio } from "./router-portfolio";
import type { RouterDictionary } from "./RoutersTable";

/**
 * Enveloppe interactive de « Parcs clients » : recherche par nom (insensible
 * aux accents), tri, état du parc global, vue tableau ou liste. La logique de filtre/tri est pure (client-portfolio-browser.ts,
 * testée) ; ce composant ne fait que l'état + le rendu.
 */
export function ClientPortfolioBrowser({
  clients,
  t,
}: {
  clients: ClientPortfolio[];
  t: RouterDictionary["clients"];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialSort = ((): PortfolioSort => {
    const s = searchParams.get("sort");
    return s === "routers" || s === "offline" ? s : "name";
  })();

  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [sort, setSort] = useState<PortfolioSort>(initialSort);
  const [onlyOffline, setOnlyOffline] = useState(searchParams.get("offline") === "1");
  const [view, setView] = useState<"board" | "list">(searchParams.get("view") === "list" ? "list" : "board");

  // Persiste l'état dans l'URL : un lien partagé, un rafraîchissement ou un
  // retour arrière retrouvent la même recherche / vue / filtre. On PART des
  // params courants (on garde scope, org…) et on ne touche qu'aux nôtres.
  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    const setOrDelete = (key: string, value: string | null) => {
      if (value) params.set(key, value);
      else params.delete(key);
    };
    setOrDelete("q", query.trim() || null);
    setOrDelete("sort", sort === "name" ? null : sort);
    setOrDelete("offline", onlyOffline ? "1" : null);
    setOrDelete("view", view === "list" ? "list" : null);
    const next = params.toString();
    const current = searchParams.toString();
    if (next !== current) {
      router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
    }
  }, [query, sort, onlyOffline, view, pathname, router, searchParams]);

  const summary = useMemo(() => summarizePortfolios(clients), [clients]);
  const visible = useMemo(
    () => filterAndSortClients(clients, query, sort, { onlyOffline }),
    [clients, query, sort, onlyOffline],
  );

  if (clients.length === 0) {
    return (
      <section className="rounded-xl border border-line bg-paper p-6">
        <h2 className="text-lg font-semibold text-ink">{t.emptyTitle}</h2>
        <p className="mt-2 max-w-prose text-sm text-ink-soft">{t.emptyText}</p>
      </section>
    );
  }

  const count = visible.length;
  const countLabel = (count === 1 ? t.resultsCount : t.resultsCountPlural).replace("{count}", String(count));
  const configuring = summary.routers - summary.online - summary.offline;

  return (
    <div>
      {/* ── État du parc entier, sans être touché par la recherche ── */}
      <ul className="flex flex-wrap gap-2 text-sm font-semibold tabular-nums">
        <li className="rounded-full bg-clay px-3 py-1.5 text-ink">
          {summary.routers} {summary.routers === 1 ? t.router : t.routerPlural}
        </li>
        <li className="rounded-full bg-ok-soft px-3 py-1.5 text-ok">
          {summary.online} {t.legendOnline}
        </li>
        {configuring > 0 && (
          <li className="rounded-full bg-warn-soft px-3 py-1.5 text-warn">
            {configuring} {t.legendConfiguring}
          </li>
        )}
        <li className={`rounded-full px-3 py-1.5 ${summary.offline > 0 ? "bg-err-soft text-err" : "bg-clay text-ink"}`}>
          {summary.offline} {t.legendOffline}
        </li>
      </ul>

      {/* ── Recherche, tri, vue ── */}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <SearchField
          label={t.searchLabel}
          value={query}
          onChange={setQuery}
          placeholder={t.searchPlaceholder}
          className="w-full sm:w-auto sm:min-w-64 sm:flex-1"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as PortfolioSort)}
          aria-label={t.sortLabel}
          className="field h-11 w-auto font-semibold"
        >
          <option value="name">{t.sortName}</option>
          <option value="routers">{t.sortRouters}</option>
          <option value="offline">{t.sortOffline}</option>
        </select>
        <button
          type="button"
          aria-pressed={onlyOffline}
          onClick={() => setOnlyOffline((v) => !v)}
          className={`btn btn-md ${onlyOffline ? "btn-primary" : "btn-outline"}`}
        >
          <WifiOff aria-hidden="true" className="h-4 w-4" />
          {t.filterOffline}
        </button>
        <Segments
          label={t.viewLabel}
          value={view}
          onChange={setView}
          options={[
            { value: "board", label: t.viewBoard },
            { value: "list", label: t.viewList },
          ]}
        />
      </div>

      <p className="mt-3 text-sm text-ink-soft" aria-live="polite">
        {countLabel}
      </p>

      <div className="mt-3">
        {count === 0 ? (
          <section className="rounded-xl bg-clay p-6 text-center">
            <h2 className="text-base font-semibold text-ink">{t.noMatchTitle}</h2>
            {query.trim() && <p className="mt-1 text-sm text-ink-soft">{t.noMatchText.replace("{query}", query)}</p>}
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setOnlyOffline(false);
              }}
              className="btn btn-md btn-outline mt-4"
            >
              <X aria-hidden="true" className="h-4 w-4" />
              {t.clearSearch}
            </button>
          </section>
        ) : view === "list" ? (
          <ClientPortfolioList clients={visible} t={t} />
        ) : (
          <ClientPortfolioBoard clients={visible} t={t} />
        )}
      </div>
    </div>
  );
}
