/**
 * Skid and sideslip rolls of vehicles (MegaMek 48fcb2f64
 * Entity.java:9459-9534 and 14083-14122).
 */
import { describe, expect, it } from '@jest/globals';

import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementStep,
  IUnitGameState,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { createMotiveDamageState } from '@/utils/gameplay/motiveDamage';

import { drivingTarget } from '../../vehicleAirborneCrash';
import { planVehicleControlChecks } from '../vehicleControlChecks';

const A = { q: 0, r: 0 };
const B = { q: 1, r: 0 };
const C = { q: 2, r: -1 };

function grid(at: IHexCoordinate, type: TerrainType): IHexGrid {
  const base = createHexGrid({ radius: 4 });
  const hex = base.hexes.get(coordToKey(at))!;
  base.hexes.set(coordToKey(at), {
    ...hex,
    terrain: JSON.stringify([{ type, level: 1 }]),
  });
  return base;
}

function vehicle(
  motionType: GroundMotionType,
  motive: Partial<ReturnType<typeof createMotiveDamageState>> = {},
  altitude?: number,
): IUnitGameState {
  return {
    id: 'v1',
    combatState: {
      kind: 'vehicle',
      state: {
        motionType,
        motive: { ...createMotiveDamageState(6), ...motive },
        ...(altitude === undefined ? {} : { altitude }),
      },
    },
  } as unknown as IUnitGameState;
}

/** A -> B, a turn in B, then B -> C. */
const TURN_AT_B: readonly IMovementStep[] = [
  step(0, A, B),
  turn(1, B, 2, 1),
  step(2, B, C),
];

function step(
  index: number,
  from: IHexCoordinate,
  to: IHexCoordinate,
): IMovementStep {
  return {
    kind: 'forward',
    index,
    direction: 'forward',
    from,
    to,
    mpCost: 1,
    terrainEntered: 'clear',
    elevationDelta: 0,
  };
}

function turn(
  index: number,
  at: IHexCoordinate,
  fromFacing: Facing,
  toFacing: Facing,
): IMovementStep {
  return { kind: 'turn', index, at, fromFacing, toFacing, mpCost: 1 };
}

function checks(
  unit: IUnitGameState,
  terrain: TerrainType,
  movementType = MovementType.Run,
  steps = TURN_AT_B,
) {
  return planVehicleControlChecks({
    grid: grid(B, terrain),
    unitId: 'v1',
    unit,
    movementType,
    steps,
  });
}

describe('vehicle skid and sideslip rolls', () => {
  it('leaves a tired crew to the roll itself, which adds it once', () => {
    const fresh = vehicle(GroundMotionType.TRACKED);
    const tired = {
      ...fresh,
      piloting: 5,
      crewFatigue: { points: 0, round: 14 },
    };
    const modifier = (unit: IUnitGameState) =>
      checks(unit, TerrainType.Pavement)[0].psr.additionalModifier;
    expect(modifier(tired)).toBe(modifier(fresh));
    const state = tired.combatState;
    if (state?.kind !== 'vehicle') throw new Error('a vehicle');
    // A roll that takes no other modifiers adds it here.
    expect(drivingTarget({ unit: tired, vehicle: state.state })).toBe(6);
  });

  it('rolls a running turn on pavement with motive and crew hits added', () => {
    const hurt = vehicle(GroundMotionType.TRACKED, {
      steeringDamage: ['moderate'],
      driverHits: 1,
    });
    const [check] = checks(hurt, TerrainType.Pavement);
    expect(check).toMatchObject({
      kind: 'skid',
      at: B,
      next: C,
      direction: 2,
      hexesBefore: 1,
    });
    // -1 for one hex moved, +2 steering, +2 driver.
    expect(check?.psr.additionalModifier).toBe(3);
  });

  it('rolls on ice at any pace, with the ice modifier', () => {
    const tank = vehicle(GroundMotionType.WHEELED);
    const [check] = checks(tank, TerrainType.Ice, MovementType.Walk);
    expect(check?.kind).toBe('skid');
    expect(check?.psr.additionalModifier).toBe(3);
    expect(checks(tank, TerrainType.Pavement, MovementType.Walk)).toEqual([]);
  });

  it('gives a hovercraft a sideslip roll and no skid on pavement', () => {
    const hover = vehicle(GroundMotionType.HOVER);
    expect(
      checks(hover, TerrainType.Pavement).map((check) => check.kind),
    ).toEqual(['sideslip']);
  });

  it('rolls a sideslip for a flying VTOL only', () => {
    const flying = vehicle(GroundMotionType.VTOL, {}, 2);
    const landed = vehicle(GroundMotionType.VTOL, {}, 0);
    expect(checks(flying, TerrainType.Pavement)).toHaveLength(1);
    expect(checks(landed, TerrainType.Pavement)).toEqual([]);
  });

  it('rolls nothing for a turn that is turned back or ends the move', () => {
    const tank = vehicle(GroundMotionType.TRACKED);
    expect(
      checks(tank, TerrainType.Pavement, MovementType.Run, [
        step(0, A, B),
        turn(1, B, 2, 1),
        turn(2, B, 1, 2),
        step(3, B, C),
      ]),
    ).toEqual([]);
    expect(
      checks(tank, TerrainType.Pavement, MovementType.Run, [
        step(0, A, B),
        turn(1, B, 2, 1),
      ]),
    ).toEqual([]);
  });
});
