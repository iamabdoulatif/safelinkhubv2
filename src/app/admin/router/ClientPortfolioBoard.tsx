"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Badge, { type BadgeTone } from "@/components/ui/Badge";
import { ArrowUpRight, ChevronDown, Users } from "lucide-react";
import {
  groupByColumn,
  PORTFOLIO_COLUMNS,
  portfolioInitials,
  type PortfolioColumn,
} from "./client-portfolio-browser";
import type { ClientPortfolio } from "./router-portfolio";
import type { RouterDictionary } from "./RoutersTable";

type T = RouterDictionary["clients"];

/* Le nombre porte la couleur d'état ; ce qui n'appelle rien reste neutre. */
const TONE: Record<PortfolioColumn, BadgeTone> = {
  offline: "err",
  partial: "warn",
  configuring: "neutral",
  online: "ok",
  empty: "neutral",
};

/**
 * Tableau « Parcs clients » : une colonne par état, la plus urgente à gauche.
 * Les cartes ne se déplacent pas à la main, un parc change de colonne quand
 * ses routeurs changent d'état. Sur téléphone, les colonnes s'empilent.
 */
export function ClientPortfolioBoard({ clients, t }: { clients: ClientPortfolio[]; t: T }) {
  const groups = useMemo(() => groupByColumn(clients), [clients]);
  const [closed, setClosed] = useState<PortfolioColumn[]>([]);

  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid gap-3 md:min-w-[74rem] md:grid-cols-5">
        {PORTFOLIO_COLUMNS.map((column) => {
          const cards = groups[column];
          const open = !closed.includes(column);
          const label = t.columns[column];
          return (
            <section key={column} className="flex min-w-0 flex-col rounded-2xl border border-line bg-clay" aria-label={label}>
              <h2>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setClosed((c) => (open ? [...c, column] : c.filter((k) => k !== column)))}
                  className="flex min-h-14 w-full items-center gap-2 rounded-2xl px-4 text-left text-sm font-semibold text-ink"
                >
                  <span className="truncate">{label}</span>
                  <Badge tone={cards.length > 0 ? TONE[column] : "neutral"} className="tabular-nums">
                    {cards.length}
                  </Badge>
                  <ChevronDown
                    aria-hidden="true"
                    className={`ml-auto h-4 w-4 shrink-0 text-ink-soft transition-transform ${open ? "" : "-rotate-90"}`}
                  />
                </button>
              </h2>
              {open &&
                (cards.length === 0 ? (
                  <p className="px-4 pb-5 text-sm text-ink-soft">{t.columnEmpty}</p>
                ) : (
                  <ul
                    // Défile au clavier aussi : la colonne peut dépasser l'écran.
                    tabIndex={0}
                    aria-label={label}
                    className="flex flex-col gap-2 rounded-b-2xl px-2 pb-2 md:max-h-[70vh] md:overflow-y-auto"
                  >
                    {cards.map((client) => (
                      <PortfolioCard key={client.id} client={client} t={t} />
                    ))}
                  </ul>
                ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function PortfolioCard({ client, t }: { client: ClientPortfolio; t: T }) {
  const { total, online, configuring, offline } = client.routerCounts;
  const organizationHref = `/admin/users?org=${client.id}`;
  const states = [
    { count: online, dot: "bg-ok", label: t.online },
    { count: configuring, dot: "bg-warn", label: t.configuring },
    { count: offline, dot: "bg-err", label: t.offline },
  ].filter((s) => s.count > 0);

  return (
    <li className="group relative rounded-xl border border-line bg-paper p-3 transition-colors hover:border-ink focus-within:border-ink">
      <p className="flex flex-wrap gap-1.5 text-xs font-medium tabular-nums text-ink-soft">
        <span className="rounded-md bg-clay px-1.5 py-0.5">
          {total} {total === 1 ? t.router : t.routerPlural}
        </span>
        <span className="rounded-md bg-clay px-1.5 py-0.5">
          {client.memberCount} {client.memberCount === 1 ? t.member : t.members}
        </span>
      </p>
      <h3 className="mt-2 break-words text-sm font-semibold leading-5 text-ink">
        {/* Toute la carte mène aux routeurs ; sans routeur, à l'organisation. */}
        <Link
          href={total > 0 ? `/admin/router?scope=clients&org=${client.id}` : organizationHref}
          title={(total > 0 ? t.viewRoutersFor : t.openOrganizationFor).replace("{name}", client.name)}
          className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ink"
        >
          {client.name}
        </Link>
      </h3>
      <div className="mt-2 flex min-h-8 items-center gap-3 text-xs">
        {states.map((s) => {
          const text = s.label.replace("{count}", String(s.count));
          return (
            <span key={s.dot} title={text} className="inline-flex items-center gap-1.5 font-semibold tabular-nums text-ink">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${s.dot}`} />
              <span aria-hidden="true">{s.count}</span>
              <span className="sr-only">{text}</span>
            </span>
          );
        })}
        <span className="ml-auto flex items-center gap-1.5">
          {total > 0 && (
            <Link
              href={organizationHref}
              title={t.openOrganizationFor.replace("{name}", client.name)}
              aria-label={t.openOrganizationFor.replace("{name}", client.name)}
              className="relative z-10 grid h-10 w-10 place-items-center rounded-full text-ink-soft hover:bg-clay hover:text-ink md:h-8 md:w-8"
            >
              <Users aria-hidden="true" className="h-4 w-4" />
            </Link>
          )}
          {total === 0 && <ArrowUpRight aria-hidden="true" className="h-4 w-4 text-ink-soft" />}
          <span
            aria-hidden="true"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-deep text-[11px] font-semibold text-white transition-colors group-hover:bg-brand group-hover:text-slate-deep"
          >
            {portfolioInitials(client.name)}
          </span>
        </span>
      </div>
    </li>
  );
}
