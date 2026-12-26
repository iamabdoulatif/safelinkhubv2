import Link from "next/link";
import { ChevronLeft, ChevronRight, Layers, List, SearchX } from "lucide-react";
import type { ReactNode } from "react";
import type { AdminDictionary } from "@/lib/i18n/admin";
import GridGroup, { GridViewport } from "./GridGroup";
import { groupPage, type Grouping } from "./groupPage";

type GridLabels = Pick<AdminDictionary["finance"]["sales"]["grid"], "groupBy" | "list" | "partial" | "of">;
type Navigation =
  | (Pick<AdminDictionary["finance"]["transactions"], "pageInfo" | "previous" | "next"> & {
      href: (group: string, page: number) => string;
    })
  | {
      view: string;
      onGroup: (group: string) => void;
      onMore: () => void;
      moreLabel: string;
    };

const tabStyle = "inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 @sm:px-3 font-medium motion-safe:transition-[color,background-color,transform,scale] motion-safe:duration-200 motion-safe:active:scale-95 motion-reduce:transition-none";

export function EmptyGrid({ title, hint }: { title: string; hint: string }) {
  return (
    <div role="status" className="rounded-2xl bg-paper px-5 py-12 text-center">
      <SearchX aria-hidden="true" className="mx-auto mb-3 size-6 text-ink-soft" />
      <p className="font-semibold">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">{hint}</p>
    </div>
  );
}

