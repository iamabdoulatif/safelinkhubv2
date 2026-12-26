export type Grouping<T> = {
  id: string;
  label: string;
  key: (row: T) => string | null;
  name: (row: T) => string;
};

/** Entrée : sélection autorisée complète, en XOF entiers.
 * Agréger avant de paginer. L’ordre initial est conservé dans chaque groupe
 * et le tableau qui alimente le CSV reste intact. */
export function groupPage<T>(
  rows: readonly T[],
  page: number,
  size: number,
  amount: (row: T) => number,
  grouping?: Grouping<T>,
) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  const start = (current - 1) * size;
  const end = Math.min(start + size, rows.length);
  if (!grouping) {
    return {
      pages, current, start, end,
      groups: [{ key: null, name: "", total: 0, count: rows.length, offset: start, rows: rows.slice(start, end) }],
    };
  }

  const buckets = new Map<string | null, { rows: T[]; total: number }>();
  for (const row of rows) {
    const key = grouping.key(row);
    const bucket = buckets.get(key) ?? { rows: [], total: 0 };
    bucket.rows.push(row);
    bucket.total += amount(row);
    buckets.set(key, bucket);
  }

  let cursor = 0;
  const groups = [];
  for (const [key, bucket] of buckets) {
    if (cursor >= end) break;
    const count = bucket.rows.length;
    if (cursor + count > start) {
      const offset = Math.max(0, start - cursor);
      groups.push({
        key, name: grouping.name(bucket.rows[0]), total: bucket.total, count, offset,
        rows: bucket.rows.slice(offset, end - cursor),
      });
    }
    cursor += count;
  }
  return { pages, current, start, end, groups };
}
