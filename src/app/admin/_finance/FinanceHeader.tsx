"use client";

import { useTransition } from "react";
import { Download } from "lucide-react";
import type { AdminDictionary } from "@/lib/i18n/admin";
import DateRangePicker from "../DateRangePicker";

export default function FinanceHeader({
  t, picker, datePickerLabels, csvHref, filename, primary, metrics,
}: {
  t: { title: string; description: string; exportCsv: string; exportScope: string; loading: string };
  picker: { from: string; to: string; activePreset: string | null };
  datePickerLabels: AdminDictionary["dashboard"]["datePicker"];
  csvHref?: string;
  filename: string;
  primary: { label: string; value: string; negative?: boolean };
  metrics: [string, string][];
}) {
  const periodTransition = useTransition();
  const [pending] = periodTransition;
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-soft">{t.description}</p>
        </div>
        {csvHref && (
          <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
            <a href={pending ? undefined : csvHref} aria-disabled={pending || undefined}
              download={`${filename}-${picker.from}_${picker.to}.csv`}
              aria-describedby="csv-scope" className="btn btn-md btn-primary group gap-2 aria-disabled:opacity-50 aria-disabled:cursor-wait">
              <Download aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-y-0.5" />
              {t.exportCsv}
            </a>
            <span id="csv-scope" className="text-xs text-ink-soft">{t.exportScope}</span>
          </div>
        )}
      </header>
      <DateRangePicker {...picker} labels={datePickerLabels} periodTransition={periodTransition} loadingLabel={t.loading} />
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line md:flex">
        <div className="col-span-2 flex min-w-0 flex-col justify-center bg-brand-deep px-5 py-4 text-white md:flex-[1.6]">
          <dt className="flex items-center gap-2 text-sm">
            <span aria-hidden="true" className="size-2 rounded-sm bg-brand" />{primary.label}
          </dt>
          <dd className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-3xl md:text-2xl xl:text-3xl ${primary.negative ? "console-nuit text-err" : ""}`}>
            {primary.value}
          </dd>
        </div>
        {metrics.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-1 flex-col justify-center bg-paper px-4 py-4">
            <dt className="text-xs text-ink-soft">{label}</dt>
            <dd className="mt-1 font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-lg">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
