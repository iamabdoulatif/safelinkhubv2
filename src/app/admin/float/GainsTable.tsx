import { Table, Td, Th, Tr } from "@/components/ui/Table";
import type { Gain } from "@/lib/admin/platform-gains";

export const xof = (n: number) => `${new Intl.NumberFormat("fr-FR").format(n)}\u00a0XOF`;

/** Encaissé ce mois et depuis le début, par source, avec le total en tête. */
export default function GainsTable({ caption, unit, rows }: { caption: string; unit: string; rows: Gain[] }) {
  const sum = (k: "month" | "total") => rows.reduce((n, r) => n + r[k], 0);
  return (
    <>
      <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
        <div>
          <dt className="text-sm text-ink-soft">Ce mois-ci</dt>
          <dd className="text-3xl font-semibold tracking-tight tabular-nums text-ink">{xof(sum("month"))}</dd>
        </div>
        <div>
          <dt className="text-sm text-ink-soft">Depuis le début</dt>
          <dd className="text-3xl font-semibold tracking-tight tabular-nums text-ink">{xof(sum("total"))}</dd>
        </div>
      </dl>
      {rows.length > 0 && (
        <Table className="mt-4" caption={caption} scrollLabel={caption}>
          <thead>
            <tr>
              <Th>Source</Th>
              <Th numeric>Ce mois-ci</Th>
              <Th numeric>Depuis le début</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Tr key={r.label}>
                <Td>
                  <span className="font-medium text-ink">{r.label}</span>
                  <span className="block text-xs text-ink-soft">{r.count} {unit}{r.count > 1 ? "s" : ""}</span>
                </Td>
                <Td numeric className="whitespace-nowrap">{xof(r.month)}</Td>
                <Td numeric className="whitespace-nowrap">{xof(r.total)}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
