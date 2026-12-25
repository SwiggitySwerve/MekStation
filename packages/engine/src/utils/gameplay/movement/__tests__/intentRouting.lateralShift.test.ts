/**
 * Focused regression tests for single-step forward lateral shifts in
 * `intentRouting.ts` (`routeLeg`, `routeLegMemoized`, `routeLegMemoKey`,
 * `reachableEnvelopesByMode`, `placeableWaypointHexes`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292` (`canShift`)
 * - `megamek/src/megamek/common/moves/SideStepStep.java:47-58` (`+0` MA QuadMek, `+1` other legal ground shifters)
 */

import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  MovementType,
  TerrainType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  makeUnitAtOrigin,
  setHex,
  setOccupant,
  terrainStringFromFeatures,
} from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';
import { movementCostContextForCapability } from '@/utils/gameplay/movement/calculations';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import {
  isPlaceableWaypoint,
  placeableWaypointHexes,
  reachableEnvelopesByMode,
  routeLeg,
  routeLegMemoized,
  routeLegMemoKey,
  withSingleStepForwardLateralEnvelopeHexes,
  type IRouteLegRequest,
} from '@/utils/gameplay/movement/intentRouting';
import { lateralShiftUnitContextForUnit } from '@/utils/gameplay/movement/lateralShift';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const NE: IHexCoordinate = { q: 1, r: -1 };
const NW: IHexCoordinate = { q: -1, r: 0 };

const LIGHT_WOODS = terrainStringFromFeatures([
  { type: TerrainType.LightWoods, level: 1 },
]);
const HEAVY_WOODS = terrainStringFromFeatures([
  { type: TerrainType.HeavyWoods, level: 1 },
]);

function quadCap(walkMP: number, runMP: number): IMovementCapability {
  return {
    walkMP,
    runMP,
    jumpMP: 0,
    movementMode: 'walk',
    movementHeatProfile: 'mek',
    mekLegProfile: 'quad',
  };
}

function makeMaQuad(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    ...makeUnitAtOrigin(),
    isQuad: true,
    abilities: ['maneuvering_ace'],
    ...overrides,
  };
}

function lateralRequest(
  grid: IHexGrid,
  unit: IUnitGameState,
  capability: IMovementCapability,
  to: IHexCoordinate,
  overrides: Partial<IRouteLegRequest> = {},
): IRouteLegRequest {
  const mode = overrides.mode ?? MovementType.Walk;
  return {
    unitId: unit.id,
    grid,
    from: { hex: unit.position, facing: unit.facing },
    to,
    mode,
    capability,
    currentHeat: 0,
    consumedMp: 0,
    startsMove: true,
    movementContext: movementCostContextForCapability(mode, capability, {
      pilotAbilities: unit.abilities,
      lateralShiftUnit: lateralShiftUnitContextForUnit(unit, capability),
    }),
    ...overrides,
  };
}

