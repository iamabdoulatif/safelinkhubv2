import { getAdminDict } from "@/lib/i18n/admin";

export default async function FinanceLoading() {
  const { finance } = await getAdminDict();
  return (
    <div role="status" className="rounded-2xl border border-line bg-paper p-5">
      <p className="flex items-center gap-2 text-sm font-medium">
        <span aria-hidden="true" className="size-2 rounded-sm bg-brand" />{finance.sales.grid.loading}
      </p>
      <div aria-hidden="true" className="mt-4 space-y-3 motion-safe:animate-pulse">
        <div className="h-20 rounded-xl bg-clay" />
        <div className="h-9 rounded-lg bg-line" />
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className="flex justify-between border-b border-line-soft py-2">
            <span className="h-4 w-2/5 rounded bg-clay" /><span className="h-4 w-1/5 rounded bg-clay" />
          </div>
        ))}
      </div>
    </div>
  );
}
