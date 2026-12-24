import { describe, expect, it } from '@jest/globals';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  Facing,
  MovementType,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';

import { resolveRuntimeMovementCapability } from '../runtimeCapability';
import { planMovement } from '../validation';
import {
  createHexGrid,
  deriveMovementRangeHexForDestination,
  makeUnitAtOrigin,
} from './reachable.test-helpers';

const CAPABILITY: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };
const AHEAD = { q: 0, r: -1 };

/** A 'Mech at the origin, short its left leg, and what it can still do. */
function oneLegged(extra: Partial<IUnitGameState> = {}) {
  const unit: IUnitGameState = {
    ...makeUnitAtOrigin(),
    destroyedLocations: ['left_leg'],
    ...extra,
  };
  const capability = resolveRuntimeMovementCapability(unit, CAPABILITY)!;
  const grid = createHexGrid({ radius: 3 });
  const move = (movementType: MovementType) =>
    planMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: unit.position,
        facing: unit.facing,
        prone: false,
      },
      destination: AHEAD,
      newFacing: Facing.North,
      movementType,
      capability,
    });
  const offered = (mpType: MovementType) =>
    deriveMovementRangeHexForDestination(unit, mpType, grid, capability, AHEAD);
  return { capability, move, offered };
}

describe('a one-legged Mech under Total Warfare', () => {
  // MegaMek 48fcb2f64 MoveStep.java: a move within walking MP is a walk, and
  // TWRulesMovement.getMekRunMP leaves no more than the walking MP.
  it('walks its 1 MP and is neither offered nor given a run', () => {
    const { capability, move, offered } = oneLegged();
    expect(capability).toMatchObject({ walkMP: 1, runMP: 1 });
    expect(move(MovementType.Walk).error).toBeUndefined();
    expect(move(MovementType.Run).valid).toBe(false);
    expect(offered(MovementType.Walk)?.reachable).toBe(true);
    expect(offered(MovementType.Run)?.reachable).toBe(false);
  });
});

describe("a damaged Mech's legs under the Core house rule", () => {
  const hip = { [ActuatorType.HIP]: true };
  const hips = (legs: readonly string[]): Partial<IUnitGameState> => ({
    destroyedLocations: [],
    componentDamage: {
      actuatorsByLocation: Object.fromEntries(legs.map((leg) => [leg, hip])),
    } as unknown as IUnitGameState['componentDamage'],
  });

  // CoreRulesUnits.java getMekMPReduction and getMinimumMP.
  it.each([
    [['left_leg'], 3, 4],
    [['left_leg', 'right_leg'], 0, 3],
  ])('takes hips %j: %i MP without the switch, %i with it', (legs, off, on) => {
    expect(oneLegged(hips(legs)).capability.walkMP).toBe(off);
    expect(
      oneLegged({ ...hips(legs), coreLegDamage: true }).capability.walkMP,
    ).toBe(on);
  });

  // CoreRulesMovement.java getMekRunMP.
  it("lets a 'Mech that lost a leg run", () => {
    const { capability, move, offered } = oneLegged({ coreLegDamage: true });
    expect(capability).toMatchObject({ walkMP: 1, runMP: 2 });
    expect(move(MovementType.Run).error).toBeUndefined();
    expect(offered(MovementType.Run)?.reachable).toBe(true);
  });
});
