/**
 * Focused tests for G9 post-stand lateral decomposition in
 * `eventPathDecomposition.ts`:
 * - Distinguishes `startedProne: true` (emits `standUp` step 0 and prices
 *   total `mpUsed = standUp.mpCost + lateralCost`) from `startsAfterStanding: true`
 *   with pre-subtracted reserve costs via `resolveDecompositionMpUsedForLateralShift`
 *   (the `gameSessionMovementTerrain.ts` and `movementCommit.ts` caller contract).
 * - Preserves `standUp` step, 0-based contiguous step indexes, terrain entry,
 *   exact MP conservation, ordinary post-stand turn tie semantics (`1 < 1`
 *   false), and established chassis-fact legality via existing pure owners.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`
 * - `megamek/src/megamek/common/moves/MoveStep.java:575,1002,2433-2447,3180-3182`
 * - `megamek/src/megamek/common/moves/TurnStep.java:76-96`
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292`
 * - `megamek/src/megamek/common/moves/LateralStep.java:50-66`
 * - `megamek/src/megamek/common/moves/SideStepStep.java:47-58`
 */

import { describe, expect, it } from '@jest/globals';

import {
  AXIAL_DIRECTION_DELTAS,
  Facing,
  MovementType,
  PSRTrigger,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  assertMovementStepConservation,
  decomposeMovementSteps,
  resolveDecompositionMpUsedForLateralShift,
} from '@/utils/gameplay/movement/eventPathDecomposition';
import { planRunningWithDamagePSR } from '@/utils/gameplay/movement/runningDamagePsr';
import { planMovementTerrainEffects } from '@/utils/gameplay/movement/terrainPsrTriggers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N1: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.North].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.North].r,
};
const LATERAL_RIGHT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Northeast].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Northeast].r,
};
const LATERAL_LEFT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Northwest].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Northwest].r,
};
const REAR_RIGHT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Southeast].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Southeast].r,
};
const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);

function makeGrid(
  terrain: Readonly<Record<string, string>> = {},
  elevations: Readonly<Record<string, number>> = {},
): IHexGrid {
  const base = createHexGrid({ radius: 4 });
  const hexes = new Map<string, IHex>(base.hexes);
  for (const [key, tag] of Object.entries(terrain)) {
    const hex = hexes.get(key);
    if (hex) hexes.set(key, { ...hex, terrain: tag });
  }
  for (const [key, elevation] of Object.entries(elevations)) {
    const hex = hexes.get(key);
    if (hex) hexes.set(key, { ...hex, elevation });
  }
  return { ...base, hexes };
}

const QUAD_CAP: IMovementCapability = {
  walkMP: 4,
  runMP: 6,
  jumpMP: 0,
  mekLegProfile: 'quad',
};

const BIPED_CAP: IMovementCapability = {
  walkMP: 4,
  runMP: 6,
  jumpMP: 0,
};

