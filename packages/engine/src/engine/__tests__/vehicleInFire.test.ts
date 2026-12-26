/**
 * A vehicle in a burning hex takes a critical roll at -2 on its front. MegaMek
 * 48fcb2f64 calls `criticalTank` there itself (TWGameManager.java:17637-17646),
 * so the target's Prototype and Poor Workmanship add nothing.
 */
import {
  Facing,
  GameEventType,
  GameSide,
  type ICriticalHitResolvedPayload,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SAMPLE_VEHICLE_INIT } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { burnUnitsInFire } from '@/utils/gameplay/unitsInFire';

import { buildWeaponAttackSession, makeGrid } from './attackSessionFixtures';

const AT = { q: 0, r: -2 };

/** The criticals of a fire check failed on 7 and then a roll of `total`. */
function criticals(total: number, unitQuirks: readonly string[]) {
  const session = buildWeaponAttackSession({
    optionalRules: [START_FIRES],
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: AT,
        facing: Facing.South,
        details: {
          unitType: UnitType.VEHICLE,
          vehicleInit: SAMPLE_VEHICLE_INIT,
          unitQuirks,
        },
      },
    ],
  });
  const terrain = JSON.stringify([{ type: TerrainType.Fire, level: 1 }]);
  const grid = makeGrid(4, [{ coord: AT, terrain }]);
  const faces = [3, 4, total - 6, 6];
  return burnUnitsInFire(session, () => faces.shift() ?? 5, grid)
    .events.filter(({ type }) => type === GameEventType.CriticalHitResolved)
    .map(({ payload }) => (payload as ICriticalHitResolvedPayload).effect);
}

describe('a vehicle in a burning hex when movement ends', () => {
  it.each([[[]], [['prototype']], [['prototype', 'poor_work']]])(
    'takes its critical on 8, not on 7, with the quirks %j',
    (unitQuirks) => {
      expect(criticals(7, unitQuirks)).toEqual([]);
      expect(criticals(8, unitQuirks)).toEqual(['driver_hit']);
    },
  );
});