describe('intentRouting single-step forward lateral shift parity (G1)', () => {
  it('routes MA QuadMek exact-MP Clear and Light Woods forward lateral shifts at 0 surcharge, matching commit', () => {
    const clearGrid = createHexGrid({ radius: 3 });
    const maQuad = makeMaQuad();
    const walk1 = quadCap(1, 2);

    const clearNeLeg = routeLeg(lateralRequest(clearGrid, maQuad, walk1, NE));
    const clearNwLeg = routeLeg(lateralRequest(clearGrid, maQuad, walk1, NW));
    expect(clearNeLeg).toMatchObject({
      path: [NE],
      mpCost: 1,
      to: { hex: NE, facingChange: 0 },
    });
    expect(clearNwLeg).toMatchObject({
      path: [NW],
      mpCost: 1,
      to: { hex: NW, facingChange: 0 },
    });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maQuad,
        to: NE,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: walk1,
        path: [ORIGIN, NE],
      }),
    ).toMatchObject({ valid: true, mpCost: 1 });

    // Light Woods (entry 2) fits Walk 2 with 0 surcharge; Heavy Woods (entry 3) requires Run 3.
    const woodsGrid = setHex(
      setHex(createHexGrid({ radius: 3 }), NE, LIGHT_WOODS, 0),
      NW,
      HEAVY_WOODS,
      0,
    );
    const walk2Run3 = quadCap(2, 3);
    expect(
      routeLeg(lateralRequest(woodsGrid, maQuad, walk2Run3, NE)),
    ).toMatchObject({
      path: [NE],
      mpCost: 2,
      to: { hex: NE, facingChange: 0 },
    });
    expect(
      routeLeg(lateralRequest(woodsGrid, maQuad, walk2Run3, NW)),
    ).toBeNull();
    expect(
      routeLeg(
        lateralRequest(woodsGrid, maQuad, walk2Run3, NW, {
          mode: MovementType.Run,
        }),
      ),
    ).toMatchObject({
      path: [NW],
      mpCost: 3,
      to: { hex: NW, facingChange: 0 },
    });
  });

  it('rejects lateral shift for non-MA QuadMek at Walk 1, occupied hex, elevation +3, and vehicle-mode QuadVee', () => {
    const grid = createHexGrid({ radius: 3 });
    const ordinaryQuad = { ...makeUnitAtOrigin(), isQuad: true };
    const walk1 = quadCap(1, 2);

    // Ordinary QuadMek pays +1 surcharge -> 2 MP > Walk 1.
    expect(routeLeg(lateralRequest(grid, ordinaryQuad, walk1, NE))).toBeNull();
    // At Walk 2, ordinary QuadMek routes normally at 2 MP (facingChange 1).
    expect(
      routeLeg(lateralRequest(grid, ordinaryQuad, quadCap(2, 3), NE)),
    ).toMatchObject({
      path: [NE],
      mpCost: 2,
      to: { hex: NE, facingChange: 1 },
    });

    // Occupied or elevation +3 blocks even MA QuadMek.
    const maQuad = makeMaQuad();
    const occupiedGrid = setOccupant(grid, NE, 'enemy-1');
    expect(
      routeLeg(lateralRequest(occupiedGrid, maQuad, walk1, NE)),
    ).toBeNull();
    const cliffGrid = setHex(grid, NE, '', 3);
    expect(routeLeg(lateralRequest(cliffGrid, maQuad, walk1, NE))).toBeNull();

    // Vehicle-mode QuadVee cannot lateral shift (MovePath.java:275-277).
    const veeCap: IMovementCapability = {
      walkMP: 1,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
      unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
    };
    const veeUnit = makeMaQuad({
      unitType: 'QuadVee',
      conversionMode: 'tracked',
    });
    expect(routeLeg(lateralRequest(grid, veeUnit, veeCap, NE))).toBeNull();
  });

  it('includes exact-MP MA QuadMek forward lateral shifts in reachableEnvelopesByMode and placeableWaypointHexes', () => {
    const grid = createHexGrid({ radius: 3 });
    const maQuad = makeMaQuad();
    const walk1 = quadCap(1, 2);

    const byMode = reachableEnvelopesByMode({
      unit: maQuad,
      grid,
      capability: walk1,
      consumedMp: 0,
      affordableBudgets: [
        { mode: MovementType.Walk, budgetMp: 1 },
        { mode: MovementType.Run, budgetMp: 2 },
      ],
    });
    const walkNe = byMode
      .get(MovementType.Walk)
      ?.find((h) => coordToKey(h.hex) === coordToKey(NE));
    expect(walkNe).toMatchObject({ reachable: true, mpCost: 1 });

    const placeableWalkOnly = placeableWaypointHexes({
      unit: maQuad,
      grid,
      capability: walk1,
      consumedMp: 0,
      affordableBudgets: [{ mode: MovementType.Walk, budgetMp: 1 }],
    });
    expect(placeableWalkOnly.has(coordToKey(NE))).toBe(true);
    expect(placeableWalkOnly.has(coordToKey(NW))).toBe(true);

    // Control: ordinary QuadMek at Walk 1 cannot place NE/NW under Walk 1.
    const ordinaryQuad = { ...makeUnitAtOrigin(), isQuad: true };
    expect(
      isPlaceableWaypoint(
        {
          unit: ordinaryQuad,
          grid,
          capability: walk1,
          consumedMp: 0,
          affordableBudgets: [{ mode: MovementType.Walk, budgetMp: 1 }],
        },
        NE,
      ),
    ).toBe(false);
  });

  it('separates routeLegMemoKey across lateralShiftUnit and mekLegProfile changes', () => {
    const grid = createHexGrid({ radius: 3 });
    const walk1 = quadCap(1, 2);
    const cache = new Map();

    const maQuad = makeMaQuad();
    const maBiped = makeMaQuad({ isQuad: false });
    const bipedCap: IMovementCapability = {
      walkMP: 1,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };

    const quadReq = lateralRequest(grid, maQuad, walk1, NE);
    const bipedReq = lateralRequest(grid, maBiped, bipedCap, NE);
    expect(routeLegMemoKey(quadReq)).not.toBe(routeLegMemoKey(bipedReq));

    expect(routeLegMemoized(quadReq, cache)).toMatchObject({ mpCost: 1 });
    expect(routeLegMemoized(bipedReq, cache)).toBeNull();
  });
});

describe('range display of a lateral shift after a fall', () => {
  it('counts the MP the move had used when the unit fell', () => {
    const grid = createHexGrid({ radius: 3 });
    const fallen = (mpSpent: number) =>
      makeMaQuad({ movingOnAfterFall: { mpSpent, hexesMoved: 1 } });
    const shiftTo = (mpSpent: number, capability: IMovementCapability) => {
      const unit = fallen(mpSpent);
      const shown = withSingleStepForwardLateralEnvelopeHexes({
        envelope: [],
        unit,
        mode: MovementType.Walk,
        grid,
        capability,
      }).find(({ hex }) => coordToKey(hex) === coordToKey(NE));
      const order = validateCommittedMovement({
        grid,
        unit,
        to: NE,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability,
        path: [ORIGIN, NE],
      });
      return { shown: shown?.mpCost, accepted: order.valid && order.mpCost };
    };

    expect(shiftTo(2, quadCap(2, 3))).toEqual({
      shown: undefined,
      accepted: false,
    });
    expect(shiftTo(2, quadCap(3, 5))).toEqual({ shown: 3, accepted: 3 });
  });
});
