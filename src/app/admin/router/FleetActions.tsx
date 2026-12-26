"use client";

import Link from "next/link";
import { ArrowRight, ChevronDown, Wrench } from "lucide-react";
import UnbindMacTicketsButton from "./UnbindMacTicketsButton";
import WanStealthFleetButton from "./WanStealthFleetButton";
import MikhmonLocalAccessFleetButton from "./MikhmonLocalAccessFleetButton";
import type { RouterDictionary } from "./router-row";

/**
 * Les outils du parc, DANS la page.
 *
 * Ils s'ouvraient dans un volet à droite : il voilait la liste, défilait, et il
 * fallait le fermer pour voir l'effet d'une action. Ils se déplient désormais
 * sous le titre ; on continue de lire et de chercher pendant qu'ils tournent.
 */
export const FLEET_TOOLS_ID = "outils-du-parc";

export function FleetToolsToggle({
  open,
  onToggle,
  label,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={FLEET_TOOLS_ID}
      className="btn btn-md btn-outline"
    >
      <Wrench aria-hidden="true" className="h-4 w-4 shrink-0" />
      {label}
      <ChevronDown
        aria-hidden="true"
        className={`h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
      />
    </button>
  );
}

/** Reste MONTÉ une fois replié : le compte rendu d'une action survit. */
export function FleetToolsPanel({
  open,
  t,
  actions,
  table,
}: {
  open: boolean;
  t: RouterDictionary["fleet"];
  actions: RouterDictionary["actions"];
  table: RouterDictionary["table"];
}) {
  return (
    <section
      id={FLEET_TOOLS_ID}
      aria-label={t.tools}
      inert={!open}
      className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out motion-reduce:transition-none ${
        open ? "grid-rows-[1fr] opacity-100" : "!mb-0 grid-rows-[0fr] opacity-0"
      }`}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="overflow-hidden rounded-xl border border-line bg-paper">
          <div className="flex flex-col gap-1 border-b border-line-soft bg-clay px-4 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5">
            <p className="text-[13px] leading-5 text-ink-soft">{t.toolsHint}</p>
            <Link
              href="/admin/router/backups"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-ink underline-offset-4 hover:underline sm:min-h-9"
            >
              {table.backups}
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
          <ul role="list" className="divide-y divide-line-soft lg:grid lg:grid-cols-3 lg:divide-x lg:divide-y-0">
            <UnbindMacTicketsButton t={actions} />
            <WanStealthFleetButton t={actions} />
            <MikhmonLocalAccessFleetButton />
          </ul>
        </div>
      </div>
    </section>
  );
}
