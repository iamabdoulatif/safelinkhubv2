"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ouvrirNoura } from "@/components/support/noura-ecran";
import { MODULES, moduleState, type ModuleKey, type ModuleState } from "@/lib/atelier/modules";
import type { atelierFr } from "@/lib/i18n/admin/atelier";
import ModuleIcon from "./ModuleIcon";

/** Ce que l'écran client reçoit : des chaînes seulement (pas de fonctions). */
export type AtelierText = Pick<
  typeof atelierFr,
  "search" | "searchPlaceholder" | "filter" | "all" | "available" | "planned" | "noResult" | "clear" | "state" | "open" | "plannedAction" | "categories" | "modules"
>;

const DOT: Record<ModuleState, string> = { ready: "bg-ok", router: "bg-warn", role: "bg-line-strong", planned: "border border-line-strong" };

/** Une fiche d'outil : toute la surface s'ouvre. Rien à cliquer si rien n'existe. */
function ModuleCard({ id, state, t }: { id: ModuleKey; state: ModuleState; t: AtelierText }) {
  const { href } = MODULES.find((m) => m.key === id)!;
  const { title, text } = t.modules[id];
  const usable = state === "ready";
  const body = (
    <>
      <ModuleIcon module={id} planned={!usable} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold text-ink">{title}</span>
        <span className="mt-0.5 text-sm text-ink-soft">{text}</span>
        <span className="mt-2.5 flex items-center gap-1.5 text-xs text-ink-soft">
          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${DOT[state]}`} />
          {t.state[state]}
          {state === "planned" && `, ${t.plannedAction.toLowerCase()}`}
        </span>
      </span>
      {usable && (
        <ArrowRight aria-hidden="true" className="mt-3 h-4 w-4 shrink-0 text-ink-soft transition-transform group-hover:translate-x-1 group-hover:text-brand-deep" />
      )}
    </>
  );
  const box = "flex w-full items-start gap-3.5 rounded-xl p-4 text-left";
  if (!usable) return <div className={`${box} border border-dashed border-line`}>{body}</div>;
  const live = `${box} group border border-line bg-paper transition-colors hover:border-ink focus-visible:border-ink`;
  return href === "noura" ? (
    <button type="button" onClick={ouvrirNoura} className={live}>{body}</button>
  ) : (
    <Link href={href!} className={live}>{body}</Link>
  );
}

export default function ModuleGrid({ keys, role, routerCount, t }: { keys: ModuleKey[]; role: string; routerCount: number; t: AtelierText }) {
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {keys.map((key) => (
        <li key={key} className="flex">
          <ModuleCard id={key} state={moduleState(MODULES.find((m) => m.key === key)!, role, routerCount)} t={t} />
        </li>
      ))}
    </ul>
  );
}
