/** The MegaMek BV cache that `validate:bv` compares against matches the BattleMech catalog. */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '../..');

function readJson(relative: string): unknown {
  return JSON.parse(readFileSync(path.join(ROOT, relative), 'utf8'));
}

const { entries } = readJson(
  'scripts/data-migration/megamek-bv-cache.json',
) as {
  readonly entries: Readonly<Record<string, number>>;
};
const { units } = readJson('public/data/units/battlemechs/index.json') as {
  readonly units: ReadonlyArray<{ readonly id: string }>;
};
const catalogIds = new Set(units.map(({ id }) => id));

it('holds a finite positive Battle Value for every catalog BattleMech', () => {
  expect(catalogIds.size).toBeGreaterThan(0);
  expect(
    Array.from(catalogIds).filter(
      (id) => !(Number.isFinite(entries[id]) && entries[id] > 0),
    ),
  ).toStrictEqual([]);
});

it('holds no id that the catalog does not have', () => {
  expect(
    Object.keys(entries).filter((id) => !catalogIds.has(id)),
  ).toStrictEqual([]);
});
