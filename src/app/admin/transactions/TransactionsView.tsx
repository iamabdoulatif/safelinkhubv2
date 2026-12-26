import Link from "next/link";
import FinanceGrid, { EmptyGrid } from "../_finance/FinanceGrid";
import FinanceHeader from "../_finance/FinanceHeader";
import { toParam } from "@/lib/dashboard/range";
import { LEDGER_CATEGORIES, type LedgerCategory, type LedgerEntry, type summarizeLedger } from "@/lib/finance/ledger";
import type { AdminDictionary } from "@/lib/i18n/admin";

export const LEDGER_PAGE_SIZE = 50;

/**
 * Rendu du journal, sans base ni session (page.tsx cherche les données) — ce
 * qui permet de le vérifier visuellement hors connexion.
 */
export default function TransactionsView({
  t,
  locale,
  entries,
  summary,
  picker,
  datePickerLabels,
  category: requestedCategory,
  salesOnly,
  group,
  grid,
  page,
  csvHref,
}: {
  t: AdminDictionary["finance"]["transactions"];
  locale: string;
  /** Toutes les entrées de la période (le filtre de catégorie est appliqué ici). */
  entries: LedgerEntry[];
  summary: ReturnType<typeof summarizeLedger>;
  picker: { from: string; to: string; activePreset: string | null };
  datePickerLabels: AdminDictionary["dashboard"]["datePicker"];
  category: LedgerCategory | null;
  salesOnly: boolean;
  group?: string;
  grid: AdminDictionary["finance"]["sales"]["grid"];
  page: number;
  csvHref: string;
}) {
  const category = salesOnly ? null : requestedCategory;
  const money = (n: number) => `${Math.abs(n).toLocaleString(locale)} XOF`;
  const signed = (n: number) => `${n < 0 ? "−" : "+"}${money(n)}`;
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const filtered = category ? entries.filter((e) => e.category === category) : entries;
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "long" });
  const base = `?from=${picker.from}&to=${picker.to}`;
  const mode = group === "day" || (group === "category" && !category && !salesOnly) ? group : "";
  const href = (c: LedgerCategory | null, grouping: string, p = 1) =>
    `${base}${c ? `&type=${c}` : ""}${grouping ? `&group=${grouping}` : ""}${p > 1 ? `&page=${p}` : ""}`;

  const filters = !salesOnly && (
    <nav aria-label={t.byCategory} className="grid grid-cols-2 gap-1 border-b border-line p-2 @2xl:grid-cols-5">
      {[null, ...LEDGER_CATEGORIES].map((c) => {
        const stat = c ? summary.byCategory[c] : null;
        return (
          <Link
            key={c ?? "all"}
            href={href(c, c && mode === "category" ? "" : mode)}
            scroll={false}
            aria-current={category === c ? "page" : undefined}
            className="min-w-0 rounded-xl first:col-span-2 first:flex first:flex-wrap first:items-center first:justify-between first:gap-x-2 @2xl:first:col-span-1 @2xl:first:block px-3 py-2 text-sm hover:bg-clay aria-[current=page]:bg-brand-deep aria-[current=page]:text-white motion-safe:transition-transform motion-safe:active:scale-[0.98]"
          >
            <span className="block font-semibold">{c ? t.categories[c] : t.all}</span>
            <span className={`text-xs tabular-nums [overflow-wrap:anywhere] ${category === c ? "text-brand" : "text-ink-soft"}`}>
              {stat ? (stat.count ? signed(stat.totalCents) : "0") : t.movements(entries.length)}
            </span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="space-y-5 text-ink">
      <FinanceHeader
        t={{
          title: t.title,
          description: salesOnly ? t.salesSource : t.description,
          exportCsv: t.exportCsv,
          exportScope: salesOnly ? t.salesExport : t.exportScope,
          loading: grid.loading,
        }}
        picker={picker}
        datePickerLabels={datePickerLabels}
        csvHref={entries.length > 0 ? csvHref : undefined}
        filename="transactions"
        primary={{
          label: category ? t.periodAll : t.periodNet,
          value: `${summary.netCents < 0 ? "−" : ""}${money(summary.netCents)}`,
          negative: summary.netCents < 0,
        }}
        metrics={[[t.totalIn, `+${money(summary.inCents)}`], [t.totalOut, `−${money(summary.outCents)}`]]}
      />

      {filtered.length === 0 ? (
        <section className="@container rounded-2xl border border-line bg-paper">
          {filters}
          <EmptyGrid
            title={category && entries.length > 0 ? t.emptyCategory : t.emptyPeriod}
            hint={category && entries.length > 0 ? t.emptyCategoryHint : salesOnly ? t.salesHint : t.emptyPeriodHint}
          />
        </section>
      ) : (
        <FinanceGrid
          title={t.journal}
          labels={grid}
          navigation={{ ...t, href: (grouping, p) => href(category, grouping, p) }}
          filters={filters}
          rows={filtered}
          count={t.movements}
          rowKey={(e) => `${e.category}-${e.id}`}
          page={page}
          pageSize={LEDGER_PAGE_SIZE}
          group={mode}
          groupings={[
            { id: "day", label: grid.day, key: (e) => toParam(e.date), name: (e) => category ? `${day.format(e.date)} · ${t.categories[category]}` : day.format(e.date) },
            ...(salesOnly || category ? [] : [{
              id: "category", label: t.category,
              key: (e: LedgerEntry) => e.category, name: (e: LedgerEntry) => t.categories[e.category],
            }]),
          ]}
          columns={[
            { label: t.detail, cell: (e) => e.label },
            { label: t.date, cell: (e) => <time dateTime={e.date.toISOString()}>{dateFmt.format(e.date)}</time> },
            { label: t.category, cell: (e) => (
              <span className="rounded-md border border-line bg-clay px-2 py-0.5 text-xs font-medium text-ink">{t.categories[e.category]}</span>
            ) },
            { label: t.note, cell: (e) => <span className="whitespace-pre-wrap">{e.note ?? "—"}</span> },
          ]}
          amount={(e) => e.amountCents}
          amountLabel={t.amount}
          format={signed}
          total={category ? summary.byCategory[category].totalCents : summary.netCents}
          totalLabel={category ? t.categoryTotal(t.categories[category]) : t.periodNet}
        />
      )}
      {!salesOnly && <p className="text-xs text-ink-soft">{t.salesSource}</p>}
    </div>
  );
}
