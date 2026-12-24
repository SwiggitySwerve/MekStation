/**
 * Small craft, DropShip and capital craft C-bill prices against real unit
 * files and the real equipment catalog. Each total is summed by hand from the
 * pinned MegaMek rules (48fcb2f64, cost/*CostCalculator.java).
 */
import fs from 'node:fs';
import path from 'node:path';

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

it.each([
  // DropShip. Bridge to fire control 245000 + 200000 + 360000 (72 aboard)
  // + 80000 + 100000; 6 arcs 60000; SI 1600000; 25000 + 45000; engine
  // 2340000; drive 180000; fuel 61200 (306 t); armor 575000 (920 points at 16
  // a ton); 124 sinks 248000; weapons and ammunition 5651000; collar 10000;
  // bays 84000; 5 boats 25000 = 11889200 x 36
  ['capital/Achilles (2582)', 428_011_200],
  // Small craft. 202000 + 200000 + 15000 + 80000 + 100000 + 800000 + 25000
  // + 2000 + 65000 + 5000 + 4100 + 50000 + 2000; quarters 270000 (8 first
  // class, 2 crew); 1 door 1000 = 1821100 x (1 + 200 / 50)
  ["aerospace/'Astrolux' Staryacht LC-100", 9_105_500],
  // JumpShip. Controls and structure 3440000; engine 2940000 + 1000; drive
  // 299.33M x 3 for the battery = 898000000; support 245000000; thrusters
  // 25000; collars 200000; fuel 122400; armor 550000; sinks 244000; boats
  // 25000; deck 5000000; bays 84000; weapons 1500000 = 1157131400 x 1.25
  ['capital/Chimeisho JumpShip (3056)', 1_446_414_250],
  // WarShip. 7700000 + 200000 + 2380000 + 80000 + 100000 + 80000 + 7500000;
  // drive 7500000 + 90000000 + 1000; K-F 460475000 x 5; support 2500000000;
  // 25000 + 400000 + 204000; armor 50437500; sinks 4092000; boats 100000;
  // decks 10000000; bays 567000; weapons 116358000 = 5100099500 x 2
  ['capital/Aegis Heavy Cruiser (2372)', 10_200_199_000],
  // Space station. 1200000 + 200000 + 3760000 + 80000 + 100000 + 60000
  // + 100000; engine 1200000 + 1000; 25000 + 400000 + 2040000; armor 1000000;
  // sinks 800000; boats 300000; decks 40000000; bays 1000164000 (with two
  // drop shuttle bays); weapons 6897000 = 1058327000 x 5
  ['capital/Alliance Space Station (2713)', 5_291_635_000],
])('prices %s', (name, total) => {
  const unit: unknown = JSON.parse(
    fs.readFileSync(path.join(DATA, 'units', `${name}.json`), 'utf8'),
  );
  expect(calculateUnitCost(unit, priceOf)).toEqual({ total, unpriced: [] });
});
