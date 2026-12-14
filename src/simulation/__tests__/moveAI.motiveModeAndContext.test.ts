/**
 * Focused reproduction and regression tests for F7:
 * `MoveAI.movement.ts` (`getValidMoveCandidates`) must use the shared movement
 * owners `movementModeForPath(movementType, capability)` and
 * `movementCostContextForCapability(...)` so non-Mech units (wheeled, tracked,
 * hover, naval, amphibious, infantry) generate candidates matching authoritative
 * `planMovement` / `validateMovement`, while keeping default standing bipeds
 * unchanged.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - Per-motive terrain legality (wheeled/tracked/hover/naval):
 *   `megamek/src/megamek/common/units/Tank.java:780,831-934`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:1745`
 * - Per-motive hex movement cost & hover water exemption:
 *   `megamek/src/megamek/common/Hex.java:677-683`,
 *   `megamek/src/megamek/common/units/Terrain.java:404-465`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:650-655,3410`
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
  planMovement,
  type IMovementCostContext,
} from '@/utils/gameplay/movement';
import { movementCostContextForCapability } from '@/utils/gameplay/movement/costContext';

import { getValidMoveCandidates } from '../ai/MoveAI.movement';
import { createMinimalGrid } from '../runner/SimulationRunnerSupport';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N1: IHexCoordinate = { q: 0, r: -1 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const SE1: IHexCoordinate = { q: 1, r: 0 };
const S1_SE: IHexCoordinate = { q: 1, r: 1 };

function gridWith(
  changes: Readonly<
    Record<string, { readonly terrain?: string; readonly elevation?: number }>
  >,
  radius = 3,
): IHexGrid {
  const base = createMinimalGrid(radius);
  const hexes = new Map(base.hexes);
  for (const [key, patch] of Object.entries(changes)) {
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, ...patch });
  }
  return { ...base, hexes };
}

function posAt(
  coord: IHexCoordinate = ORIGIN,
  facing: Facing = Facing.South,
): IUnitPosition {
  return {
    unitId: 'ai-unit',
    coord,
    facing,
    prone: false,
  };
}

function assertMatchesPlanMovement(
  grid: IHexGrid,
  position: IUnitPosition,
  movementType: MovementType,
  capability: IMovementCapability,
  moves: ReturnType<typeof getValidMoveCandidates>,
  callerContext?: IMovementCostContext,
): void {
  const movementContext = movementCostContextForCapability(
    movementType,
    capability,
    {
      environmentalConditions: callerContext?.environmentalConditions,
      optionalRules: callerContext?.optionalRules,
      pilotAbilities: callerContext?.pilotAbilities,
    },
  );
  for (const move of moves) {
    const planned = planMovement({
      grid,
      position,
      destination: move.destination,
      newFacing: move.facing,
      movementType,
      capability,
      movementContext,
    });
    expect(planned).toMatchObject({
      valid: true,
      mpCost: move.mpCost,
    });
  }
}

describe('F7: MoveAI getValidMoveCandidates uses capability.movementMode and movementCostContextForCapability', () => {
  it('excludes elevation-2 slopes and water for wheeled vehicles and matches planMovement on every candidate', () => {
    const grid = gridWith({
      [coordToKey(S1)]: { terrain: 'clear', elevation: 2 },
      [coordToKey(N1)]: {
        terrain: JSON.stringify([{ type: 'water', level: 1 }]),
        elevation: -1,
      },
    });
    const position = posAt(ORIGIN, Facing.South);
    const wheeledCap: IMovementCapability = {
      walkMP: 3,
      runMP: 5,
      jumpMP: 0,
      movementMode: 'wheeled',
      movementHeatProfile: 'none',
    };

    const moves = getValidMoveCandidates(
      grid,
      position,
      MovementType.Walk,
      wheeledCap,
      { pilotAbilities: undefined },
    );

    // Wheeled cannot climb elevation-2 step (S1, max elevation change 1) or
    // enter water (N1), whereas a BattleMech walk could enter both.
    expect(
      moves.some((m) => m.destination.q === S1.q && m.destination.r === S1.r),
    ).toBe(false);
    expect(
      moves.some((m) => m.destination.q === N1.q && m.destination.r === N1.r),
    ).toBe(false);
    expect(moves.length).toBeGreaterThan(0);

    assertMatchesPlanMovement(
      grid,
      position,
      MovementType.Walk,
      wheeledCap,
      moves,
    );
  });

  it('prices hovercraft water crossing at 1 MP/hex and excludes elevation-2 cliffs', () => {
    const water2 = JSON.stringify([{ type: 'water', level: 2 }]);
    const grid = gridWith({
      [coordToKey(S1)]: { terrain: water2, elevation: 0 },
      [coordToKey(S2)]: { terrain: water2, elevation: 0 },
      [coordToKey(N1)]: { terrain: 'clear', elevation: 2 },
    });
    const position = posAt(ORIGIN, Facing.South);
    const hoverCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'hover',
      movementHeatProfile: 'none',
    };

    const moves = getValidMoveCandidates(
      grid,
      position,
      MovementType.Walk,
      hoverCap,
    );

    // Hover glides over depth-2 water at 1 MP/hex (S2 reached at 2 MP; a Mech
    // would pay water+elevation and never reach it).
    expect(
      moves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 2, heatGenerated: 0 });

    // Hover cannot climb elevation-2 cliff (N1).
    expect(
      moves.some((m) => m.destination.q === N1.q && m.destination.r === N1.r),
    ).toBe(false);

    assertMatchesPlanMovement(
      grid,
      position,
      MovementType.Walk,
      hoverCap,
      moves,
    );
  });

  it('honors capability.waterCapability (fullyAmphibious tracked vehicle entering water) even when caller omits waterCapability', () => {
    const water1 = JSON.stringify([{ type: 'water', level: 1 }]);
    const grid = gridWith({
      [coordToKey(S1)]: { terrain: water1, elevation: -1 },
      [coordToKey(N1)]: { terrain: 'clear', elevation: 2 },
    });
    const position = posAt(ORIGIN, Facing.South);
    const dryTankCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const amphibTankCap: IMovementCapability = {
      ...dryTankCap,
      waterCapability: { fullyAmphibious: true },
    };

    const dryMoves = getValidMoveCandidates(
      grid,
      position,
      MovementType.Walk,
      dryTankCap,
      { pilotAbilities: undefined },
    );
    expect(
      dryMoves.some(
        (m) => m.destination.q === S1.q && m.destination.r === S1.r,
      ),
    ).toBe(false);
    expect(
      dryMoves.some(
        (m) => m.destination.q === N1.q && m.destination.r === N1.r,
      ),
    ).toBe(false);

    const amphibMoves = getValidMoveCandidates(
      grid,
      position,
      MovementType.Walk,
      amphibTankCap,
      { pilotAbilities: undefined },
    );
    // Amphibious tracked enters water at elev -1: 1 (base) + 1 (amphib water) + 2 (tracked elev change 1) = 4 MP.
    expect(
      amphibMoves.find(
        (m) =>
          m.destination.q === S1.q &&
          m.destination.r === S1.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 4 });
    assertMatchesPlanMovement(
      grid,
      position,
      MovementType.Walk,
      amphibTankCap,
      amphibMoves,
    );
  });

  it('restricts naval vessels to water hexes only', () => {
    const water1 = JSON.stringify([{ type: 'water', level: 1 }]);
    const grid = gridWith({
      [coordToKey(ORIGIN)]: { terrain: water1, elevation: -1 },
      [coordToKey(S1)]: { terrain: water1, elevation: -1 },
    });
    const position = posAt(ORIGIN, Facing.South);
    const navalCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'naval',
      movementHeatProfile: 'none',
    };

    const moves = getValidMoveCandidates(
      grid,
      position,
      MovementType.Walk,
      navalCap,
    );

    // Every non-origin destination must be S1 (the only water neighbor).
    const nonOrigin = moves.filter(
      (m) => m.destination.q !== ORIGIN.q || m.destination.r !== ORIGIN.r,
    );
    expect(nonOrigin.length).toBeGreaterThan(0);
    expect(
      nonOrigin.every(
        (m) => m.destination.q === S1.q && m.destination.r === S1.r,
      ),
    ).toBe(true);
    assertMatchesPlanMovement(
      grid,
      position,
      MovementType.Walk,
      navalCap,
      moves,
    );
  });

  it('applies capability.movementTerrainProfile="infantry" woods discount even when movementContext omits it', () => {
    const grid = gridWith({
      [coordToKey(S1)]: { terrain: 'light_woods' },
    });
    const position = posAt(ORIGIN, Facing.South);
    const infantryCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };

    // Infantry pays 1 MP for light woods (2 - 1 infantry woods discount = 1 MP).
    const moves = getValidMoveCandidates(
      grid,
      position,
      MovementType.Walk,
      infantryCap,
      { pilotAbilities: undefined },
    );
    expect(
      moves.find(
        (m) =>
          m.destination.q === S1.q &&
          m.destination.r === S1.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 1 });
    assertMatchesPlanMovement(
      grid,
      position,
      MovementType.Walk,
      infantryCap,
      moves,
    );
  });

  it('finds turn-aware cheaper route for non-Mech motive modes matching planMovement', () => {
    const base = createMinimalGrid(3);
    const hexes = new Map(base.hexes);
    for (const [key, hex] of hexes.entries()) {
      hexes.set(key, { ...hex, terrain: 'clear', elevation: 5 });
    }
    const set = (coord: IHexCoordinate, elevation: number): void => {
      hexes.set(coordToKey(coord), {
        ...hexes.get(coordToKey(coord))!,
        terrain: 'clear',
        elevation,
      });
    };
    set(ORIGIN, 0);
    set(S1, 1); // Tracked climb +1 (3 MP) + drop -1 (3 MP) = 6 entry MP, 0 turns = 6 MP.
    set(S2, 0);
    // Flat detour SE1 -> S1_SE -> S2: 3 entry MP + 4 turns = 7 MP > Walk 6.
    set(SE1, 0);
    set(S1_SE, 0);
    const grid: IHexGrid = { ...base, hexes };

    const position = posAt(ORIGIN, Facing.South);
    const trackedCap: IMovementCapability = {
      walkMP: 6,
      runMP: 9,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };

    const moves = getValidMoveCandidates(
      grid,
      position,
      MovementType.Walk,
      trackedCap,
    );
    const straightS2 = moves.find(
      (m) =>
        m.destination.q === S2.q &&
        m.destination.r === S2.r &&
        m.facing === Facing.South,
    );
    const expected = planMovement({
      grid,
      position,
      destination: S2,
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability: trackedCap,
      movementContext: movementCostContextForCapability(
        MovementType.Walk,
        trackedCap,
      ),
    });
    expect(expected).toMatchObject({ valid: true, mpCost: 6 });
    expect(straightS2).toMatchObject({ mpCost: expected.mpCost });
  });

  it('honors capability.unitHeight for naval bridge clearance even when movementContext omits unitHeight', () => {
    const water1 = JSON.stringify([{ type: 'water', level: 1 }]);
    const waterWithLowBridge = JSON.stringify([
      { type: 'water', level: 1 },
      { type: 'bridge', level: 2 },
    ]);
    const grid = gridWith({
      [coordToKey(ORIGIN)]: { terrain: water1, elevation: 0 },
      [coordToKey(S1)]: { terrain: waterWithLowBridge, elevation: 0 },
    });
    const position = posAt(ORIGIN, Facing.South);
    const lowVessel: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'naval',
      movementHeatProfile: 'none',
      unitHeight: 1,
    };
    const tallVessel: IMovementCapability = {
      ...lowVessel,
      unitHeight: 2,
    };

    const lowMoves = getValidMoveCandidates(
      grid,
      position,
      MovementType.Walk,
      lowVessel,
    );
    expect(
      lowMoves.some(
        (m) => m.destination.q === S1.q && m.destination.r === S1.r,
      ),
    ).toBe(true);
    assertMatchesPlanMovement(
      grid,
      position,
      MovementType.Walk,
      lowVessel,
      lowMoves,
    );

    const tallMoves = getValidMoveCandidates(
      grid,
      position,
      MovementType.Walk,
      tallVessel,
    );
    expect(
      tallMoves.some(
        (m) => m.destination.q === S1.q && m.destination.r === S1.r,
      ),
    ).toBe(false);
    assertMatchesPlanMovement(
      grid,
      position,
      MovementType.Walk,
      tallVessel,
      tallMoves,
    );
  });
});
