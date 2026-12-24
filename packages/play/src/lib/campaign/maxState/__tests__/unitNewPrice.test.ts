/**
 * The bundled price list gives each unit market design the price the market
 * writes down for it, so compensation and purchase agree.
 */
import fs from 'node:fs';
import path from 'node:path';

import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';

import { unitNewPrice } from '../unitNewPrice';

const UNITS = path.join(process.cwd(), 'public/data/units/battlemechs');
const read = (file: string): unknown =>
  JSON.parse(fs.readFileSync(path.join(UNITS, file), 'utf8'));
const { units } = read('index.json') as {
  units: { id: string; path: string }[];
};

it.each(UNIT_MARKET_DESIGNS)('prices $name', ({ id, baseCost }) => {
  const file = units.find((unit) => unit.id === id)!.path;
  expect(unitNewPrice(read(file))?.cBills).toBe(baseCost);
});

it('has no price for what is not a Mech design', () => {
  expect(unitNewPrice({ tonnage: 60, unitType: 'Vehicle' })).toBeUndefined();
  expect(unitNewPrice(null)).toBeUndefined();
});
