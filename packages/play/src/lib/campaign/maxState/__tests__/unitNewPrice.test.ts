/**
 * The bundled price list gives each unit market design the price the market
 * writes down for it, so compensation and purchase agree.
 */
import fs from 'node:fs';
import path from 'node:path';

import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
import { parseUnitReference } from '@/types/unit/UnitIndex';

import { unitNewPrice } from '../unitNewPrice';

const UNITS = path.join(process.cwd(), 'public/data/units');
const read = (file: string): unknown =>
  JSON.parse(fs.readFileSync(path.join(UNITS, file), 'utf8'));
const index = (family: string) =>
  (read(`${family}/index.json`) as { units: { id: string; path: string }[] })
    .units;
const units = {
  battlemechs: index('battlemechs'),
  vehicles: index('vehicles'),
  aerospace: index('aerospace'),
  infantry: index('infantry'),
  battlearmor: index('battlearmor'),
};

it.each(UNIT_MARKET_DESIGNS)('prices $name', ({ id, baseCost }) => {
  const reference = parseUnitReference(id);
  const family = (reference.family ?? 'battlemechs') as keyof typeof units;
  const file = units[family].find((unit) => unit.id === reference.id)!.path;
  expect(unitNewPrice(read(`${family}/${file}`))?.cBills).toBe(baseCost);
});

it('has no price for a support vehicle or for no design', () => {
  expect(
    unitNewPrice({ tonnage: 60, unitType: 'Support Vehicle' }),
  ).toBeUndefined();
  expect(unitNewPrice(null)).toBeUndefined();
});
