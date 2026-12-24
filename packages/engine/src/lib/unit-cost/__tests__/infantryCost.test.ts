/**
 * Conventional infantry C-bill price against real unit files and the equipment
 * catalog. Every total is worked by hand from the pinned MegaMek rule
 * (48fcb2f64, cost/InfantryCostCalculator.java).
 */
import fs from 'node:fs';
import path from 'node:path';

import { catalogPrice } from '../catalogPrice';
import { calculateUnitCost } from '../unitCost';

const unit = (name: string): object =>
  JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/infantry', `${name}.json`),
      'utf8',
    ),
  ) as object;

describe('conventional infantry price', () => {
  it('splits the troopers between two weapons and applies the jump multiplier', () => {
    // 3 squads of 7, 2 support weapons each: 15 auto-rifles (80) and 6 AA
    // weapons (3500), each 2000 x the root of its price: 978257.73.
    // Flak kit 150 x 21 = 3150. (978257.73 + 3150) x 2.6 = 2551660.11.
    expect(
      calculateUnitCost(
        unit('aa-jump-infantry-292nd-league-regulars'),
        catalogPrice,
      ),
    ).toEqual({ total: 2_551_660.11, unpriced: [] });
  });

  it('adds the field gun after the multiplier', () => {
    // 16 TK assault rifles (150) and 8 autocannons (2000): 1107460.11.
    // Kit 360 x 24 = 8640. (1107460.11 + 8640) x 3.2 = 3571520.36.
    // Thumper 187500, its ammunition free: 3759020.36.
    expect(
      calculateUnitCost(
        unit('mechanized-field-artillery-71st-mechanized'),
        catalogPrice,
      ),
    ).toEqual({ total: 3_759_020.36, unpriced: [] });
  });
});
