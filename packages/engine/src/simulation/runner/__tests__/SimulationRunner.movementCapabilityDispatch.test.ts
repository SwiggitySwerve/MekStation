/**
 * Focused test-first proof for `SimulationRunner.run()` top-level movement
 * capability dispatch (`SimulationRunner.ts:296-309` -> `runMovementPhase`).
 *
 * Verifies real `SimulationRunner.run()` dispatch for:
 * 1. Catalog explicit Goliath GOL-1H (Quad, 4/6/0, `standUpCapability: quad`)
 * 2. Catalog explicit Arion Unknown (QuadVee, 6/9/0, Mek mode and explicit
 *    `conversionMode: 'tracked'` vehicle mode)
 * 3. Catalog non-Mek tracked vehicle AC/2 Carrier (3/5/0, `movementMode: 'tracked'`,
 *    `movementHeatProfile: 'none'`)
 * 4. Catalog BattleMech Atlas AS7-D (3/5/0, rejects fake legacy 4-hex Walk)
 * 5. Unhydrated synthetic fixture (preserves `{ walkMP: 4, runMP: 6, jumpMP: 0 }`)
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`config/reference-policy/derivation.json:12`):
 * - `megamek/src/megamek/common/units/QuadMek.java:61,318-320`
 * - `megamek/src/megamek/common/units/QuadVee.java:58-63,170-179,266-273,322-343,435-440`
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292`
 * - `megamek/src/megamek/common/units/Entity.java:3933-3938,3997-3999,4053-4055` (non-Mek movement heat = 0)
 * - `megamek/src/megamek/common/units/Mek.java:1742-1745,1791-1794,2036` (Mek movement heat overrides)
 * - `megamek/src/megamek/common/units/Tank.java:387-388,1570-1575` (tracked vehicle cruise/flank MP)
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IMovementEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IAIPlayer } from '@/simulation/ai/IAIPlayer';
import type { IAIUnitState } from '@/simulation/ai/types';
import type { ISimulationConfig } from '@/simulation/core/types';

import {
  type Facing,
  GameEventType,
  GameSide,
  MovementType,
  type IHexCoordinate,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import { hexNeighbor } from '@/utils/gameplay/hexMath';

import type { IRunnerHydratedUnitData } from '../SimulationRunner.nativeUnits';

import { SimulationRunner } from '../SimulationRunner';

const UNITS_ROOT = path.resolve(process.cwd(), 'public/data/units');

function loadCatalogJson(relativePath: string): IFullUnit {
  return JSON.parse(
    readFileSync(path.join(UNITS_ROOT, relativePath), 'utf8'),
  ) as IFullUnit;
}

const ATLAS_PATH = 'battlemechs/2-star-league/standard/Atlas AS7-D.json';
const GOLIATH_PATH = 'battlemechs/2-star-league/standard/Goliath GOL-1H.json';
const ARION_PATH = 'battlemechs/6-dark-age/experimental/Arion Unknown.json';
const AC2_CARRIER_PATH = 'vehicles/AC-2 Carrier.json';

function stepStraight(
  start: IHexCoordinate,
  facing: Facing,
  steps: number,
): IHexCoordinate {
  let coord = start;
  for (let i = 0; i < steps; i++) {
    coord = hexNeighbor(coord, facing);
  }
  return coord;
}

function makeHydration(
  fullUnit: IFullUnit,
): ReadonlyMap<string, IRunnerHydratedUnitData> {
  return new Map([
    [
      'player-1',
      {
        runnerUnitId: 'player-1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        fullUnit,
        gunnery: 4,
        piloting: 5,
      },
    ],
  ]);
}

function runSingleTurnMove(options: {
  readonly hydration?: ReadonlyMap<string, IRunnerHydratedUnitData>;
  readonly mapRadius?: number;
  readonly chooseMove: (
    unit: IAIUnitState,
    capability: IMovementCapability,
  ) => IMovementEvent;
}): {
  readonly capturedCapabilities: readonly IMovementCapability[];
  readonly turn1Declared: readonly IMovementDeclaredPayload[];
  readonly turn1Invalid: readonly IMovementInvalidPayload[];
} {
  const capturedCapabilities: IMovementCapability[] = [];
  const aiPlayer = {
    evaluateRetreat: () => null,
    playMovementPhase: (
      unit: IAIUnitState,
      _grid: unknown,
      capability: IMovementCapability,
    ) => {
      capturedCapabilities.push(capability);
      return options.chooseMove(unit, capability);
    },
    playAttackPhase: () => null,
    playPhysicalAttackPhase: () => null,
  } as unknown as IAIPlayer;

  const config: ISimulationConfig = {
    seed: 17,
    mapRadius: options.mapRadius ?? 8,
    turnLimit: 1,
    unitCount: { player: 1, opponent: 0 },
  };
  const runner = new SimulationRunner(
    config.seed,
    undefined,
    undefined,
    () => aiPlayer,
    undefined,
    options.hydration,
  );
  const result = runner.run(config);

  const turn1Declared = result.events
    .filter(
      (event) =>
        event.turn === 1 && event.type === GameEventType.MovementDeclared,
    )
    .map((event) => event.payload as IMovementDeclaredPayload);
  const turn1Invalid = result.events
    .filter(
      (event) =>
        event.turn === 1 && event.type === GameEventType.MovementInvalid,
    )
    .map((event) => event.payload as IMovementInvalidPayload);

  return { capturedCapabilities, turn1Declared, turn1Invalid };
}

describe('SimulationRunner top-level runMovementPhase capability dispatch', () => {
  it('passes hydrated Quad movement capability (standUpCapability) for catalog Goliath GOL-1H', () => {
    const goliath = loadCatalogJson(GOLIATH_PATH);
    const { capturedCapabilities, turn1Declared, turn1Invalid } =
      runSingleTurnMove({
        hydration: makeHydration(goliath),
        chooseMove: (unit) => ({
          type: GameEventType.MovementDeclared,
          payload: {
            unitId: unit.unitId,
            from: unit.position,
            to: hexNeighbor(unit.position, ((unit.facing + 1) % 6) as Facing),
            facing: unit.facing,
            movementType: MovementType.Walk,
            mpUsed: 2,
            heatGenerated: 1,
          },
        }),
      });

    expect(capturedCapabilities).toEqual([
      {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        movementHeatProfile: 'mek',
        unitHeight: 1,
        standUpCapability: { standUpLegProfile: 'quad' },
      },
    ]);
    expect(turn1Invalid).toHaveLength(0);
    expect(turn1Declared).toHaveLength(1);
    expect(turn1Declared[0].mpUsed).toBe(2);
    expect(turn1Declared[0].heatGenerated).toBe(1);
    expect(turn1Declared[0].steps?.map((s) => s.kind)).toEqual(['lateral']);
  });

  it('passes hydrated QuadVee movement capability for catalog Arion in Mek mode (6/9 MP and ordinary lateral shift)', () => {
    const arion = loadCatalogJson(ARION_PATH);

    // 5-hex Walk exceeds fake legacy 4 MP default, legal under Arion's 6 walkMP.
    const fiveHexWalk = runSingleTurnMove({
      hydration: makeHydration(arion),
      chooseMove: (unit) => ({
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: unit.unitId,
          from: unit.position,
          to: stepStraight(unit.position, unit.facing, 5),
          facing: unit.facing,
          movementType: MovementType.Walk,
          mpUsed: 5,
          heatGenerated: 1,
        },
      }),
    });

    expect(fiveHexWalk.capturedCapabilities).toEqual([
      {
        walkMP: 6,
        runMP: 9,
        movementHeatProfile: 'mek',
        jumpMP: 0,
        unitHeight: 1,
        unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
        standUpCapability: { standUpLegProfile: 'quad' },
      },
    ]);
    expect(fiveHexWalk.turn1Invalid).toHaveLength(0);
    expect(fiveHexWalk.turn1Declared).toHaveLength(1);
    expect(fiveHexWalk.turn1Declared[0].mpUsed).toBe(5);
    expect(fiveHexWalk.turn1Declared[0].heatGenerated).toBe(1);

    // Four legs shift sideways without an ability.
    const ordinaryLateral = runSingleTurnMove({
      hydration: makeHydration(arion),
      chooseMove: (unit) => ({
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: unit.unitId,
          from: unit.position,
          to: hexNeighbor(unit.position, ((unit.facing + 1) % 6) as Facing),
          facing: unit.facing,
          movementType: MovementType.Walk,
          mpUsed: 2,
          heatGenerated: 1,
        },
      }),
    });

    expect(ordinaryLateral.turn1Invalid).toHaveLength(0);
    expect(ordinaryLateral.turn1Declared).toHaveLength(1);
    expect(ordinaryLateral.turn1Declared[0].mpUsed).toBe(2);
    expect(ordinaryLateral.turn1Declared[0].steps?.map((s) => s.kind)).toEqual([
      'lateral',
    ]);
  });

  it('passes hydrated QuadVee vehicle-mode capability for explicit tracked Arion (blocks MA lateral shift, zero heat)', () => {
    const arion = loadCatalogJson(ARION_PATH);
    const trackedArion = {
      ...arion,
      conversionMode: 'tracked',
      abilities: ['maneuvering_ace'],
    } as unknown as IFullUnit;

    const { capturedCapabilities, turn1Declared, turn1Invalid } =
      runSingleTurnMove({
        hydration: makeHydration(trackedArion),
        chooseMove: (unit) => ({
          type: GameEventType.MovementDeclared,
          payload: {
            unitId: unit.unitId,
            from: unit.position,
            to: hexNeighbor(unit.position, ((unit.facing + 1) % 6) as Facing),
            facing: unit.facing,
            movementType: MovementType.Walk,
            mpUsed: 3,
            heatGenerated: 0,
          },
        }),
      });

    expect(capturedCapabilities).toEqual([
      {
        walkMP: 6,
        runMP: 9,
        movementHeatProfile: 'none',
        movementMode: 'tracked',
        jumpMP: 0,
        unitHeight: 0,
        unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
        standUpCapability: { standUpLegProfile: 'quad' },
        sprintMP: 9,
        legDamageWalkMP: 0,
        waterCapability: { sealedDrive: true },
      },
    ]);
    expect(turn1Invalid).toHaveLength(0);
    expect(turn1Declared).toHaveLength(1);
    expect(turn1Declared[0].mpUsed).toBe(3);
    expect(turn1Declared[0].heatGenerated).toBe(0);
    expect(turn1Declared[0].steps?.map((s) => s.kind)).not.toContain('lateral');
  });

  it('passes hydrated native tracked-vehicle capability for catalog AC/2 Carrier (3/5 MP, zero movement heat)', () => {
    const carrier = loadCatalogJson(AC2_CARRIER_PATH);

    // 2-hex Walk succeeds with tracked movementMode and zero movement heat.
    const twoHexWalk = runSingleTurnMove({
      hydration: makeHydration(carrier),
      chooseMove: (unit) => ({
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: unit.unitId,
          from: unit.position,
          to: stepStraight(unit.position, unit.facing, 2),
          facing: unit.facing,
          movementType: MovementType.Walk,
          mpUsed: 2,
          heatGenerated: 0,
        },
      }),
    });

    expect(twoHexWalk.capturedCapabilities).toHaveLength(1);
    expect(twoHexWalk.capturedCapabilities[0]).toMatchObject({
      walkMP: 3,
      runMP: 5,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    });
    expect(twoHexWalk.turn1Invalid).toHaveLength(0);
    expect(twoHexWalk.turn1Declared).toHaveLength(1);
    expect(twoHexWalk.turn1Declared[0].mpUsed).toBe(2);
    expect(twoHexWalk.turn1Declared[0].heatGenerated).toBe(0);

    // 4-hex Walk exceeds AC/2 Carrier's real cruiseMP 3 (would erroneously pass under fake 4 MP default).
    const fourHexWalk = runSingleTurnMove({
      hydration: makeHydration(carrier),
      chooseMove: (unit) => ({
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: unit.unitId,
          from: unit.position,
          to: stepStraight(unit.position, unit.facing, 4),
          facing: unit.facing,
          movementType: MovementType.Walk,
          mpUsed: 4,
          heatGenerated: 0,
        },
      }),
    });

    expect(fourHexWalk.turn1Declared).toHaveLength(0);
    expect(fourHexWalk.turn1Invalid).toHaveLength(1);
    expect(fourHexWalk.turn1Invalid[0].mpCost).toBe(4);
    expect(fourHexWalk.turn1Invalid[0].details).toMatch(
      /max range for walk is 3/i,
    );
  });

  it('passes hydrated BattleMech capability for catalog Atlas AS7-D (3/5/0 MP, rejects fake legacy 4-hex Walk)', () => {
    const atlas = loadCatalogJson(ATLAS_PATH);

    const threeHexWalk = runSingleTurnMove({
      hydration: makeHydration(atlas),
      chooseMove: (unit) => ({
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: unit.unitId,
          from: unit.position,
          to: stepStraight(unit.position, unit.facing, 3),
          facing: unit.facing,
          movementType: MovementType.Walk,
          mpUsed: 3,
          heatGenerated: 1,
        },
      }),
    });

    expect(threeHexWalk.capturedCapabilities).toEqual([
      {
        walkMP: 3,
        runMP: 5,
        jumpMP: 0,
        movementHeatProfile: 'mek',
        unitHeight: 1,
      },
    ]);
    expect(threeHexWalk.turn1Invalid).toHaveLength(0);
    expect(threeHexWalk.turn1Declared).toHaveLength(1);
    expect(threeHexWalk.turn1Declared[0].mpUsed).toBe(3);
    expect(threeHexWalk.turn1Declared[0].heatGenerated).toBe(1);

    const fourHexWalk = runSingleTurnMove({
      hydration: makeHydration(atlas),
      chooseMove: (unit) => ({
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: unit.unitId,
          from: unit.position,
          to: stepStraight(unit.position, unit.facing, 4),
          facing: unit.facing,
          movementType: MovementType.Walk,
          mpUsed: 4,
          heatGenerated: 1,
        },
      }),
    });

    expect(fourHexWalk.turn1Declared).toHaveLength(0);
    expect(fourHexWalk.turn1Invalid).toHaveLength(1);
    expect(fourHexWalk.turn1Invalid[0].mpCost).toBe(4);
    expect(fourHexWalk.turn1Invalid[0].details).toMatch(
      /max range for walk is 3/i,
    );
  });

  it('preserves the legacy { walkMP: 4, runMP: 6, jumpMP: 0 } fallback for unhydrated synthetic fixtures', () => {
    const { capturedCapabilities, turn1Declared, turn1Invalid } =
      runSingleTurnMove({
        hydration: undefined,
        chooseMove: (unit) => ({
          type: GameEventType.MovementDeclared,
          payload: {
            unitId: unit.unitId,
            from: unit.position,
            to: stepStraight(unit.position, unit.facing, 4),
            facing: unit.facing,
            movementType: MovementType.Walk,
            mpUsed: 4,
            heatGenerated: 1,
          },
        }),
      });

    expect(capturedCapabilities).toEqual([{ walkMP: 4, runMP: 6, jumpMP: 0 }]);
    expect(turn1Invalid).toHaveLength(0);
    expect(turn1Declared).toHaveLength(1);
    expect(turn1Declared[0].mpUsed).toBe(4);
    expect(turn1Declared[0].heatGenerated).toBe(1);
  });
});