describe('eventPathDecomposition post-stand lateral decomposition (G9)', () => {
  it('decomposes startedProne MA QuadMek forward lateral shifts into [standUp(0), lateral(1)] with exact MP conservation across directions and facings', () => {
    const clearGrid = makeGrid();

    // Front-right Clear Walk: 2 (standUp) + 1 (Clear lateral, +0 surcharge) = 3 MP.
    const right = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(right).toEqual({
      steps: [
        {
          kind: 'standUp',
          index: 0,
          at: ORIGIN,
          mpCost: 2,
          psrTriggered: true,
        },
        {
          kind: 'lateral',
          index: 1,
          direction: 'right',
          from: ORIGIN,
          to: LATERAL_RIGHT,
          mpCost: 1,
          terrainEntered: TerrainType.Clear,
        },
      ],
      hexesMoved: 1,
      straightHexes: 1,
      turningMpCost: 2,
      netDisplacement: 1,
    });
    assertMovementStepConservation(right, 3);

    // Front-left Clear Walk: 2 (standUp) + 1 (Clear lateral) = 3 MP.
    const left = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_LEFT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_LEFT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(left.steps).toEqual([
      {
        kind: 'standUp',
        index: 0,
        at: ORIGIN,
        mpCost: 2,
        psrTriggered: true,
      },
      {
        kind: 'lateral',
        index: 1,
        direction: 'left',
        from: ORIGIN,
        to: LATERAL_LEFT,
        mpCost: 1,
        terrainEntered: TerrainType.Clear,
      },
    ]);
    expect(left.turningMpCost).toBe(2);
    assertMovementStepConservation(left, 3);

    // Non-North facing (Southeast -> front-right is South delta) with explicit
    // lateralShiftUnit.isQuad chassis fact (no mekLegProfile on raw capability).
    const southTarget: IHexCoordinate = {
      q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.South].q,
      r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.South].r,
    };
    const southFacing = decomposeMovementSteps({
      from: ORIGIN,
      to: southTarget,
      fromFacing: Facing.Southeast,
      toFacing: Facing.Southeast,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, southTarget],
      grid: clearGrid,
      startedProne: true,
      movementCapability: BIPED_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
        lateralShiftUnit: { isQuad: true },
      },
    });
    expect(
      southFacing.steps.map((s) => ({ kind: s.kind, index: s.index })),
    ).toEqual([
      { kind: 'standUp', index: 0 },
      { kind: 'lateral', index: 1 },
    ]);
    expect(southFacing.steps[1]).toMatchObject({
      direction: 'right',
      mpCost: 1,
    });
    assertMovementStepConservation(southFacing, 3);

    // Grid omitted still conserves 2 (standUp) + 1 (lateral) = 3 MP.
    const noGrid = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(noGrid.steps).toEqual([
      {
        kind: 'standUp',
        index: 0,
        at: ORIGIN,
        mpCost: 2,
        psrTriggered: true,
      },
      {
        kind: 'lateral',
        index: 1,
        direction: 'right',
        from: ORIGIN,
        to: LATERAL_RIGHT,
        mpCost: 1,
        terrainEntered: 'unknown',
      },
    ]);
    assertMovementStepConservation(noGrid, 3);
  });

  it('prices terrain/elevation accurately on startedProne MA QuadMek lateral shifts and avoids phantom Skidding / double Ice PSRs', () => {
    // 1. Light Woods Walk: 2 (standUp) + 2 (Light Woods entry) = 4 MP.
    const woodsGrid = makeGrid({
      [coordToKey(LATERAL_RIGHT)]: TerrainType.LightWoods,
    });
    const woods = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 4,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: woodsGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(woods.steps).toEqual([
      expect.objectContaining({ kind: 'standUp', index: 0, mpCost: 2 }),
      expect.objectContaining({
        kind: 'lateral',
        index: 1,
        mpCost: 2,
        terrainEntered: TerrainType.LightWoods,
      }),
    ]);
    expect(woods.turningMpCost).toBe(2);
    assertMovementStepConservation(woods, 4);

    // 2. +1 Elevation Clear Walk: 2 (standUp) + 2 (1 clear + 1 elevation) = 4 MP.
    const hillGrid = makeGrid({}, { [coordToKey(LATERAL_RIGHT)]: 1 });
    const hill = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 4,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: hillGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(hill.steps).toEqual([
      expect.objectContaining({ kind: 'standUp', index: 0, mpCost: 2 }),
      expect.objectContaining({ kind: 'lateral', index: 1, mpCost: 2 }),
    ]);
    assertMovementStepConservation(hill, 4);

    // 3. Pavement Run: 2 (standUp) + 1 (Pavement) = 3 MP -> 0 Skidding PSRs.
    const pavementGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement,
    });
    const pavementRun = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Run,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: pavementGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Run,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(pavementRun.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'lateral',
    ]);
    expect(
      planMovementTerrainEffects({
        grid: pavementGrid,
        unitId: 'q1',
        unit: { unitType: 'BattleMech' },
        movementType: MovementType.Run,
        steps: pavementRun.steps,
      }),
    ).toEqual([]);

    // 4. Ice Walk: 2 (standUp) + 2 (Ice) = 4 MP -> single MovingOnIce @ movement-step:1.
    const iceGrid = makeGrid({
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Ice,
    });
    const iceWalk = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 4,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: iceGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(iceWalk.steps.map((s) => s.kind)).toEqual(['standUp', 'lateral']);
    expect(
      planMovementTerrainEffects({
        grid: iceGrid,
        unitId: 'q1',
        unit: { unitType: 'BattleMech' },
        movementType: MovementType.Walk,
        steps: iceWalk.steps,
      }),
    ).toEqual([
      {
        kind: 'psr',
        psr: expect.objectContaining({
          reasonCode: PSRTrigger.MovingOnIce,
          triggerSource: 'movement-step:1',
        }),
      },
    ]);

    // 5. Depth-1 Water Run from Pavement with damaged gyro:
    //    2 (standUp) + 2 (Water-1 step-1 entry) = 4 MP -> RunningDamagedGyro + EnteringWater @ movement-step:1, 0 Skidding.
    const waterGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: WATER_1,
    });
    const waterRun = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Run,
      mpUsed: 4,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: waterGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Run,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(waterRun.steps.map((s) => s.kind)).toEqual(['standUp', 'lateral']);
    expect(
      planRunningWithDamagePSR({
        unitId: 'q1',
        unit: {
          unitType: 'BattleMech',
          componentDamage: {
            gyroHits: 1,
            engineHits: 0,
            sensorHits: 0,
            lifeSupport: 0,
            cockpitHit: false,
            actuators: {},
            weaponsDestroyed: [],
            heatSinksDestroyed: 0,
            jumpJetsDestroyed: 0,
          },
        },
        movementType: MovementType.Run,
        steps: waterRun.steps,
      }),
    ).toMatchObject({
      reasonCode: PSRTrigger.RunningDamagedGyro,
      triggerSource: 'movement-step:1',
    });
    expect(
      planMovementTerrainEffects({
        grid: waterGrid,
        unitId: 'q1',
        unit: { unitType: 'BattleMech' },
        movementType: MovementType.Run,
        steps: waterRun.steps,
      }),
    ).toEqual([
      {
        kind: 'psr',
        psr: expect.objectContaining({
          reasonCode: PSRTrigger.EnteringWater,
          triggerSource: 'movement-step:1',
        }),
      },
    ]);
  });

  it('distinguishes startedProne total MP from startsAfterStanding pre-excluded reserve costs without matching underpaid or overpaid MP', () => {
    const clearGrid = makeGrid();

    // (a) startsAfterStanding caller (gameSessionMovementTerrain / movementCommit)
    //     already subtracts reservedCost (2) via resolveDecompositionMpUsedForLateralShift:
    //     mpUsed 3 -> 1, emits [lateral(0)] with turningMpCost 0.
    const adjustedMp = resolveDecompositionMpUsedForLateralShift({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      movementCapability: QUAD_CAP,
      startsAfterStanding: true,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
      reservedCost: 2,
    });
    expect(adjustedMp).toBe(1);
    const afterStandExcluded = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: adjustedMp,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startsAfterStanding: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(afterStandExcluded.steps).toEqual([
      expect.objectContaining({ kind: 'lateral', index: 0, mpCost: 1 }),
    ]);
    expect(afterStandExcluded.turningMpCost).toBe(0);
    assertMovementStepConservation(afterStandExcluded, 1);

    // (b) startedProne: true with mpUsed: 1 (underpaid / already-excluded reserve)
    //     does NOT emit [standUp(2), lateral(1)]; falls back preserving standUp(0) and 0-based indexes.
    const underpaid = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 1,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(underpaid.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'turn',
      'forward',
      'turn',
    ]);
    expect(underpaid.steps.map((s) => s.index)).toEqual([0, 1, 2, 3]);

    // (c) startedProne: true with mpUsed: 4 on Clear (normal turn-forward-turn cost
    //     2 + 0 + 1 + 1 = 4) does NOT misclassify as lateral.
    const normalTurnPrice = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 4,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(normalTurnPrice.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'turn',
      'forward',
      'turn',
    ]);
    expect(normalTurnPrice.turningMpCost).toBe(3);
    assertMovementStepConservation(normalTurnPrice, 4);
  });

  it('preserves ordinary post-stand turn tie semantics and chassis legality guards without inferring unestablished chassis facts', () => {
    const clearGrid = makeGrid();

    // (a) Ordinary (non-MA) QuadMek post-stand: lateral surcharge (+1) ties normal turning (0 + 1 = 1).
    const nonMaQuad = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 4,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: [],
      },
    });
    expect(nonMaQuad.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'turn',
      'forward',
      'turn',
    ]);
    expect(nonMaQuad.turningMpCost).toBe(3);
    assertMovementStepConservation(nonMaQuad, 4);

    // (b) MA BipedMek post-stand: lateral surcharge (+1) ties normal turning (0 + 1 = 1).
    const maBiped = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 4,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: BIPED_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(maBiped.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'turn',
      'forward',
      'turn',
    ]);
    expect(maBiped.turningMpCost).toBe(3);

    // (c) Intact TripodMek with MA post-stand: lateral surcharge (+1) ties normal turning (0 + 1 = 1).
    const maTripod = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 4,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: BIPED_CAP,
      turnRules: {
        turnsAreFree: false,
        onlyFirstOfConsecutiveTurnsCosts: true,
      },
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
        lateralShiftUnit: { isTripod: true, hasBadTripodLeg: false },
      },
    });
    expect(maTripod.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'turn',
      'forward',
      'turn',
    ]);

    // (d) Unestablished chassis (no movementContext, no mekLegProfile) never infers post-stand lateral.
    for (const mpUsed of [3, 4]) {
      const unknownChassis = decomposeMovementSteps({
        from: ORIGIN,
        to: LATERAL_RIGHT,
        fromFacing: Facing.North,
        toFacing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed,
        path: [ORIGIN, LATERAL_RIGHT],
        grid: clearGrid,
        startedProne: true,
        movementContext: {},
      });
      expect(unknownChassis.steps.map((s) => s.kind)).toEqual([
        'standUp',
        'turn',
        'forward',
        'turn',
      ]);
    }

    // (e) QuadVee vehicle mode and converting QuadVee with MA are blocked; Mek-mode QuadVee + MA is allowed.
    const quadVeeCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      unitHeightProfile: {
        kind: 'quadvee',
        standingHeight: 1,
      },
    };
    const quadVeeMek = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: quadVeeCap,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
        lateralShiftUnit: { isQuad: true },
      },
    });
    expect(quadVeeMek.steps.map((s) => s.kind)).toEqual(['standUp', 'lateral']);

    const quadVeeVehicle = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: quadVeeCap,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
        lateralShiftUnit: { isQuad: true, isQuadVeeVehicleMode: true },
      },
    });
    expect(quadVeeVehicle.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'turn',
      'forward',
      'turn',
    ]);

    const quadVeeConverting = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: quadVeeCap,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
        lateralShiftUnit: { isQuad: true, isQuadVeeConverting: true },
      },
    });
    expect(quadVeeConverting.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'turn',
      'forward',
      'turn',
    ]);

    // (f) Free-turning unit, backward lateral hex, multi-hex path, and facing change stay non-lateral.
    const freeTurns = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: { ...QUAD_CAP, turnsAreFree: true },
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(freeTurns.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'turn',
      'forward',
      'turn',
    ]);

    const backwardLateral = decomposeMovementSteps({
      from: ORIGIN,
      to: REAR_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, REAR_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(backwardLateral.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'turn',
      'turn',
      'forward',
      'turn',
      'turn',
    ]);

    const multiHexPath = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, N1, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(multiHexPath.steps.some((s) => s.kind === 'lateral')).toBe(false);

    const changedFacing = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.Northeast,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startedProne: true,
      movementCapability: QUAD_CAP,
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(changedFacing.steps.map((s) => s.kind)).toEqual([
      'standUp',
      'turn',
      'forward',
    ]);
  });
});
