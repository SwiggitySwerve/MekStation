/**
 * Vehicle C-bill price against real unit files and the real equipment catalog.
 * Every expected total is worked by hand from the pinned MegaMek rule
 * (48fcb2f64, cost/CombatVehicleCostCalculator.java), never read back from the
 * function. Order of the hand sums: engine, armor, structure, controls, power
 * amplifiers, heat sinks, turret, lift, then weapons with ammunition.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { IVehicleCostUnit } from '../vehicleCost';

import {
  createEquipmentPriceLookup,
  type IPricedEquipment,
} from '../priceLookup';
import { calculateUnitCost } from '../unitCost';

const DATA = path.join(process.cwd(), 'public/data');

function catalogItems(directory: string): IPricedEquipment[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return catalogItems(file);
    return (
      (
        JSON.parse(fs.readFileSync(file, 'utf8')) as {
          items?: IPricedEquipment[];
        }
      ).items ?? []
    );
  });
}

const priceOf = createEquipmentPriceLookup(
  catalogItems(path.join(DATA, 'equipment/official')),
);
const vehicle = (name: string): IVehicleCostUnit =>
  JSON.parse(
    fs.readFileSync(path.join(DATA, 'units/vehicles', `${name}.json`), 'utf8'),
  ) as IVehicleCostUnit;
const priceNew = (unit: IVehicleCostUnit) => calculateUnitCost(unit, priceOf);

it.each([
  // 208333.33 + 60000 (6 t) + 50000 + 25000 + 0 + 0 + 5000 (0.8 t up to 1)
  // + 0 + MG 5000, AC/5 125000, ammo 1000 + 4500 = 483833.33 x 1.5
  ['Vedette Medium Tank', 725_750],
  // 960000 + 110000 + 60000 + 30000 + 0 + 6000 (13 heat, 10 free)
  // + 7500 (15 t of weapons) + 0 + 40000 + 100000 + 80000 + 200000 + 57000
  // = 1650500 x 1.6
  ['Manticore Heavy Tank', 2_640_800],
  // 93333.33 + 70000 + 40000 + 20000 + 10000 (0.4 t up to 0.5)
  // + 24000 (12 heat, none free) + 0 + 0 + 160000 = 417333.33 x 1.2
  ['Hetzer Wheeled Assault Gun (Laser)', 500_800],
  // 29166.67 + 55000 + 25000 + 15000 + 10000 + 6000 + 2500 + 50000 (2.5 t)
  // + 40000 + 20000 + 27000 = 279666.67 x 1.5
  ['J. Edgar Light Hover Tank (ICE)', 419_500],
  // 17500 + 15000 + 25000 + 15000 + 0 + 0 + 0 + 100000 (2.5 t at 40000)
  // + 60000 + 75000 + 28000 = 335500 x 1.7
  ['Warrior Attack Helicopter H-7', 570_350],
])('prices the %s', (name, total) => {
  expect(priceNew(vehicle(name))).toEqual({ total, unpriced: [] });
});

it('raises the whole price of an Omni and of a sealed hull', () => {
  const vedette = vehicle('Vedette Medium Tank');
  expect(priceNew({ ...vedette, isOmni: true })?.total).toBe(907_187.5);
  expect(
    priceNew({
      ...vedette,
      equipment: [
        ...vedette.equipment!,
        { name: 'Flotation Hull', location: 'BODY' },
      ],
    }),
  ).toEqual({ total: 907_187.5, unpriced: [] });
});

it('names a part it cannot price and keeps the rest', () => {
  const vedette = vehicle('Vedette Medium Tank');
  expect(
    priceNew({
      ...vedette,
      equipment: [
        ...vedette.equipment!,
        { name: 'No Such Part', location: 'REAR' },
      ],
    }),
  ).toEqual({ total: 725_750, unpriced: ['No Such Part'] });
});

it('prices a free fitting at nothing', () => {
  const vedette = vehicle('Vedette Medium Tank');
  expect(
    priceNew({
      ...vedette,
      equipment: [...vedette.equipment!, { name: 'Hitch', location: 'REAR' }],
    }),
  ).toEqual({ total: 725_750, unpriced: [] });
});

it.each([
  // 66666.67 + 15000 + 25000 + 15000 + 100000 (lift) + ammo 500 + sensors
  // 51000 + mast 50000 + MG 10000 + radio 10000 + jet booster 160 x 10000
  // = 1943166.67 x (1 + 25/30)
  ['Kestrel VTOL (Scout)', 3_562_472.23],
  // 326666.67 + 110000 + 35000 + 20000 + turret 2500 + AP Gauss 34000 +
  // lasers 160000 + motive system (10% of 35 t, 3.5 t) 350000 + ammo 1000 +
  // two Clan CASE 100000 + lift 70000 = 1209166.67 x 1.7
  ['Hephaestus Jump Tank (AP)', 2_055_583.34],
  // 716666.67 + 100000 + 50000 + 25000 + sinks 8000 + turret 5000 + guns,
  // ammo 753000 + Clan CASE for the turret and the plasma rounds 100000 +
  // lift 100000 = 1857666.67 x 1.25 (Omni) x 2
  ['Epona Pursuit Tank E', 4_644_166.67],
  // 36100000 + 212500 + 95000 + 50000 + sinks 70000 (each PPC capacitor adds
  // 5 heat) + turret 12500 (capacitors weigh in it) + PPCs 900000 +
  // capacitors 450000 + computer 50000 = 37940000 x 1.95
  ['Schrek II-X PPC Carrier', 73_983_000],
])('prices the %s', (name, total) => {
  expect(priceNew(vehicle(name))).toEqual({ total, unpriced: [] });
});
