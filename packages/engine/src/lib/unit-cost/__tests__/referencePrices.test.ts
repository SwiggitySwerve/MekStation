/**
 * Prices of real units and catalog items against MegaMek's own.
 *
 * Every number in referencePrices.tsv was produced by MegaMek itself, never by
 * our calculator: release v0.51.01.1 was run with
 * scripts/unit-cost/PriceReference.java, and the rules match MegaMek commit
 * 48fcb2f64. A unit line is the file under public/data/units, a tab and the
 * `cost` of that unit in units.jsonl. An item line is the catalog id,
 * `equipment` or `ammunition`, MegaMek's `internalName` and its `cost` in
 * equipment.jsonl.
 *
 * To add a line, make both files as scripts/unit-cost/README.md says and copy
 * the price from them. No published unit here is an airship.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { EquipmentPriceKind } from '../priceLookup';

import { catalogPrice } from '../catalogPrice';
import { calculateUnitCost } from '../unitCost';

/** The tab-separated lines of the table, without comments and blank lines. */
const lines = fs
  .readFileSync(path.join(__dirname, 'referencePrices.tsv'), 'utf8')
  .split('\n')
  .filter((line) => line && !line.startsWith('#'))
  .map((line) => line.split('\t'));

const units = lines.filter((fields) => fields.length === 2);
const items = lines.filter((fields) => fields.length === 4);

it.each(units)('prices %s as MegaMek does', (file, cost) => {
  const design: unknown = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units', file),
      'utf8',
    ),
  );
  expect(calculateUnitCost(design, catalogPrice)).toEqual({
    total: Number(cost),
    unpriced: [],
  });
});

it.each(items)('has the MegaMek price of %s', (id, kind, _name, cost) => {
  expect(catalogPrice(id, kind as EquipmentPriceKind)).toBe(Number(cost));
});
