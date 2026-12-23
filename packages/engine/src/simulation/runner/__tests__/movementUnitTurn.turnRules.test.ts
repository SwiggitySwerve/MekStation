/**
 * Unit tests for `runMovementUnitTurn` ground turn rules and hull-down exit
 * standing-up cost behavior.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - Free turns (BA / non-artillery infantry) & `hasJustStood`: `TurnStep.java:76-79`
 * - Tripod consecutive turns: `TurnStep.java:90-96`, `Mek.java:1397-1404`
 * - Standing up sets `hasJustStood`, cleared on moving step:
 *   `GetUpStep.java:63`, `MoveStep.java:575,1002`
 */

import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  GameEventType,
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { createMinimalGrid } from '../SimulationRunnerSupport';
import {
  expectSingleMovementInvalid,
  runScriptedMove,
} from './movementPhase.behavior.test-helpers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const SE1: IHexCoordinate = { q: 1, r: 0 };
const S1_SE: IHexCoordinate = { q: 1, r: 1 };

function twoCorridorGrid(): IHexGrid {
  const base = createMinimalGrid(4);
  const hexes = new Map(base.hexes);
  for (const [key, hex] of hexes.entries()) {
    hexes.set(key, { ...hex, terrain: '', elevation: 5 });
  }
  const open = (coord: IHexCoordinate, elevation: number): void => {
    const key = coordToKey(coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, terrain: '', elevation });
  };
  open(ORIGIN, 0);
  open(S2, 0);
  open(S1, 1);
  open(SE1, 0);
  open(S1_SE, 0);
  return { ...base, hexes };
}

describe('runMovementUnitTurn ground turn rules & standing-up costs', () => {
  it('accepts BattleArmor free turns (Walk 1, 1 hex South ending SE) at 1 MP', () => {
    const grid = createMinimalGrid(4);
    const baCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };

    const { events } = runScriptedMove(
      grid,
      S1,
      { facing: Facing.North, secondaryFacing: Facing.North },
      {
        movementType: MovementType.Walk,
        facing: Facing.Southeast,
        capability: baCap,
      },
    );

    const declared = events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(declared).toBeDefined();
    expect(declared?.payload as IMovementDeclaredPayload).toMatchObject({
      mpUsed: 1,
      facing: Facing.Southeast,
    });
  });

  it('prices intact TripodMek consecutive turns (Walk 2 = 2 MP; corridor Walk 5 = 5 MP) and rejects damaged-leg tripod (4 MP > Walk 3)', () => {
    const clear = createMinimalGrid(4);
    const walk2: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };

    const intact = runScriptedMove(
      clear,
      S1,
      { facing: Facing.North, secondaryFacing: Facing.North, isTripod: true },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: walk2,
      },
    );
    const declared = intact.events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(declared?.payload as IMovementDeclaredPayload).toMatchObject({
      mpUsed: 2,
    });

    // Two-corridor grid: intact tripod pays 4 entry + 1 turn = 5 MP <= Walk 5.
    const walk5: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };
    const corridor = runScriptedMove(
      twoCorridorGrid(),
      S2,
      { facing: Facing.North, secondaryFacing: Facing.North, isTripod: true },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: walk5,
      },
    );
    const corridorDeclared = corridor.events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(corridorDeclared?.payload as IMovementDeclaredPayload).toMatchObject(
      { mpUsed: 5 },
    );

    // Damaged-leg tripod pays 3 turns + 1 entry = 4 MP > Walk 3.
    const walk3: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
    const damaged = runScriptedMove(
      clear,
      S1,
      {
        facing: Facing.North,
        secondaryFacing: Facing.North,
        isTripod: true,
        destroyedLocations: ['center_leg'],
      },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: walk3,
      },
    );
    expectSingleMovementInvalid(damaged.events, 'InsufficientMP');
    expect((damaged.events[0].payload as IMovementInvalidPayload).mpCost).toBe(
      4,
    );
  });

  it('charges Mek hull-down exit standing cost (2 MP) and grants free initial turns only before the first hex', () => {
    const clear = createMinimalGrid(4);
    const walk3: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
    const walk4: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    // Hull-down Mek (Walk 3), SE(1) facing SE: 2 exit + 0 free initial turn + 1 entry = 3 MP.
    const legal = runScriptedMove(
      clear,
      SE1,
      { facing: Facing.North, secondaryFacing: Facing.North, hullDown: true },
      {
        movementType: MovementType.Walk,
        facing: Facing.Southeast,
        capability: walk3,
      },
    );
    const legalDeclared = legal.events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(legalDeclared?.payload as IMovementDeclaredPayload).toMatchObject({
      mpUsed: 3,
    });

    // Hull-down Mek (Walk 3), S(2) facing South: 2 exit + 0 turn + 2 entries = 4 MP > Walk 3 -> rejected!
    const overBudget = runScriptedMove(
      clear,
      S2,
      { facing: Facing.North, secondaryFacing: Facing.North, hullDown: true },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: walk3,
      },
    );
    expectSingleMovementInvalid(overBudget.events, 'InsufficientMP');
    expect(
      (overBudget.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(4);

    // Hull-down Mek (Walk 4), S(2) ending Southeast: 2 exit + 0 initial + 2 entries + 1 final turn = 5 MP > Walk 4.
    const finalTurnPaid = runScriptedMove(
      clear,
      S2,
      { facing: Facing.North, secondaryFacing: Facing.North, hullDown: true },
      {
        movementType: MovementType.Walk,
        facing: Facing.Southeast,
        capability: walk4,
      },
    );
    expectSingleMovementInvalid(finalTurnPaid.events, 'InsufficientMP');
    expect(
      (finalTurnPaid.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(5);

    // Tracked vehicle hull-down (Walk 2): exit is 0 (no GET_UP), turns are NOT free -> 2 turns + 1 entry = 3 MP > 2.
    const tankWalk2: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const tankRejected = runScriptedMove(
      clear,
      SE1,
      { facing: Facing.North, secondaryFacing: Facing.North, hullDown: true },
      {
        movementType: MovementType.Walk,
        facing: Facing.Southeast,
        capability: tankWalk2,
      },
    );
    expectSingleMovementInvalid(tankRejected.events, 'InsufficientMP');
    expect(
      (tankRejected.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(3);
  });
});
