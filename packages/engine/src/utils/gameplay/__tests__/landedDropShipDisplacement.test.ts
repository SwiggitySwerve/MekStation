/**
 * Nothing is displaced into any of the seven hexes of a landed DropShip, and
 * the ship never moves (MegaMek 48fcb2f64 Compute.java:985-992,1025-1029).
 */
import { Facing, GameSide, type IHexCoordinate } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { computeResolvedPhysicalDisplacementOutcome } from '../gameSessionPhysicalDisplacement';
import { createInitialUnitState } from '../gameState/initialization';
import { createHexGrid } from '../hexGrid';
import { coordToKey } from '../hexMath';
import { translateHex } from '../physicalAttacks';
import { groundedDropShipFootprint } from '../unitFootprint';
import { turnUnit } from './sequencedRoster';

const DIRECTIONS = [0, 1, 2, 3, 4, 5] as Facing[];
const center: IHexCoordinate = { q: 0, r: 0 };
const footprint = new Set(groundedDropShipFootprint(center).map(coordToKey));
const at = (id: string, hex: IHexCoordinate, facing = Facing.North) =>
  createInitialUnitState(turnUnit(id), hex, facing);
const ship = {
  ...at('opponent-ship', center),
  unitType: UnitType.DROPSHIP,
  side: GameSide.Opponent,
};

describe('pushing next to a landed DropShip', () => {
  it('enters none of its seven hexes and never moves it', () => {
    let pushes = 0;
    for (const hex of groundedDropShipFootprint(center).slice(1)) {
      for (const facing of DIRECTIONS) {
        const back = ((facing + 3) % 6) as Facing;
        const targetHex = translateHex(hex, back);
        if (footprint.has(coordToKey(targetHex))) continue;
        const attacker = at('player-1', translateHex(targetHex, back), facing);
        const target = at('opponent-1', targetHex);
        const units = {
          [attacker.id]: attacker,
          [target.id]: target,
          [ship.id]: ship,
        };
        const outcome = computeResolvedPhysicalDisplacementOutcome({
          grid: createHexGrid({ radius: 6 }),
          attackType: 'push',
          attacker,
          target,
          hit: true,
          d6Roller: () => 3,
          liveUnits: units,
        });
        expect(outcome.displacements).toEqual([]);
        pushes += 1;
      }
    }
    expect(pushes).toBeGreaterThan(0);
  });
});