export default function FinanceGrid<T>({
  title, count, labels, navigation, rows, rowKey, page, pageSize, group, groupings,
  columns, amount, format, amountLabel, total, totalLabel, filters,
}: {
  title: string;
  count: (n: number) => string;
  labels: GridLabels;
  navigation: Navigation;
  rows: T[];
  rowKey: (row: T) => string;
  page: number;
  pageSize: number;
  group?: string;
  groupings: Grouping<T>[];
  columns: { label: string; cell: (row: T) => ReactNode }[];
  amount: (row: T) => number;
  format: (value: number) => string;
  amountLabel: string;
  total: number;
  totalLabel: string;
  filters?: ReactNode;
}) {
  const active = groupings.find((option) => option.id === group);
  const { groups, start, end, current, pages } = groupPage(rows, page, pageSize, amount, active);
  const mode = active?.id ?? "";
  const pageInfo = "pageInfo" in navigation
    ? navigation.pageInfo
    : (a: number, b: number, n: number) => `${a}–${b} ${labels.of} ${n}`;
  const range = pageInfo(start + 1, end, rows.length);
  const view = "href" in navigation ? navigation.href(mode, current) : JSON.stringify([navigation.view, mode]);

  return (
    <section id="finance-grid" aria-label={title} className="@container text-ink scroll-mt-20 lg:scroll-mt-4 rounded-2xl border border-line bg-paper">
      {filters}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold tracking-tight">{title}</h2>
          <span className="rounded-md bg-clay px-2 py-1 text-xs font-medium tabular-nums">{count(rows.length)}</span>
        </div>
        <nav aria-label={labels.groupBy} className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="flex items-center gap-1.5 text-ink-soft"><Layers aria-hidden="true" className="size-4" />{labels.groupBy}</span>
          <div className="flex flex-wrap gap-1 rounded-xl bg-clay p-1">
            {[{ id: "", label: labels.list }, ...groupings].map(({ id, label }) => {
              const selected = mode === id;
              const style = `${tabStyle} ${selected ? "bg-brand font-semibold text-ink" : "text-ink-soft hover:bg-paper"}`;
              const content = <>{!id && <List className="size-4" aria-hidden="true" />}{label}</>;
              return "href" in navigation ? (
                <Link key={id} href={navigation.href(id, 1)} scroll={false} aria-current={selected ? "page" : undefined} className={style}>
                  {content}
                </Link>
              ) : (
                <button key={id} type="button" onClick={() => navigation.onGroup(id)} aria-pressed={selected} className={style}>
                  {content}
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      <GridViewport view={view} shown={end - start} label={count(rows.length)}>
        <table role="table" aria-label={title} className="block w-full text-left text-[13px] @2xl:table">
          <thead role="rowgroup" className="sr-only bg-brand-deep text-xs text-white @2xl:not-sr-only @2xl:sticky @2xl:top-0 @2xl:z-10">
            <tr role="row">
              {columns.map(({ label }) => <th key={label} scope="col" className="px-3 py-3 font-medium @4xl:px-4">{label}</th>)}
              <th scope="col" className="px-4 py-3 text-right font-medium">{amountLabel}</th>
            </tr>
          </thead>
          {groups.map((bucket) => {
            const body = bucket.rows.map((row) => {
              const key = rowKey(row);
              const value = amount(row);
              return (
                <tr role="row" key={key} data-grid-row={key}
                  className="grid grid-cols-[1fr_auto] items-baseline gap-x-2 gap-y-1 border-b border-line-soft px-4 py-3 bg-paper hover:bg-clay motion-safe:transition-colors @2xl:table-row">
                  {columns.map(({ label, cell }, i) => (
                    <td role="cell" key={label}
                      className={`min-w-0 [overflow-wrap:anywhere] @2xl:max-w-56 @2xl:px-3 @4xl:px-4 @2xl:py-2.5 ${i === 0 ? "font-medium" : "col-span-2 text-xs text-ink-soft @2xl:text-[13px]"}`}>
                      {i !== 0 && <span aria-hidden="true" className="mr-2 font-medium @2xl:hidden">{label}</span>}
                      {cell(row)}
                    </td>
                  ))}
                  <td role="cell" className={`col-start-2 row-start-1 text-right text-sm font-semibold whitespace-nowrap tabular-nums @2xl:px-4 @2xl:py-2.5 ${value < 0 ? "text-err" : ""}`}>
                    {format(value)}
                  </td>
                </tr>
              );
            });
            if (!active) return <tbody key="list" role="rowgroup" className="block @2xl:table-row-group">{body}</tbody>;
            return (
              <GridGroup key={JSON.stringify(bucket.key)} columns={columns.length + 1} name={bucket.name}
                count={bucket.count === bucket.rows.length ? count(bucket.count) :
                  `${pageInfo(bucket.offset + 1, bucket.offset + bucket.rows.length, bucket.count)} · ${labels.partial}`}
                total={format(bucket.total)}>
                {body}
              </GridGroup>
            );
          })}
        </table>
      </GridViewport>
      <div className="flex flex-wrap items-center justify-between gap-2 bg-clay/60 px-4 py-3 text-sm font-semibold">
        <span>{totalLabel}</span><span className="ml-auto tabular-nums">{format(total)}</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs text-ink-soft">
        <span role="status" className="tabular-nums">{active ? active.label : labels.list} · {range}</span>
        {"onMore" in navigation ? (
          end < rows.length && (
            <button type="button" onClick={navigation.onMore} className="btn btn-md btn-outline min-h-11 whitespace-normal">
              {navigation.moreLabel}
            </button>
          )
        ) : pages > 1 && (
          <nav aria-label="Pagination" className="flex flex-wrap items-center gap-2">
            {current > 1 && (
              <Link href={navigation.href(mode, current - 1) + "#finance-grid"} className="btn btn-sm btn-outline h-10 gap-1 @2xl:h-9">
                <ChevronLeft aria-hidden="true" className="size-4" />{navigation.previous}
              </Link>
            )}
            <span className="tabular-nums">{current} / {pages}</span>
            {current < pages && (
              <Link href={navigation.href(mode, current + 1) + "#finance-grid"} className="btn btn-sm btn-outline h-10 gap-1 @2xl:h-9">
                {navigation.next}<ChevronRight aria-hidden="true" className="size-4" />
              </Link>
            )}
          </nav>
        )}
      </div>
    </section>
  );
}
