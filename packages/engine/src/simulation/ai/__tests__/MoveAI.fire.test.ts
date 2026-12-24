/** The computer ends no move in a fire it can keep out of. */
import type { IAIUnitState, IMove } from '@/simulation/ai/types';

import { makeMediumLaser } from '@/engine/__tests__/attackSessionFixtures';
import { Facing, MovementType, TerrainType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { scoreMove } from '../MoveAI.scoring';

const FIRE = { q: 0, r: 2 };
const BESIDE = { q: 1, r: 2 };

function gridWith(burning: boolean) {
  const grid = createHexGrid({ radius: 4 });
  const woods = { type: TerrainType.LightWoods, level: 1 };
  const terrain = terrainStringFromFeatures(
    burning ? [woods, { type: TerrainType.Fire, level: 1 }] : [woods],
  );
  grid.hexes.set('0,2', { ...grid.hexes.get('0,2')!, terrain });
  return grid;
}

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

/** How much worse the burning hex is than the same hex without a fire. */
function costOfFire(more: Partial<IAIUnitState>, destination = FIRE): number {
  const attacker = unit('me', 3, more);
  const enemy = unit('enemy', 0);
  const move: IMove = {
    destination,
    facing: Facing.North,
    movementType: MovementType.Walk,
    mpCost: 1,
    heatGenerated: 1,
  };
  const score = (burning: boolean) =>
    scoreMove(move, {
      attacker,
      allUnits: [attacker, enemy],
      grid: gridWith(burning),
      highestThreatTarget: enemy,
    });
  return score(false) - score(true);
}

it('costs infantry and vehicles more than any shot is worth', () => {
  expect(costOfFire({ canBurn: true, tracksHeat: false })).toBe(2000);
});

it("costs a 'Mech its heat", () => {
  expect(costOfFire({})).toBe(250);
});

it('costs nothing for a unit that neither burns nor heats, or beside it', () => {
  expect(costOfFire({ tracksHeat: false })).toBe(0);
  expect(costOfFire({ canBurn: true }, BESIDE)).toBe(0);
});
