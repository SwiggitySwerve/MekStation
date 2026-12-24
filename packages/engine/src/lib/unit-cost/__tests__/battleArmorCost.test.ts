/**
 * Battle armor C-bill price against real unit files and the equipment catalog.
 * Every total is worked by hand from the pinned MegaMek rule (48fcb2f64,
 * cost/BattleArmorCostCalculator.java and cost/CostCalculator.java).
 */
import fs from 'node:fs';
import path from 'node:path';

import { catalogPrice } from '../catalogPrice';
import { calculateUnitCost } from '../unitCost';

const unit = (name: string): object =>
  JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/battlearmor', `${name}.json`),
      'utf8',
    ),
  ) as object;

describe('battle armor price', () => {
  it('leaves the turret mount out of a Shen Long total', () => {
    // Heavy chassis 200000, walk 4 is 75000, 11 mimetic armor x 15000 =
    // 165000, training 150000, four machine guns 20000. The turret MegaMek
    // lists is not added. 610000 x 5 troopers = 3050000.
    expect(
      calculateUnitCost(
        unit('Shen Long Battle Armor [MG](Sqd5)'),
        catalogPrice,
      ),
    ).toEqual({ total: 3_050_000, unpriced: [] });
  });

  it('raises a Clan suit by a tenth and pays for its one-shot micro bomb', () => {
    // PA(L) 50000, VTOL 5 x 50000, claw 10000, 5 armor x 10000: 360000.
    // x 1.1 + 200000 = 596000. Laser 12500, bomb rack 30000, bomb 500.
    // 639000 x 4 = 2556000.
    expect(
      calculateUnitCost(unit('Sylph Battle Armor (Sqd4)'), catalogPrice),
    ).toEqual({ total: 2_556_000, unpriced: [] });
  });
});
