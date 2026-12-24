/**
 * ProtoMech C-bill price against real unit files and the equipment catalog.
 * Every total is worked by hand from the pinned MegaMek rule (48fcb2f64,
 * cost/ProtoMekCostCalculator.java), never read back from the function.
 */
import fs from 'node:fs';
import path from 'node:path';

import { catalogPrice } from '../catalogPrice';
import { calculateUnitCost } from '../unitCost';

const unit = (name: string): object =>
  JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/protomechs', `${name}.json`),
      'utf8',
    ),
  ) as object;

describe('ProtoMech price', () => {
  it('adds the frame, engine, jets, sinks, armor and weapons of a Basilisk 2', () => {
    // 7 tons, walk 4 (rating 42, rounded up to 45), jump 4.
    // Cockpit 500000 + life support 75000 + (sensors 2000 + muscle 2000 +
    // arms 360 + legs 540 + structure 400) x 7 = 37100.
    // Engine 5000 x 7 x 45 / 75 = 21000. Jets 7 x 4 x 4 x 200 = 22400.
    // 4 points of laser heat x 2000 = 8000. 34 armor x 625 = 21250.
    // SRM 2 10000, two ER micro 20000, ER small 11250, SRM 2 ammo 27000.
    // 753000 x 1.07 = 805710.
    expect(calculateUnitCost(unit('Basilisk 2'), catalogPrice)).toEqual({
      total: 805_710,
      unpriced: [],
    });
  });

  it('charges a Basilisk 3 nothing for its jump jet items or EI interface', () => {
    // As above with jump 5 (35000), 5 sinks (10000), 31 armor (19375) and one
    // ER medium laser (80000): 777475 x 1.07 = 831898.25.
    expect(calculateUnitCost(unit('Basilisk 3'), catalogPrice)).toEqual({
      total: 831_898.25,
      unpriced: [],
    });
  });

  it('prices the quad melee system under the name unit files write', () => {
    // 7 tons. Cockpit 500000, life support 75000, (sensors 2000 + muscle 2000
    // + arms 360 + legs 540 + structure 500) x 7 = 37800, engine 21000,
    // armor 40000, SRM 4 60000, its ammo 27000, melee system 70000
    // = 830800, x 1.07 = 888956.
    expect(
      calculateUnitCost(unit('Basilisk ProtoMech (Quad)'), catalogPrice),
    ).toEqual({ total: 888_956, unpriced: [] });
  });

  it('adds the two iATM 3 shots of each fusillade launcher', () => {
    // 15 tons. Cockpit 800000, life 75000, sensors, muscle, arms, legs and
    // structure 79500, engine 75000, jets 75000, sinks 8000, armor 40625,
    // two chemical lasers 60000 and one bin 30000, two launchers 200000,
    // four shots of 75000 = 1743125, x 1.15 = 2004593.75.
    expect(
      calculateUnitCost(unit('Sprite Ultraheavy ProtoMech 3'), catalogPrice),
    ).toEqual({ total: 2_004_593.75, unpriced: [] });
  });
});
