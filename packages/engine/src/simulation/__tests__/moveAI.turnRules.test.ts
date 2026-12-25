/**
 * Unit tests for `MoveAI.movement.ts` (`getValidMoveCandidates`) ground turn
 * rules and standing-up cost behavior.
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
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IUnitPosition,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  validateMovement,
  type IGroundTurnRules,
} from '@/utils/gameplay/movement';

import { MoveAI } from '../ai/MoveAI';
import { getValidMoveCandidates } from '../ai/MoveAI.movement';
import { DEFAULT_BEHAVIOR } from '../ai/types';
import { createMinimalGrid } from '../runner/SimulationRunnerSupport';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const SE1: IHexCoordinate = { q: 1, r: 0 };
const S1_SE: IHexCoordinate = { q: 1, r: 1 };

const TRIPOD_RULES: IGroundTurnRules = {
  turnsAreFree: false,
  onlyFirstOfConsecutiveTurnsCosts: true,
};
const DAMAGED_TRIPOD_RULES: IGroundTurnRules = {
  turnsAreFree: false,
  onlyFirstOfConsecutiveTurnsCosts: false,
};

function positionAtOrigin(facing: Facing = Facing.North): IUnitPosition {
  return {
    unitId: 'ai-unit',
    coord: ORIGIN,
    facing,
    prone: false,
  };
}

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

describe('MoveAI getValidMoveCandidates ground turn rules & standing-up state', () => {
  it('prices BattleArmor free turns (Walk 1: all 6 in-place facings at 0 MP and all 6 adjacent hexes x 6 facings at 1 MP)', () => {
    const grid = createMinimalGrid(3);
    const pos = positionAtOrigin(Facing.North);
    const baCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };

    const moveAI = new MoveAI(DEFAULT_BEHAVIOR);
    const moves = moveAI.getValidMoves(grid, pos, MovementType.Walk, baCap);

    const inPlace = moves.filter(
      (m) => m.destination.q === 0 && m.destination.r === 0,
    );
    expect(inPlace).toHaveLength(6);
    expect(inPlace.every((m) => m.mpCost === 0)).toBe(true);

    const south = moves.filter(
      (m) => m.destination.q === S1.q && m.destination.r === S1.r,
    );
    expect(south).toHaveLength(6);
    expect(south.every((m) => m.mpCost === 1)).toBe(true);

    // Total: 1 origin + 6 adjacent = 7 hexes x 6 facings = 42 candidates, all accepted by validateMovement.
    expect(moves).toHaveLength(42);
    for (const move of moves) {
      expect(
        validateMovement({
          grid,
          position: pos,
          destination: move.destination,
          newFacing: move.facing,
          movementType: MovementType.Walk,
          capability: baCap,
        }),
      ).toMatchObject({ valid: true, mpCost: move.mpCost });
    }
  });

  it('prices intact TripodMek consecutive turns (including turn-aware corridor route) and excludes over-budget damaged tripod moves', () => {
    const clear = createMinimalGrid(3);
    const pos = positionAtOrigin(Facing.North);
    const walk2: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };

    const tripodMoves = getValidMoveCandidates(
      clear,
      pos,
      MovementType.Walk,
      walk2,
      undefined,
      { turnRules: TRIPOD_RULES },
    );
    const inPlaceSouth = tripodMoves.find(
      (m) =>
        m.destination.q === 0 &&
        m.destination.r === 0 &&
        m.facing === Facing.South,
    );
    expect(inPlaceSouth?.mpCost).toBe(1);

    const oneHexSouth = tripodMoves.find(
      (m) =>
        m.destination.q === S1.q &&
        m.destination.r === S1.r &&
        m.facing === Facing.South,
    );
    expect(oneHexSouth?.mpCost).toBe(2);

    // Every candidate matches validateMovement with TRIPOD_RULES.
    for (const move of tripodMoves) {
      expect(
        validateMovement({
          grid: clear,
          position: pos,
          destination: move.destination,
          newFacing: move.facing,
          movementType: MovementType.Walk,
          capability: walk2,
          turnRules: TRIPOD_RULES,
        }),
      ).toMatchObject({ valid: true, mpCost: move.mpCost });
    }

    // Two-corridor grid at Walk 5: intact tripod reaches S(2) facing South via Route S at 5 MP.
    const walk5: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };
    const corridorMoves = getValidMoveCandidates(
      twoCorridorGrid(),
      pos,
      MovementType.Walk,
      walk5,
      undefined,
      { turnRules: TRIPOD_RULES },
    );
    expect(
      corridorMoves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 5 });

    // Damaged-leg tripod (Walk 3): S(1) facing South costs 4 MP > 3 -> excluded.
    const walk3: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
    const damagedMoves = getValidMoveCandidates(
      clear,
      pos,
      MovementType.Walk,
      walk3,
      undefined,
      { turnRules: DAMAGED_TRIPOD_RULES },
    );
    expect(
      damagedMoves.find(
        (m) =>
          m.destination.q === S1.q &&
          m.destination.r === S1.r &&
          m.facing === Facing.South,
      ),
    ).toBeUndefined();
  });

  it('prices startsAfterStanding free turns only before the first hex (including turn-aware corridor) and pays final-facing turns after moving', () => {
    const clear = createMinimalGrid(3);
    const pos = positionAtOrigin(Facing.North);
    const walk3: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };

    const moves = getValidMoveCandidates(
      clear,
      pos,
      MovementType.Walk,
      walk3,
      undefined,
      { startsAfterStanding: true },
    );

    // In-place turn N->S is free (0 MP).
    expect(
      moves.find(
        (m) =>
          m.destination.q === 0 &&
          m.destination.r === 0 &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 0 });

    // S(2) ending South: 0 initial turn + 2 entries = 2 MP.
    expect(
      moves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 2 });

    // S(2) ending Southeast: 0 initial turn + 2 entries + 1 final turn (S->SE) = 3 MP.
    expect(
      moves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.Southeast,
      ),
    ).toMatchObject({ mpCost: 3 });

    // S(2) ending Northeast: 0 initial turn + 2 entries + 2 final turns (S->NE) = 4 MP > Walk 3 -> excluded.
    expect(
      moves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.Northeast,
      ),
    ).toBeUndefined();

    // Two-corridor grid at Walk 4: Route S costs 0 initial turn + 4 hill entry = 4 MP <= Walk 4.
    const walk4: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const corridorMoves = getValidMoveCandidates(
      twoCorridorGrid(),
      pos,
      MovementType.Walk,
      walk4,
      undefined,
      { startsAfterStanding: true },
    );
    expect(
      corridorMoves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 4 });
    // Turning back to North at S(2) costs 4 + 3 = 7 > 4 -> excluded.
    expect(
      corridorMoves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.North,
      ),
    ).toBeUndefined();

    // Every candidate matches validateMovement with startsAfterStanding: true.
    for (const move of moves) {
      expect(
        validateMovement({
          grid: clear,
          position: pos,
          destination: move.destination,
          newFacing: move.facing,
          movementType: MovementType.Walk,
          capability: walk3,
          startsAfterStanding: true,
        }),
      ).toMatchObject({ valid: true, mpCost: move.mpCost });
    }
  });
});

// MoveStep.java:2489-2494.
describe('an artillery platoon with 1 MP, as the computer sees it', () => {
  it('may turn one hexside into the next hex, and no further', () => {
    const artillery: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementMode: 'wheeled',
      pavementRoadBonusProfile: 'tacops_infantry',
    };

    const moves = getValidMoveCandidates(
      createMinimalGrid(3),
      positionAtOrigin(Facing.North),
      MovementType.Walk,
      artillery,
    );

    const hexes = new Set(
      moves
        .map((move) => coordToKey(move.destination))
        .filter((key) => key !== coordToKey(ORIGIN)),
    );
    expect(Array.from(hexes).sort()).toEqual(
      [
        { q: 0, r: -1 },
        { q: 1, r: -1 },
        { q: -1, r: 0 },
      ]
        .map(coordToKey)
        .sort(),
    );
  });
});
