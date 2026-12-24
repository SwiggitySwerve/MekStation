/**
 * Support vehicle C-bill price against real unit files and the real equipment
 * catalog. Every expected total is worked by hand from MegaMek 48fcb2f64
 * (cost/CombatVehicleCostCalculator.java). Order of the hand sums: chassis,
 * engine, armor, the tech rating factor on those three, then heat sinks,
 * turret, equipment and bays, then the multipliers.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { ISupportVehicleCostUnit } from '../supportVehicleCost';

import { catalogPrice } from '../catalogPrice';
import { calculateUnitCost } from '../unitCost';

const vehicle = (name: string): ISupportVehicleCostUnit =>
  JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', `${name}.json`),
      'utf8',
    ),
  ) as ISupportVehicleCostUnit;
const priceNew = (name: string) =>
  calculateUnitCost(vehicle(name), catalogPrice);

it.each([
  // 60 t wheeled, armored chassis: 0.15 x 1.5 x 60 comes out a hair under
  // 13.5 t, so 13 t x 2500 x 2 = 65000. Engine 155000, armor 23000.
  // (243000) x 1.25 = 303750, + 2 light MG 10000 + ammo 250 + 3 hoists
  // 150000 + 1 cargo door 1000 = 465000 x 1.6 (60 t wheeled)
  ['Jifty Transportable Field Repair Unit JI-50 (Hoist)', 744_000],
  // (110000 chassis + 105000 engine + 33750 armor) x 1.25 = 310937.5, + 500 + 9000 (advanced fire control, a tenth of 90000 of guns)
  // + 10000 + 4000 + 80000 + 27000 + 1000 = 442437.5 x (1 + 50/30)
  ['Peacekeeper SWAT Carrier', 1_179_833.34],
  // Auto rifles with 10 clips add 9 x 2 each; two pintle mounts at 1 each.
  ['Limpet Half-Track', 16_883.36],
  // A Clan omni hovercraft: 138.75 chassis, 1834 engine, 1600 armor, x 1.75
  // = 6252.31; + fire control 300 + autocannon 3000 + Clan CASE for its
  // rounds 50000 + seat 100 = 59652.31 x 1.25 x 1.015
  ['Boreas Cavalry Hovercraft B', 75_683.88],
])('prices the %s', (name, total) => {
  expect(priceNew(name)).toEqual({ total, unpriced: [] });
});

it('prices a MASH unit by its theaters', () => {
  // (16500 + 40000 + 13000) x 1.25 = 86875, + paramedic sets 30000 + two
  // theaters (2.5 + 2) x 10000 + cargo door 1000 = 162875 x 1.125
  expect(priceNew('Carter Medical Emergency Response Vehicle')).toEqual({
    total: 183_234.38,
    unpriced: [],
  });
});

it('names an engine it cannot price', () => {
  const jifty = vehicle('Jifty Transportable Field Repair Unit JI-50 (Hoist)');
  expect(
    calculateUnitCost(
      { ...jifty, engine: { type: 'XL', rating: 100 } },
      catalogPrice,
    )?.unpriced,
  ).toEqual(['engine XL Engine (IS)']);
});
