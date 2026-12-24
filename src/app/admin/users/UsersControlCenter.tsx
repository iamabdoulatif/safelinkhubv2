"use client";

import Link from "next/link";
import { useCallback, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Download, Search, Wifi } from "lucide-react";
import UserDrawer from "./UserDrawer";
import type { QuotaRouter } from "./VpnQuotaForm";
import { roleLabel } from "@/lib/auth/roles";
import UsersDirectoryRow, { directoryColumns } from "./UsersDirectoryRow";
import { userDirectoryPage } from "./users-directory-page";
import TemporaryAccessPasses, {
  type Grant,
  type GrantRouter,
  type Organization,
} from "../remote-access/TemporaryAccessPasses";
import {
  buildUsersCsv,
  filterUsers,
  type UserControlFilter,
  type UserControlRow,
} from "./users-control-center";
import { OrganizationFocusPanel } from "./OrganizationFocusPanel";
import { UsersDirectoryIndex } from "./UsersDirectoryIndex";
import type { OrganizationFocus } from "./organization-focus";

const FILTERS: Array<{ value: UserControlFilter; label: string }> = [
  { value: "all", label: "Tous" },
  { value: "expiring", label: "Expire bientôt" },
  { value: "free", label: "VPN gratuit" },
  { value: "paid", label: "VPN payant" },
];
/* Un membre ne voit que sa propre organisation, dont l'accès VPN est commun :
   ces filtres n'y retiendraient que tout le monde ou personne. */
const NO_FILTERS: typeof FILTERS = [];

