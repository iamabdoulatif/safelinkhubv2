"use client";

import { Search, X } from "lucide-react";
import type { UserControlFilter } from "./users-control-center";

type UsersDirectoryIndexProps = {
  query: string;
  activeFilter: UserControlFilter;
  resultCount: number;
  filterCounts: Record<UserControlFilter, number>;
  /** Vide : la rangée de filtres d'accès n'est pas affichée. */
  filters: Array<{ value: UserControlFilter; label: string }>;
  onQueryChange: (query: string) => void;
  onFilterChange: (filter: UserControlFilter) => void;
  onReset: () => void;
  roleFilter: string;
  roleOptions: Array<{ value: string; label: string }>;
  onRoleChange: (role: string) => void;
};

/**
 * Recherche et filtres de l'annuaire.
 *
 * Les quatre grands chiffres du haut de page répétaient ces filtres, au même
 * nombre près : le premier nom n'arrivait qu'au deuxième écran d'un téléphone.
 * Les filtres portent désormais seuls ces nombres, et on peut les toucher.
 */
export function UsersDirectoryIndex({
  query,
  activeFilter,
  resultCount,
  filterCounts,
  filters,
  onQueryChange,
  onFilterChange,
  onReset,
  roleFilter,
  roleOptions,
  onRoleChange,
}: UsersDirectoryIndexProps) {
  const filtered = Boolean(query) || activeFilter !== "all" || roleFilter !== "all";

  return (
    <section aria-label="Recherche et filtres" className="space-y-3">
      <div className="flex gap-2 sm:gap-3">
        <label className="relative block min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Nom, e-mail…"
            className="field h-11 pl-10"
            aria-label="Rechercher un utilisateur"
          />
        </label>
        {roleOptions.length > 1 && (
          <select
            aria-label="Filtrer par rôle"
            value={roleFilter}
            onChange={(event) => onRoleChange(event.target.value)}
            className="field h-11 w-32 shrink-0 sm:w-48"
          >
            <option value="all">Rôle : tous</option>
            {roleOptions.map((role) => (
              <option key={role.value} value={role.value}>{role.label}</option>
            ))}
          </select>
        )}
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        {filters.length > 0 && (
          <div role="group" aria-label="Filtres utilisateurs" className="seg self-start">
            {filters.map((filter) => (
              <button
                key={filter.value}
                type="button"
                onClick={() => onFilterChange(filter.value)}
                aria-pressed={activeFilter === filter.value}
                className="seg-item"
              >
                {filter.value === "expiring" && filterCounts.expiring > 0 && (
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warn" />
                )}
                {filter.label}
                <span className="seg-count">{filterCounts[filter.value]}</span>
              </button>
            ))}
          </div>
        )}
        <div aria-live="polite" className="flex items-center gap-2 text-sm text-ink-soft">
          {filtered && (
            <>
              <span>{resultCount} résultat{resultCount > 1 ? "s" : ""}</span>
              <button type="button" onClick={onReset} className="btn btn-sm btn-ghost">
                <X className="h-4 w-4" aria-hidden="true" /> Effacer les filtres
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
