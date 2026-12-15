/**
 * Focused G3 verification for QuadVee runtime movement heat and fall eligibility
 * across `runtimeCapability.ts`, `terrainPsrTriggers.ts`, and
 * `runtimeConversionMode.ts`.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/units/QuadVee.java:266-273` (`getJumpMP` = 0 in vehicle mode or `convertingNow`)
 * - `megamek/src/megamek/common/units/QuadVee.java:311-343` (`getStandingHeat`/`getWalkHeat`/`getRunHeat`/`getSprintHeat` = 0 iff `CONV_MODE_VEHICLE && !convertingNow`, else Mek heat)
 * - `megamek/src/megamek/common/units/QuadVee.java:382-386` (`setConversionMode` restores `QUAD` in Mek mode, `TRACKED`/`WHEELED` in vehicle mode)
 * - `megamek/src/megamek/common/units/QuadVee.java:401-405` (`canFall`: `(CONV_MODE_MEK && !prone) || (convertingNow && movementPhase && !prone)`)
 * - `megamek/src/megamek/common/units/LandAirMek.java:507-520,1105-1107` (`LandAirMek` AirMek/Fighter heat and `canFall`)
 * - `megamek/src/megamek/common/units/Mek.java:2154-2156` (`Mek.canFall`)
 * - `megamek/src/megamek/common/units/Entity.java:3997-4055,17088-17100` (non-Mek 0 movement heat, `Entity.canFall() == false`)
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { toMovementCapability } from '@/engine/GameEngine.helpers';
import {
  applyInteractiveSessionMovement,
  applyInteractiveSessionRuntimeMovementState,
} from '@/engine/InteractiveSession.actions';
import { hydrateMovementCapabilityFromFullUnit } from '@/simulation/runner/UnitHydrationMovement';
import {
  Facing,
  GameEventType,
  GameSide,
  LockState,
  MovementType,
  PSRTrigger,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRTriggeredPayload,
  type IUnitGameState,
  type MovementConversionMode,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { calculateMovementHeat } from '@/utils/gameplay/movement/modifiers';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import {
  canFall,
  planDisplacementTerrainPSRs,
  planMovementTerrainEffects,
  type TerrainBearingMovementStep,
} from '@/utils/gameplay/movement/terrainPsrTriggers';

const UNITS_ROOT = path.resolve(process.cwd(), 'public/data/units');
const ARION_PATH = 'battlemechs/6-dark-age/experimental/Arion Unknown.json';
const GOLIATH_PATH = 'battlemechs/2-star-league/standard/Goliath GOL-1H.json';
const ATLAS_PATH = 'battlemechs/2-star-league/standard/Atlas AS7-D.json';
const AC2_CARRIER_PATH = 'vehicles/AC-2 Carrier.json';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const NORTH_1: IHexCoordinate = { q: 0, r: -1 };
const NORTH_2: IHexCoordinate = { q: 0, r: -2 };
// Keep the opening and terrain on the same board so the normal deployment
// fits and moving one hex north actually enters the rubble.
const MAP_RADIUS = 6;
const DEPLOY_START: IHexCoordinate = { q: -2, r: 5 };
const DEPLOY_NORTH_1: IHexCoordinate = { q: -2, r: 4 };
const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);

function loadCatalogUnit(relativePath: string): IFullUnit {
  return JSON.parse(
    readFileSync(path.join(UNITS_ROOT, relativePath), 'utf8'),
  ) as IFullUnit;
}

function makeGrid(terrain: Readonly<Record<string, string>> = {}): IHexGrid {
  const base = createHexGrid({ radius: MAP_RADIUS });
  for (const [key, tag] of Object.entries(terrain)) {
    const hex = base.hexes.get(key);
    if (hex) base.hexes.set(key, { ...hex, terrain: tag });
  }
  return base;
}

function makeUnitState(
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id: 'unit-1',
    unitType: 'BattleMech',
    side: GameSide.Player,
    position: ORIGIN,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

function makeInteractiveSession(
  unitId: string,
  fullUnit: IFullUnit,
  options: {
    readonly startingPosition?: IHexCoordinate;
    readonly startingFacing?: Facing;
  } = {},
): {
  readonly session: IGameSession;
  readonly capability: IMovementCapability;
  readonly movementByUnit: ReadonlyMap<string, IMovementCapability>;
} {
  const adapted = adaptUnitFromData(fullUnit, {
    side: GameSide.Player,
    position: options.startingPosition ?? ORIGIN,
    facing: options.startingFacing ?? Facing.North,
  });
  const capability = toMovementCapability(adapted);
  const unitType = Object.values(UnitType).find(
    (type) => type === adapted.unitType,
  );
  if (!unitType) throw Error('Missing catalog unit type for ' + unitId);
  const gameUnit: IGameUnit = {
    id: unitId,
    name: `${fullUnit.chassis} ${fullUnit.model}`,
    side: GameSide.Player,
    unitRef: fullUnit.id,
    unitType,
    tonnage: adapted.tonnage,
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    ...(adapted.isQuad ? { isQuad: true } : {}),
    ...(adapted.isTripod ? { isTripod: true } : {}),
    ...(adapted.vehicleInit ? { vehicleInit: adapted.vehicleInit } : {}),
  };
  let session = createGameSession(
    {
      seed: 42,
      mapRadius: MAP_RADIUS,
      turnLimit: 0,
      victoryConditions: [],
      optionalRules: [],
    },
    [gameUnit],
    { id: `g3-${unitId}` },
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session); // Initiative -> Movement
  return {
    session,
    capability,
    movementByUnit: new Map([[unitId, capability]]),
  };
}

function lastDeclaredMovement(
  session: IGameSession,
): IMovementDeclaredPayload | undefined {
  const event = [...session.events]
    .reverse()
    .find((candidate) => candidate.type === GameEventType.MovementDeclared);
  return event?.payload as IMovementDeclaredPayload | undefined;
}

function psrCodesFromSession(session: IGameSession): readonly string[] {
  return session.events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map((event) => (event.payload as IPSRTriggeredPayload).reasonCode ?? '');
}

describe('G3: QuadVee runtime movement heat and fall eligibility', () => {
  const arionCatalog = loadCatalogUnit(ARION_PATH);
  const arionAdapted = adaptUnitFromData(arionCatalog);
  const arionCompendiumCapability = toMovementCapability(arionAdapted);
  const arionRunnerCapability =
    hydrateMovementCapabilityFromFullUnit(arionCatalog)!;

  it('proves real catalog Arion CompendiumAdapter vs UnitHydrationMovement capability shapes', () => {
    expect(arionCatalog.unitType).toBe('BattleMech');
    expect(arionCompendiumCapability).toMatchObject({
      walkMP: 6,
      runMP: 9,
      jumpMP: 0,
      movementHeatProfile: 'mek',
      unitHeight: 1,
      unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
    });
    expect(arionRunnerCapability).toMatchObject({
      walkMP: 6,
      runMP: 9,
      jumpMP: 0,
      unitHeight: 1,
      unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
    });
    expect(arionRunnerCapability.movementHeatProfile).toBeUndefined();
  });

  it('sets movementHeatProfile="none" and suppresses movement heat in explicit QuadVee vehicle modes when not converting', () => {
    const vehicleCases: readonly {
      readonly conversionMode: MovementConversionMode | number;
      readonly expectedMovementMode: 'tracked' | 'wheeled';
    }[] = [
      { conversionMode: 'tracked', expectedMovementMode: 'tracked' },
      { conversionMode: 'wheeled', expectedMovementMode: 'wheeled' },
      { conversionMode: 'vehicle', expectedMovementMode: 'tracked' },
      { conversionMode: 1, expectedMovementMode: 'tracked' },
    ];

    for (const baseCapability of [
      arionCompendiumCapability,
      arionRunnerCapability,
    ]) {
      for (const { conversionMode, expectedMovementMode } of vehicleCases) {
        const unit = makeUnitState({ conversionMode });
        const resolved = resolveRuntimeMovementCapability(unit, baseCapability);

        expect(resolved).toMatchObject({
          movementMode: expectedMovementMode,
          movementHeatProfile: 'none',
          unitHeight: 0,
          jumpMP: 0,
        });
        // Idempotent when resolved a second time (InteractiveSession + commitValidation).
        expect(resolveRuntimeMovementCapability(unit, resolved)).toBe(resolved);

        for (const movementType of [
          MovementType.Stationary,
          MovementType.Walk,
          MovementType.Run,
          MovementType.Sprint,
          MovementType.Evade,
        ]) {
          expect(
            calculateMovementHeat(movementType, 1, {
              movementMode: resolved?.movementMode,
              movementHeatProfile: resolved?.movementHeatProfile,
            }),
          ).toBe(0);
        }
      }
    }
  });

  it('keeps Mek movement heat while actively converting (QuadVee.java:314-343) on both Compendium and Runner capabilities', () => {
    const convertingCases: readonly {
      readonly conversionMode: MovementConversionMode | number;
      readonly expectedMovementMode: 'tracked' | 'wheeled';
    }[] = [
      { conversionMode: 'tracked', expectedMovementMode: 'tracked' },
      { conversionMode: 'wheeled', expectedMovementMode: 'wheeled' },
      { conversionMode: 'vehicle', expectedMovementMode: 'tracked' },
      { conversionMode: 1, expectedMovementMode: 'tracked' },
    ];

    for (const baseCapability of [
      arionCompendiumCapability,
      arionRunnerCapability,
    ]) {
      for (const { conversionMode, expectedMovementMode } of convertingCases) {
        const convertingUnit = makeUnitState({
          conversionMode,
          pendingConversionStepCount: 1,
          pendingConversionMpCost: 2,
        });
        const resolved = resolveRuntimeMovementCapability(
          convertingUnit,
          baseCapability,
        );

        expect(resolved).toMatchObject({
          movementMode: expectedMovementMode,
          movementHeatProfile: 'mek',
          unitHeight: 0,
          jumpMP: 0,
        });
        expect(resolveRuntimeMovementCapability(convertingUnit, resolved)).toBe(
          resolved,
        );
        expect(
          calculateMovementHeat(MovementType.Walk, 1, {
            movementMode: resolved?.movementMode,
            movementHeatProfile: resolved?.movementHeatProfile,
          }),
        ).toBe(1);
        expect(
          calculateMovementHeat(MovementType.Run, 1, {
            movementMode: resolved?.movementMode,
            movementHeatProfile: resolved?.movementHeatProfile,
          }),
        ).toBe(2);
      }
    }

    // Vehicle -> Mek conversion restores walk/mek heat and suppresses jumpMP while converting (QuadVee.java:268).
    const staticVehicleCapability: IMovementCapability = {
      walkMP: 6,
      runMP: 9,
      jumpMP: 3,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
      unitHeight: 0,
      unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
    };
    const convertingToMek = makeUnitState({
      conversionMode: 'mek',
      pendingConversionStepCount: 1,
      pendingConversionMpCost: 2,
    });
    expect(
      resolveRuntimeMovementCapability(
        convertingToMek,
        staticVehicleCapability,
      ),
    ).toMatchObject({
      movementMode: 'walk',
      movementHeatProfile: 'mek',
      unitHeight: 1,
      jumpMP: 0,
    });

    // Completed Vehicle -> Mek conversion restores walk/mek heat and jumpMP.
    const settledMek = makeUnitState({ conversionMode: 'mek' });
    expect(
      resolveRuntimeMovementCapability(settledMek, staticVehicleCapability),
    ).toMatchObject({
      movementMode: 'walk',
      movementHeatProfile: 'mek',
      unitHeight: 1,
      jumpMP: 3,
    });
  });

  it('suppresses falling PSRs for QuadVee in explicit vehicle mode and preserves them in Mek mode and while converting in Movement phase', () => {
    const stepForward: readonly TerrainBearingMovementStep[] = [
      { kind: 'forward', index: 0, from: ORIGIN, to: NORTH_1 },
    ];
    const skidSteps: readonly TerrainBearingMovementStep[] = [
      { kind: 'forward', index: 0, from: ORIGIN, to: NORTH_1 },
      { kind: 'forward', index: 1, from: NORTH_1, to: NORTH_2 },
      { kind: 'turn', index: 2, at: NORTH_2 },
    ];
    const rubbleGrid = makeGrid({ [coordToKey(NORTH_1)]: 'rubble' });
    const waterGrid = makeGrid({ [coordToKey(NORTH_1)]: WATER_1 });
    const iceGrid = makeGrid({ [coordToKey(NORTH_1)]: 'ice' });
    const skidGrid = makeGrid({ [coordToKey(NORTH_2)]: 'pavement' });

    // 1. Explicit vehicle modes without conversion: cannot fall -> zero rubble/water/ice/skid PSRs.
    for (const [conversionMode, movementMode] of [
      ['tracked', 'tracked'],
      ['wheeled', 'wheeled'],
      ['vehicle', 'tracked'],
      [1, 'tracked'],
    ] as const) {
      const veeUnit = makeUnitState({ conversionMode });
      expect(canFall(veeUnit, { movementMode })).toBe(false);
      if (typeof conversionMode === 'string') {
        expect(canFall(veeUnit)).toBe(false);
      }
      expect(
        planMovementTerrainEffects({
          grid: rubbleGrid,
          unitId: veeUnit.id,
          unit: veeUnit,
          movementType: MovementType.Run,
          movementMode,
          steps: stepForward,
        }),
      ).toEqual([]);
      expect(
        planMovementTerrainEffects({
          grid: waterGrid,
          unitId: veeUnit.id,
          unit: veeUnit,
          movementType: MovementType.Walk,
          movementMode,
          steps: stepForward,
        }),
      ).toEqual([]);
      expect(
        planMovementTerrainEffects({
          grid: iceGrid,
          unitId: veeUnit.id,
          unit: veeUnit,
          movementType: MovementType.Walk,
          movementMode,
          steps: stepForward,
        }),
      ).toEqual([]);
      // Entity.checkSkid (Entity.java:9459-9534) does not gate on canFall():
      // a standing QuadVee running & turning on pavement still takes a skid check.
      expect(
        planMovementTerrainEffects({
          grid: skidGrid,
          unitId: veeUnit.id,
          unit: veeUnit,
          movementType: MovementType.Run,
          movementMode,
          steps: skidSteps,
        }),
      ).toMatchObject([
        { kind: 'psr', psr: { reasonCode: PSRTrigger.Skidding } },
      ]);
      expect(
        planDisplacementTerrainPSRs({
          grid: waterGrid,
          unitId: veeUnit.id,
          unit: veeUnit,
          from: ORIGIN,
          to: NORTH_1,
          movementMode,
        }),
      ).toEqual([]);
    }

    // 2. Converting in progress during Movement phase (QuadVee.java:403-404): can fall unless prone.
    for (const [conversionMode, movementMode] of [
      ['tracked', 'tracked'],
      ['vehicle', 'tracked'],
      [1, 'tracked'],
    ] as const) {
      const convertingUnit = makeUnitState({
        conversionMode,
        pendingConversionStepCount: 1,
        pendingConversionMpCost: 2,
      });
      expect(canFall(convertingUnit, { movementMode })).toBe(true);
      const effects = planMovementTerrainEffects({
        grid: rubbleGrid,
        unitId: convertingUnit.id,
        unit: convertingUnit,
        movementType: MovementType.Run,
        movementMode,
        steps: stepForward,
      });
      expect(effects).toHaveLength(1);
      expect(effects[0]).toMatchObject({
        kind: 'psr',
        psr: { reasonCode: PSRTrigger.EnteringRubble },
      });

      // Prone converting QuadVee still cannot fall (!isProne()).
      expect(
        canFall({ ...convertingUnit, prone: true }, { movementMode }),
      ).toBe(false);

      // Physical-phase displacement (inMovementPhase: false) does not fall in vehicle mode.
      expect(
        planDisplacementTerrainPSRs({
          grid: waterGrid,
          unitId: convertingUnit.id,
          unit: convertingUnit,
          from: ORIGIN,
          to: NORTH_1,
          movementMode,
        }),
      ).toEqual([]);
    }

    // 3. QuadVee in Mek mode (both catalog BattleMech and explicit QuadVee unitType) can fall.
    for (const mekUnit of [
      makeUnitState({ unitType: 'BattleMech' }),
      makeUnitState({ unitType: 'BattleMech', conversionMode: 'mek' }),
      makeUnitState({ unitType: 'BattleMech', conversionMode: 0 }),
      makeUnitState({ unitType: 'QuadVee', conversionMode: 'mek' }),
    ]) {
      expect(canFall(mekUnit)).toBe(true);
      const effects = planMovementTerrainEffects({
        grid: rubbleGrid,
        unitId: mekUnit.id,
        unit: mekUnit,
        movementType: MovementType.Run,
        steps: stepForward,
      });
      expect(effects).toHaveLength(1);
      expect(effects[0]).toMatchObject({
        kind: 'psr',
        psr: { reasonCode: PSRTrigger.EnteringRubble },
      });
    }
    expect(
      canFall(makeUnitState({ unitType: 'QuadVee', conversionMode: 1 })),
    ).toBe(false);
  });

  it('closes InteractiveSession G3 on real catalog Arion without breaking Mek mode or converting heat', () => {
    const rubbleGrid = makeGrid({ [coordToKey(DEPLOY_NORTH_1)]: 'rubble' });

    // A. Real catalog Arion settled in tracked vehicle mode -> 0 heat, 0 rubble PSR.
    const settledSetup = makeInteractiveSession('arion-vee', arionCatalog);
    expect(
      settledSetup.session.currentState.units['arion-vee'].position,
    ).toEqual(DEPLOY_START);
    let settledSession = applyInteractiveSessionRuntimeMovementState({
      session: settledSetup.session,
      unitId: 'arion-vee',
      patch: { source: 'scenario_setup', conversionMode: 'tracked' },
    });
    settledSession = applyInteractiveSessionMovement({
      session: settledSession,
      grid: rubbleGrid,
      movementByUnit: settledSetup.movementByUnit,
      unitId: 'arion-vee',
      to: DEPLOY_NORTH_1,
      facing: Facing.North,
      movementType: MovementType.Run,
    });
    expect(lastDeclaredMovement(settledSession)).toMatchObject({
      mpUsed: 2,
      heatGenerated: 0,
    });
    expect(settledSession.currentState.units['arion-vee'].heat).toBe(0);
    expect(psrCodesFromSession(settledSession)).toEqual([]);

    // B. Real catalog Arion actively converting Mek -> tracked vehicle this turn -> Mek Run heat (+2).
    const convertingSetup = makeInteractiveSession('arion-conv', arionCatalog);
    let convertingSession = applyInteractiveSessionRuntimeMovementState({
      session: convertingSetup.session,
      unitId: 'arion-conv',
      patch: {
        source: 'conversion_action',
        conversionMode: 'tracked',
        conversionStepCount: 1,
        conversionMpCost: 2,
      },
    });
    convertingSession = applyInteractiveSessionMovement({
      session: convertingSession,
      grid: rubbleGrid,
      movementByUnit: convertingSetup.movementByUnit,
      unitId: 'arion-conv',
      to: DEPLOY_NORTH_1,
      facing: Facing.North,
      movementType: MovementType.Run,
    });
    expect(lastDeclaredMovement(convertingSession)).toMatchObject({
      mpUsed: 4,
      heatGenerated: 2,
      conversionStepCount: 1,
      conversionMpCost: 2,
    });
    expect(convertingSession.currentState.units['arion-conv'].heat).toBe(2);

    // C. Real catalog Arion in Mek mode -> Mek Run heat (+2) and EnteringRubble PSR.
    const mekSetup = makeInteractiveSession('arion-mek', arionCatalog);
    const mekSession = applyInteractiveSessionMovement({
      session: mekSetup.session,
      grid: rubbleGrid,
      movementByUnit: mekSetup.movementByUnit,
      unitId: 'arion-mek',
      to: DEPLOY_NORTH_1,
      facing: Facing.North,
      movementType: MovementType.Run,
    });
    expect(lastDeclaredMovement(mekSession)).toMatchObject({
      mpUsed: 2,
      heatGenerated: 2,
    });
    expect(mekSession.currentState.units['arion-mek'].heat).toBe(2);
    expect(psrCodesFromSession(mekSession)).toEqual([
      PSRTrigger.EnteringRubble,
    ]);
  });

  it('avoids broad mode inference for LAM AirMek (conversionMode: 1), ambiguous numeric mode, and tracked non-QuadVee Meks', () => {
    const lamCapability: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 2,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
      unitHeight: 1,
      unitHeightProfile: { kind: 'lam', standingHeight: 1 },
    };
    const lamAirMek = makeUnitState({ conversionMode: 1 });
    expect(
      resolveRuntimeMovementCapability(lamAirMek, lamCapability),
    ).toMatchObject({
      movementMode: 'wige',
      movementHeatProfile: 'airmek',
      unitHeight: 0,
    });
    // Grounded LAM AirMek (LandAirMek.java:1105-1107) can still fall.
    expect(
      canFall(lamAirMek, {
        movementMode: 'wige',
        unitHeightProfile: lamCapability.unitHeightProfile,
      }),
    ).toBe(true);
    // Bare numeric conversionMode: 1 without QuadVee disambiguation does not infer vehicle mode.
    expect(canFall(makeUnitState({ conversionMode: 1 }))).toBe(true);
    // Tracked non-QuadVee IndustrialMech without conversionMode still can fall on non-gyro terrain checks (Mek.java:2154-2156).
    expect(
      canFall(makeUnitState({ unitType: 'IndustrialMech' }), {
        movementMode: 'tracked',
      }),
    ).toBe(true);
  });

  it('preserves ordinary catalog vehicles (AC/2 Carrier) and Mek counterparts (Atlas AS7-D, Goliath GOL-1H)', () => {
    const rubbleGrid = makeGrid({ [coordToKey(DEPLOY_NORTH_1)]: 'rubble' });

    // Ordinary tracked vehicle: AC/2 Carrier -> 0 heat, cannot fall, no rubble PSR.
    const carrier = loadCatalogUnit(AC2_CARRIER_PATH);
    const carrierSetup = makeInteractiveSession('carrier-1', carrier);
    expect(carrierSetup.capability).toMatchObject({
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    });
    const carrierSession = applyInteractiveSessionMovement({
      session: carrierSetup.session,
      grid: rubbleGrid,
      movementByUnit: carrierSetup.movementByUnit,
      unitId: 'carrier-1',
      to: DEPLOY_NORTH_1,
      facing: Facing.North,
      movementType: MovementType.Run,
    });
    expect(lastDeclaredMovement(carrierSession)).toMatchObject({
      heatGenerated: 0,
    });
    expect(carrierSession.currentState.units['carrier-1'].heat).toBe(0);
    expect(psrCodesFromSession(carrierSession)).toEqual([]);

    // Ordinary Mek counterparts: Atlas AS7-D (Biped) and Goliath GOL-1H (QuadMek) -> Mek heat + rubble PSR.
    for (const [unitId, relPath] of [
      ['atlas-1', ATLAS_PATH],
      ['goliath-1', GOLIATH_PATH],
    ] as const) {
      const mek = loadCatalogUnit(relPath);
      const mekSetup = makeInteractiveSession(unitId, mek);
      const mekSession = applyInteractiveSessionMovement({
        session: mekSetup.session,
        grid: rubbleGrid,
        movementByUnit: mekSetup.movementByUnit,
        unitId,
        to: DEPLOY_NORTH_1,
        facing: Facing.North,
        movementType: MovementType.Run,
      });
      expect(lastDeclaredMovement(mekSession)).toMatchObject({
        heatGenerated: 2,
      });
      expect(mekSession.currentState.units[unitId].heat).toBe(2);
      expect(psrCodesFromSession(mekSession)).toEqual([
        PSRTrigger.EnteringRubble,
      ]);
    }
  });
});