export default function UsersControlCenter({
  rows,
  superadmin,
  routersByOrg,
  temporaryAccess,
  organizationFocus,
}: {
  rows: UserControlRow[];
  superadmin: boolean;
  /* Routeurs par organisation : le tiroir doit pouvoir viser UNE zone. */
  routersByOrg: Record<string, QuotaRouter[]>;
  temporaryAccess: {
    organizations: Organization[];
    routers: GrantRouter[];
    grants: Grant[];
  } | null;
  organizationFocus: OrganizationFocus | null;
}) {
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [copyError, setCopyError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<UserControlFilter>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const now = useMemo(() => new Date(), []);
  const filteredRows = useMemo(
    () =>
      filterUsers(rows, query, activeFilter, now).filter(
        (row) => roleFilter === "all" || row.role === roleFilter,
      ),
    [activeFilter, now, query, rows, roleFilter],
  );
  const organizationCount = useMemo(() => new Set(rows.map((row) => row.orgId)).size, [rows]);
  const filterCounts = useMemo(
    () =>
      Object.fromEntries(
        (
          ["all", "admins", "superadmins", "free", "paid", "expiring"] as const
        ).map((value) => [
          value,
          filterUsers(rows, query, value, now).filter(
            (row) => roleFilter === "all" || row.role === roleFilter,
          ).length,
        ]),
      ) as Record<UserControlFilter, number>,
    [now, rows, query, roleFilter],
  );

  const roleOptions = useMemo(
    () =>
      [...new Set(rows.map((row) => row.role))].map((value) => ({
        value,
        label: roleLabel(value),
      })),
    [rows],
  );
  const pageKey = `${query}|${activeFilter}|${roleFilter}`;
  const [pageState, setPageState] = useState({ key: pageKey, page: 0 });
  const paged = userDirectoryPage(
    filteredRows,
    pageState.key === pageKey ? pageState.page : 0,
  );
  const listTop = useRef<HTMLElement>(null);
  function setPage(page: number) {
    setPageState({ key: pageKey, page });
    // Sans cela, « Suivant » laissait en bas de la page suivante.
    listTop.current?.scrollIntoView({ block: "start" });
  }

  function exportCsv() {
    const blob = new Blob([buildUsersCsv(filteredRows)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `safelinkhub-utilisateurs-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function copyEmail(row: UserControlRow) {
    try {
      await navigator.clipboard.writeText(row.email);
      setCopyError(null);
      setCopiedId(row.id);
      window.setTimeout(
        () => setCopiedId((current) => (current === row.id ? null : current)),
        1600,
      );
    } catch {
      setCopyError(
        "Copie impossible. Sélectionnez l’e-mail dans la fiche pour le copier manuellement.",
      );
    }
  }

  const closeDrawer = useCallback(() => setOpenRowId(null), []);

  const openRow = openRowId
    ? (rows.find((row) => row.id === openRowId) ?? null)
    : null;

  function resetFilters() {
    setQuery("");
    setActiveFilter("all");
    setRoleFilter("all");
  }

  const people = `${rows.length} personne${rows.length > 1 ? "s" : ""}`;

  return (
    /* Marge basse : la bulle d'assistance recouvrait la fin de page. */
    <div className="animate-fade-in-up min-w-0 pb-20">
      {organizationFocus && (
        <Link
          href="/admin/router?scope=clients"
          className="-ml-3 mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-ink-soft hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Parcs clients
        </Link>
      )}
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-ink [overflow-wrap:anywhere]">
            {organizationFocus ? `Utilisateurs de ${organizationFocus.name}` : "Utilisateurs"}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            {organizationFocus
              ? `${people} dans cette organisation`
              : superadmin
                ? `${people} dans ${organizationCount} organisation${organizationCount > 1 ? "s" : ""}`
                : `${people} dans votre équipe`}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href={superadmin ? "/admin/vpn-access" : "/admin/remote-access"} className="btn btn-md btn-outline">
            <Wifi aria-hidden="true" className="h-4 w-4" />
            Accès VPN
          </Link>
          <button type="button" onClick={exportCsv} disabled={!filteredRows.length} className="btn btn-md btn-outline">
            <Download aria-hidden="true" className="h-4 w-4" />
            Exporter
          </button>
        </div>
      </header>

      <div className="mt-6">
        <UsersDirectoryIndex
          query={query}
          activeFilter={activeFilter}
          resultCount={filteredRows.length}
          filterCounts={filterCounts}
          filters={superadmin ? FILTERS : NO_FILTERS}
          onQueryChange={setQuery}
          onFilterChange={setActiveFilter}
          onReset={resetFilters}
          roleFilter={roleFilter}
          roleOptions={roleOptions}
          onRoleChange={setRoleFilter}
        />
      </div>

      {filteredRows.length === 0 ? (
        <div className="mt-3 rounded-xl border border-line bg-paper px-6 py-14 text-center">
          <Search className="mx-auto h-8 w-8 text-ink-soft" aria-hidden="true" />
          <p className="mt-3 font-semibold text-ink">Aucun utilisateur trouvé</p>
          <button type="button" onClick={resetFilters} className="btn btn-md btn-outline mt-4">
            Effacer les filtres
          </button>
        </div>
      ) : (
        <>
          <section
            ref={listTop}
            className="mt-3 scroll-mt-20 overflow-hidden rounded-xl border border-line bg-paper"
            aria-label="Annuaire des utilisateurs"
          >
            <div aria-hidden="true" className="hidden border-b border-line text-[13px] text-ink-soft lg:flex">
              <div className={`grid min-w-0 flex-1 gap-x-4 py-2.5 pl-5 ${directoryColumns(superadmin)}`}>
                <span className="col-span-2">Personne</span>
                {superadmin && <span>Organisation</span>}
                <span>Rôle</span>
                {superadmin && <span>Accès VPN</span>}
              </div>
              <span className="w-[4.25rem]" />
            </div>
            <ul
              role="list"
              aria-label={
                organizationFocus
                  ? `Utilisateurs de ${organizationFocus.name} correspondant aux filtres actifs`
                  : "Utilisateurs correspondant aux filtres actifs"
              }
              className="divide-y divide-line-soft"
            >
              {paged.rows.map((row) => (
                <UsersDirectoryRow
                  key={row.id}
                  row={row}
                  superadmin={superadmin}
                  now={now}
                  onOpen={() => {
                    setCopyError(null);
                    setOpenRowId(row.id);
                  }}
                />
              ))}
            </ul>
          </section>
          {paged.pageCount > 1 && (
            <nav aria-label="Pagination des utilisateurs" className="mt-3 flex items-center justify-between gap-3">
              <p className="text-sm tabular-nums text-ink-soft">
                {paged.start}–{paged.end} sur {filteredRows.length}
              </p>
              <div className="flex gap-2">
                <button type="button" disabled={paged.page === 0} onClick={() => setPage(paged.page - 1)} className="btn btn-sm btn-outline">
                  <ChevronLeft aria-hidden="true" className="h-4 w-4" />
                  Précédent
                </button>
                <button type="button" disabled={paged.page === paged.pageCount - 1} onClick={() => setPage(paged.page + 1)} className="btn btn-sm btn-outline">
                  Suivant
                  <ChevronRight aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>
            </nav>
          )}
        </>
      )}

      {organizationFocus && <OrganizationFocusPanel focus={organizationFocus} />}

      {/* Un seul tiroir à la fois : c'est ce qui permet à la liste de rester
          une liste. */}
      {openRow && (
        <UserDrawer
          row={openRow}
          superadmin={superadmin}
          routers={routersByOrg[openRow.orgId] ?? []}
          organizationHref={superadmin && !organizationFocus ? `/admin/users?org=${openRow.orgId}` : null}
          copied={copiedId === openRow.id}
          copyError={copyError}
          onCopyEmail={() => copyEmail(openRow)}
          onClose={closeDrawer}
        />
      )}

      {superadmin && !organizationFocus && temporaryAccess && (
        <details className="group mt-8 overflow-hidden rounded-xl border border-line bg-paper">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-4 px-4 py-3 hover:bg-clay focus-visible:-outline-offset-2 md:px-5 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">Passes d’accès temporaire</span>
              <span className="block text-[13px] leading-5 text-ink-soft">Offrir un accès pour une promo, un parrainage ou une intervention</span>
            </span>
            <ChevronDown className="h-5 w-5 shrink-0 text-ink-soft transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="border-t border-line p-4 md:p-5">
            <TemporaryAccessPasses
              organizations={temporaryAccess.organizations}
              routers={temporaryAccess.routers}
              grants={temporaryAccess.grants}
            />
          </div>
        </details>
      )}
    </div>
  );
}
