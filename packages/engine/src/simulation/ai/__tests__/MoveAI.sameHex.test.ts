import type { IAIUnitState } from '@/simulation/ai/types';

import {
  makeLrm10,
  makeMediumLaser,
} from '@/engine/__tests__/attackSessionFixtures';
import { Facing, MovementType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { scoreFacing, scoreMove } from '../MoveAI.scoring';

const grid = createHexGrid({ radius: 4 });

function unit(
  unitId: string,
  r: number,
  more: Partial<IAIUnitState> = {},
): IAIUnitState {
  return {
    unitId,
    position: { q: 0, r },
    facing: Facing.North,
    heat: 0,
    weapons: [makeMediumLaser(`${unitId}-laser`)],
    ammo: {},
    destroyed: false,
    gunnery: 4,
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    ...more,
  };
}

const enemy = unit('enemy', 0);

/** What each facing scores for ending `r` hexes from the enemy. */
function scoresAt(
  attacker: IAIUnitState,
  r: number,
  score: typeof scoreMove = scoreMove,
): number[] {
  return [0, 1, 2, 3, 4, 5].map((facing: Facing) =>
    score(
      {
        destination: { q: 0, r },
        facing,
        movementType: MovementType.Walk,
        mpCost: 1,
        heatGenerated: 1,
      },
      {
        attacker,
        allUnits: [attacker, enemy],
        grid,
        highestThreatTarget: enemy,
      },
    ),
  );
}

const best = (attacker: IAIUnitState, r: number): number =>
  Math.max(...scoresAt(attacker, r));

const fighter = { unitType: 'Conventional Fighter' };

describe("the computer player and the enemy's own hex", () => {
  it.each([
    ['a fighter', fighter],
    ['a BattleMech', { unitType: 'BattleMech' }],
    // A kick needs a target exactly one hex away.
    ['a BattleMech that can only kick', { weapons: [] }],
    ['a missile carrier', { weapons: [makeLrm10('lrm')], ammo: { lrm: 12 } }],
  ])('%s would rather stand beside its enemy', (_name, more) => {
    const attacker = unit('attacker', 3, more);
    expect(best(attacker, 1)).toBeGreaterThan(best(attacker, 0));
  });

  it.each([
    ['without weapons', { weapons: [] }],
    ['out of ammunition', { weapons: [makeLrm10('lrm')], ammo: { lrm: 0 } }],
  ])('draws no fighter in %s', (_name, more) => {
    const attacker = unit('attacker', 3, { ...fighter, ...more });
    expect(best(attacker, 0)).toBeLessThanOrEqual(best(attacker, 1));
  });

  it('gives no credit for facing an enemy the guns cannot fire at', () => {
    expect(scoresAt(unit('fighter', 3, fighter), 0, scoreFacing)).toEqual([
      0, 0, 0, 0, 0, 0,
    ]);
  });

  it.each([
    ['a battle armor squad', { unitType: 'Battle Armor' }],
    [
      'a rifle platoon',
      {
        unitType: 'Infantry',
        weapons: [{ ...makeMediumLaser('rifle'), name: 'Auto-Rifle' }],
      },
    ],
  ])('still draws %s, whose weapons fire there', (_name, more) => {
    const infantry = unit('infantry', 3, more);
    expect(scoresAt(infantry, 0, scoreFacing)).toEqual([
      500, 500, 500, 500, 500, 500,
    ]);
    expect(best(infantry, 0)).toBeGreaterThan(best(infantry, 1));
  });
});
