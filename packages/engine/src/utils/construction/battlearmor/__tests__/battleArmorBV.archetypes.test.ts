/**
 * Valued fixtures exercise pinned armor/internal and movement defense.
 * These are not native-source total-BV goldens; complete totals await part 2.
 */

import { BAArmorType, BAManipulator } from '@/types/unit/BattleArmorInterfaces';

import { calculateBattleArmorBV } from '../battleArmorBV';
import { baseInput } from './battleArmorBV.test.helpers';

const battleClaws = {
  left: BAManipulator.BATTLE_CLAW,
  right: BAManipulator.BATTLE_CLAW,
};

describe('BA defensive fixtures (complete totals pending part 2)', () => {
  // MegaMek 48fcb2f64 BattleArmorBVCalculator.java:84-111,257-274.
  it.todo(
    'BA BV part 2: full archetype goldens from pinned sources, not valued fixture overrides',
  );
  it('Clan Elemental (Heavy, 5 troopers, SRM-2 + Small Laser)', () => {
    const b = calculateBattleArmorBV(
      baseInput({
        jumpMP: 3,
        armorPointsPerTrooper: 10,
        manipulators: battleClaws,
        weapons: [
          { id: 'srm-2', bvOverride: 21 },
          { id: 'small-laser', bvOverride: 9 },
        ],
        ammo: [{ id: 'srm-2-ammo', bvOverride: 3 }],
      }),
    );

    expect(b.perTrooper.defensive.total).toBeCloseTo(33.8, 10);
    expect(b.squadSize).toBe(5);
  });

  it.each<[string, Parameters<typeof baseInput>[0], number]>([
    [
      'IS Cavalier (Medium, 4 troopers, twin MG + Battle Claw)',
      {
        squadSize: 4,
        groundMP: 2,
        armorPointsPerTrooper: 7,
        manipulators: battleClaws,
        weapons: [
          { id: 'machine-gun', bvOverride: 5 },
          { id: 'machine-gun', bvOverride: 5 },
        ],
        ammo: [{ id: 'mg-ammo', bvOverride: 1 }],
      },
      20.35,
    ],
    [
      'Clan Sylph (Light VTOL, 5 troopers, ER Small Laser)',
      {
        jumpMP: 7,
        armorPointsPerTrooper: 4,
        weapons: [{ id: 'er-small-laser', bvOverride: 17 }],
      },
      16.5,
    ],
    [
      'IS Standard (Medium, 4 troopers, SRM-2)',
      {
        squadSize: 4,
        jumpMP: 3,
        armorPointsPerTrooper: 6,
        manipulators: battleClaws,
        weapons: [{ id: 'srm-2', bvOverride: 21 }],
        ammo: [{ id: 'srm-2-ammo', bvOverride: 3 }],
      },
      20.8,
    ],
    [
      'Clan Gnome (Assault, 5 troopers, Heavy Battle Claw + heavy armor)',
      {
        armorPointsPerTrooper: 14,
        manipulators: {
          left: BAManipulator.HEAVY_CLAW,
          right: BAManipulator.HEAVY_CLAW,
        },
        weapons: [
          { id: 'srm-4', bvOverride: 39 },
          { id: 'heavy-support-laser', bvOverride: 15 },
        ],
        ammo: [{ id: 'srm-4-ammo', bvOverride: 5 }],
      },
      39.6,
    ],
  ])('%s', (_name, overrides, defensiveTotal) => {
    const b = calculateBattleArmorBV(baseInput(overrides));

    expect(b.perTrooper.defensive.total).toBe(defensiveTotal);
  });
});
