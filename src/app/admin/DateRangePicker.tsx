"use client";

import { useRouter, usePathname } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import type { AdminDictionary } from "@/lib/i18n/admin/fr";

function toParam(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

const PRESETS = [
  { key: "7d", label: "7 jours" },
  { key: "30d", label: "30 jours" },
  { key: "month", label: "Ce mois" },
] as const;

export default function DateRangePicker({
  from,
  to,
  activePreset,
  labels,
  periodTransition,
  loadingLabel,
}: {
  from: string;
  to: string;
  activePreset: string | null;
  labels: AdminDictionary["dashboard"]["datePicker"];
  /** Partagée avec les exports qui doivent attendre le résultat de la navigation. */
  periodTransition?: ReturnType<typeof useTransition>;
  loadingLabel?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const localTransition = useTransition();
  const [pending, startTransition] = periodTransition ?? localTransition;
  const [dates, setDates] = useOptimistic({ from, to });

  function apply(nextFrom: string, nextTo: string) {
    if (!nextFrom || !nextTo) return;
    startTransition(() => {
      // Deux champs modifiés rapidement doivent composer la dernière période demandée.
      if (periodTransition) setDates({ from: nextFrom, to: nextTo });
      router.replace(`${pathname}?from=${nextFrom}&to=${nextTo}`, { scroll: false });
    });
  }

  function applyPreset(key: (typeof PRESETS)[number]["key"]) {
    const now = new Date();
    const end = toParam(now);
    if (key === "month") {
      apply(toParam(new Date(now.getFullYear(), now.getMonth(), 1)), end);
    } else {
      const days = key === "7d" ? 6 : 29;
      const start = new Date(now);
      start.setDate(start.getDate() - days);
      apply(toParam(start), end);
    }
  }

  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 transition-opacity ${pending ? "opacity-60" : ""}`}
      role="group"
      aria-label={labels.group}
    >
      {/* Même contrôle segmenté que les filtres du parc de routeurs. */}
      <div className="inline-flex gap-1 rounded-full bg-clay p-1">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={activePreset === p.key}
            onClick={() => applyPreset(p.key)}
            className={`flex h-9 items-center whitespace-nowrap rounded-full border px-3 text-[13px] transition-colors duration-150 ${
              activePreset === p.key
                ? "border-line bg-paper font-semibold text-ink"
                : "border-transparent font-medium text-ink-soft hover:text-ink"
            }`}
          >
            {labels[p.key]}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-[13px] font-medium text-ink-soft">
        {labels.from}
        <input
          type="date"
          name="from"
          value={dates.from}
          max={dates.to}
          onChange={(e) => apply(e.target.value, dates.to)}
          className="field h-9 w-auto px-2.5 text-[13px] tabular-nums sm:h-9"
        />
      </label>
      <label className="flex items-center gap-2 text-[13px] font-medium text-ink-soft">
        {labels.to}
        <input
          type="date"
          name="to"
          value={dates.to}
          min={dates.from}
          onChange={(e) => apply(dates.from, e.target.value)}
          className="field h-9 w-auto px-2.5 text-[13px] tabular-nums sm:h-9"
        />
      </label>
      {pending && loadingLabel && <span role="status" className="text-sm font-medium">{loadingLabel}</span>}
    </div>
  );
}
