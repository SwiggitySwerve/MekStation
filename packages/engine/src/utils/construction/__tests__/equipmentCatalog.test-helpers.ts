import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** One official equipment catalog file, read from disk on every call. */
export const catalogOf = (file: string) =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/equipment/official', file),
      'utf8',
    ),
  ) as { items: Array<Record<string, unknown>> };

/** The one record with this id in that file; fails on none or on several. */
export const record = (file: string, id: string) => {
  const found = catalogOf(file).items.filter((item) => item.id === id);
  expect(found).toHaveLength(1);
  return found[0];
};

/** [field, Java value, Java source under megamek/common/]. */
export type CatalogValueRow = [string, number | string | boolean, string];

const valueAt = (item: Record<string, unknown>, field: string): unknown =>
  field
    .split('.')
    .reduce<unknown>(
      (value, key) => (value as Record<string, unknown> | undefined)?.[key],
      item,
    );

/** One test per row: the file's single record holds the Java value. */
export function itMatchesCatalogValues(
  cases: Record<string, Record<string, CatalogValueRow[]>>,
): void {
  for (const [file, items] of Object.entries(cases)) {
    const catalog = catalogOf(file);
    for (const [id, rows] of Object.entries(items)) {
      it.each(rows)(`${id}.%s is %p (%s)`, (field, value) => {
        const matches = catalog.items.filter((item) => item.id === id);
        expect(matches).toHaveLength(1);
        expect(valueAt(matches[0], field)).toBe(value);
      });
    }
  }
}
