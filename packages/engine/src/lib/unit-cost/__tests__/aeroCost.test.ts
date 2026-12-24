/**
 * Fighter prices against real unit files and the real equipment catalog. Every
 * expected total is worked by hand from the pinned MegaMek rules (48fcb2f64,
 * cost/AeroCostCalculator.java, ConvFighterCostCalculator.java and
 * FixedWingSupportCostCalculator.java), never read back from the function.
 */
import fs from 'node:fs';
import path from 'node:path';

import { catalogPrice } from '../catalogPrice';
import { calculateUnitCost } from '../unitCost';

const aircraft = (name: string) =>
  JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', `${name}.json`),
      'utf8',
    ),
  ) as { equipment: { name: string; location: string }[] };
const price = (design: object) => calculateUnitCost(design, catalogPrice);

it.each([
  // Cockpit 200000 + life support 50000 + sensors 130000 + SI 6 300000
  // + flight systems 25650 + engine 5000 x (3 x 65) x 65 / 75 = 845000
  // + fuel 200 x 400 / 80 = 1000 + 11 t armor 110000 + 20 sinks 40000
  // + LRM 20 250000, 4 small 45000, medium 40000, 2 large 200000, 5 bins
  // 150000 = 2386650, x (1 + 65 / 200)
  ['aerospace fighter', 'Lucifer LCF-R15', 3_162_311.25],
  // Avionics 20000 + SI 5 20000 + flight systems 25500
  // + engine 1250 x (5 x 50) x 50 / 75 = 208333.33 + fuel 200 x 480 / 160 = 600
  // + 3 t armor 30000 + 3 MG 15000, 2 LRM 10 200000, ammo 500 + 60000
  // = 579933.33, x (1 + 50 / 200)
  [
    'conventional fighter',
    'Bluehawk Combat Support Fighter MSF-42',
    724_916.67,
  ],
  // Structure 2.5 t: chassis 6250; ICE engine 15 t x 5000 = 75000; BAR 5
  // armor 29 points x 200 = 5800; together x 1.25 (tech rating D) = 108812.5.
  // MG 5000, RL 15 30000 and its shot 1500, fire control 5% of 35000 = 1750,
  // ammo 500, 2 hardpoints 10000 = 157562.5, x (1 + 25 / 50)
  ['fixed-wing support fighter', 'Hurricane Conventional Fighter', 236_343.75],
  // Clan, XL engine, OmniFighter: cockpit 200000 + life support 50000
  // + sensors 40000 + SI 13 650000 + flight systems 25200
  // + XL engine 20000 x (20 x 11) x 20 / 75 = 1173333.33 + fuel 600
  // + 3.5 t ferro-aluminum 70000 + 11 double sinks 66000
  // + ER small 11250, Streak SRM 2 15000, 2 ER medium 160000, ammo 54000,
  // CASE 50000 = 2565383.33, x 1.25 (Omni) x (1 + 20 / 200), rounded up
  ['Clan OmniFighter', 'Bashkir Prime', 3_527_402.09],
])('prices the %s %s', (_kind, name, total) => {
  expect(price(aircraft(name))).toEqual({ total, unpriced: [] });
});

it('names a part it cannot price and keeps the rest', () => {
  const lucifer = aircraft('Lucifer LCF-R15');
  expect(
    price({
      ...lucifer,
      equipment: [
        ...lucifer.equipment,
        { name: 'Unknown Gadget', location: 'NOSE' },
      ],
    }),
  ).toEqual({ total: 3_162_311.25, unpriced: ['Unknown Gadget'] });
});
