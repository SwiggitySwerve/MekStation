/**
 * Focused verification of runner `queueMovementDamagePSRs` capability and
 * `convertingNow` handoff in `movementDamagePsr.ts` and `movementCommit.ts`.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/units/QuadVee.java:58,62-63,349-354,401-405`
 *   (`CONV_MODE_VEHICLE = 1`; `hasHipCrit()` suppressed and `canFall()` false
 *   in settled vehicle mode, active while `convertingNow` in Movement phase)
 * - `megamek/src/megamek/common/units/QuadMek.java:265-268`
 *   (`locationIsLeg` includes front limbs `LOC_RIGHT_ARM` and `LOC_LEFT_ARM`)
 * - `megamek/src/megamek/common/units/Mek.java:1377-1379,1410-1433`
 *   (Biped legs exclude arms; `legHasHipCrit` ignores destroyed/bad legs)
 * - `megamek/src/megamek/common/units/TripodMek.java:101-103`
 *   (Tripod legs are left, right, and center leg only; never arms)
 * - `megamek/src/megamek/common/units/LandAirMek.java:78-80,1105-1107`
 *   (`CONV_MODE_AIR_MEK = 1` can fall when grounded; `CONV_MODE_FIGHTER = 2` cannot)
 * - `megamek/src/megamek/common/rules/totalwarfare/TWRulesPSR.java:62-75`,
 *   `megamek/src/megamek/common/units/Entity.java:9138-9148,17088-17100`,
 *   `megamek/src/megamek/server/totalWarfare/MovePathHandler.java:1282-1286`
 *   (running-with-damage PSR gates on `canFall()` and `gyroDamage > 0 || hasHipCrit()`)
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { runnerConstruction } from '@/simulation/runner/SimulationRunner.nativeUnits';
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
  type CombatLocation,
  type IComponentDamageState,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type IMovementCapability,
  type IPSRTriggeredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import { createDefaultComponentDamage } from '@/utils/gameplay/gameSessionPSRResolution';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { commitValidatedMovement } from '../phases/movementCommit';
import { queueMovementDamagePSRs } from '../phases/movementDamagePsr';
import { createMinimalUnitState } from '../SimulationRunnerSupport';

const UNITS_ROOT = path.resolve(process.cwd(), 'public/data/units');
const ARION_PATH = 'battlemechs/6-dark-age/experimental/Arion Unknown.json';
const GOLIATH_PATH = 'battlemechs/2-star-league/standard/Goliath GOL-1H.json';
const ATLAS_PATH = 'battlemechs/2-star-league/standard/Atlas AS7-D.json';
const ARES_PATH = 'battlemechs/6-dark-age/experimental/Ares ARS-V1 Zeus.json';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const NORTH_1: IHexCoordinate = { q: 0, r: -1 };
const RUN_STEPS = [{ kind: 'forward', index: 0 }] as const;

function loadCatalogUnit(relativePath: string): IFullUnit {
  return JSON.parse(
    readFileSync(path.join(UNITS_ROOT, relativePath), 'utf8'),
  ) as IFullUnit;
}

function makeDamage(options: {
  readonly gyroHits?: number;
  readonly hipLocation?: CombatLocation;
}): IComponentDamageState {
  return {
    ...createDefaultComponentDamage(),
    gyroHits: options.gyroHits ?? 0,
    ...(options.hipLocation
      ? {
          actuatorsByLocation: {
            [options.hipLocation]: { [ActuatorType.HIP]: true },
          },
        }
      : {}),
  };
}

function makeRunnerState(unitId: string, unit: IUnitGameState): IGameState {
  return {
    gameId: 'runner-damage-psr-handoff',
    turn: 2,
    phase: GamePhase.Movement,
    units: { [unitId]: unit },
  } as unknown as IGameState;
}

function makeCatalogRunnerUnit(
  unitId: string,
  catalog: IFullUnit,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  const hydrated = runnerConstruction({
    runnerUnitId: unitId,
    side: GameSide.Player,
    position: ORIGIN,
    fullUnit: catalog,
    aiWeapons: [],
    gunnery: 4,
    piloting: 5,
  }).state;
  return {
    ...hydrated,
    facing: Facing.North,
    ...overrides,
  };
}

function triggeredPsrCodes(events: readonly IGameEvent[]): PSRTrigger[] {
  return events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map((event) => (event.payload as IPSRTriggeredPayload).reasonCode)
    .filter((code): code is PSRTrigger => code !== undefined);
}

function runCommit(options: {
  readonly unitId: string;
  readonly unit: IUnitGameState;
  readonly capability: IMovementCapability;
  readonly movementType?: MovementType;
}): {
  readonly nextState: IGameState;
  readonly events: readonly IGameEvent[];
  readonly psrCodes: readonly PSRTrigger[];
} {
  const grid = createHexGrid({ radius: 4 });
  const state = makeRunnerState(options.unitId, options.unit);
  const events: IGameEvent[] = [];
  const nextState = commitValidatedMovement({
    currentState: state,
    events,
    gameId: state.gameId,
    grid,
    unitId: options.unitId,
    unit: options.unit,
    payload: {
      unitId: options.unitId,
      from: ORIGIN,
      to: NORTH_1,
      facing: Facing.North,
      movementType: options.movementType ?? MovementType.Run,
      mpUsed: 3,
      heatGenerated: 2,
    },
    validationCapability: options.capability,
    mpCost: 3,
    heatGenerated: 2,
    path: [ORIGIN, NORTH_1],
    d6Roller: () => 4,
  });
  return { nextState, events, psrCodes: triggeredPsrCodes(events) };
}

describe('runner queueMovementDamagePSRs capability & convertingNow handoff', () => {
  const arionCatalog = loadCatalogUnit(ARION_PATH);
  const goliathCatalog = loadCatalogUnit(GOLIATH_PATH);
  const atlasCatalog = loadCatalogUnit(ATLAS_PATH);
  const aresCatalog = loadCatalogUnit(ARES_PATH);

  const arionCapability = toMovementCapability(adaptUnitFromData(arionCatalog));
  const goliathCapability = toMovementCapability(
    adaptUnitFromData(goliathCatalog),
  );
  const atlasCapability = toMovementCapability(adaptUnitFromData(atlasCatalog));
  const aresCapability = toMovementCapability(adaptUnitFromData(aresCatalog));

  describe('direct queueMovementDamagePSRs adapter forwarding', () => {
    it('forwards unitHeightProfile and convertingNow for numeric QuadVee mode 1 (settled vs converting)', () => {
      const settledUnit = makeCatalogRunnerUnit('arion-1', arionCatalog, {
        conversionMode: 1,
        componentDamage: makeDamage({ hipLocation: 'left_arm' }),
      });
      const state = makeRunnerState('arion-1', settledUnit);

      // Settled numeric 1 with QuadVee profile suppresses hip and gyro PSRs.
      const settledGyroState = makeRunnerState(
        'arion-1',
        makeCatalogRunnerUnit('arion-1', arionCatalog, {
          conversionMode: 1,
          componentDamage: makeDamage({ gyroHits: 1 }),
        }),
      );
      const settledGyroEvents: IGameEvent[] = [];
      queueMovementDamagePSRs({
        currentState: settledGyroState,
        events: settledGyroEvents,
        gameId: settledGyroState.gameId,
        unitId: 'arion-1',
        movementType: MovementType.Run,
        unitHeightProfile: arionCapability.unitHeightProfile,
        steps: RUN_STEPS,
      });
      expect(triggeredPsrCodes(settledGyroEvents)).toEqual([]);

      const settledEvents: IGameEvent[] = [];
      const settledNext = queueMovementDamagePSRs({
        currentState: state,
        events: settledEvents,
        gameId: state.gameId,
        unitId: 'arion-1',
        movementType: MovementType.Run,
        unitHeightProfile: arionCapability.unitHeightProfile,
        steps: RUN_STEPS,
      });
      expect(triggeredPsrCodes(settledEvents)).toEqual([]);
      expect(settledNext.units['arion-1'].pendingPSRs ?? []).toEqual([]);

      // Explicit convertingNow: true restores fall & front-leg hip eligibility
      // even when pendingConversion* is absent on post-declare unit state.
      const convertingEvents: IGameEvent[] = [];
      const convertingNext = queueMovementDamagePSRs({
        currentState: state,
        events: convertingEvents,
        gameId: state.gameId,
        unitId: 'arion-1',
        movementType: MovementType.Run,
        unitHeightProfile: arionCapability.unitHeightProfile,
        convertingNow: true,
        steps: RUN_STEPS,
      });
      expect(triggeredPsrCodes(convertingEvents)).toEqual([
        PSRTrigger.RunningDamagedHip,
      ]);
      expect(
        convertingNext.units['arion-1'].pendingPSRs?.map(
          (psr) => psr.reasonCode,
        ),
      ).toEqual([PSRTrigger.RunningDamagedHip]);
    });

    it('forwards movementMode so numeric conversionMode 1 with tracked movementMode suppresses settled QuadVee PSRs', () => {
      const unit: IUnitGameState = {
        ...createMinimalUnitState('qv-mode', GameSide.Player, ORIGIN),
        unitType: 'BattleMech',
        conversionMode: 1,
        componentDamage: makeDamage({ gyroHits: 1 }),
      };
      const state = makeRunnerState('qv-mode', unit);
      const events: IGameEvent[] = [];

      queueMovementDamagePSRs({
        currentState: state,
        events,
        gameId: state.gameId,
        unitId: 'qv-mode',
        movementType: MovementType.Run,
        movementMode: 'tracked',
        steps: RUN_STEPS,
      });

      expect(triggeredPsrCodes(events)).toEqual([]);
    });

    it.each([
      {
        label: 'mekLegProfile: quad',
        extra: { mekLegProfile: 'quad' as const },
      },
      {
        label: 'standUpLegProfile: quad',
        extra: { standUpLegProfile: 'quad' as const },
      },
    ])(
      'forwards verified Quad front-leg profile ($label) when unit.isQuad is omitted',
      ({ extra }) => {
        const unit: IUnitGameState = {
          ...createMinimalUnitState('quad-cap', GameSide.Player, ORIGIN),
          unitType: 'BattleMech',
          componentDamage: makeDamage({ hipLocation: 'right_arm' }),
        };
        const state = makeRunnerState('quad-cap', unit);
        const events: IGameEvent[] = [];

        queueMovementDamagePSRs({
          currentState: state,
          events,
          gameId: state.gameId,
          unitId: 'quad-cap',
          movementType: MovementType.Run,
          ...extra,
          steps: RUN_STEPS,
        });

        expect(triggeredPsrCodes(events)).toEqual([
          PSRTrigger.RunningDamagedHip,
        ]);
      },
    );
  });

  describe('commitValidatedMovement handoff (catalog QuadVee, QuadMek, Biped, Tripod, LAM)', () => {
    it.each([
      {
        label: 'gyro hit in settled numeric vehicle mode 1',
        damage: makeDamage({ gyroHits: 1 }),
      },
      {
        label: 'rear-leg hip crit in settled numeric vehicle mode 1',
        damage: makeDamage({ hipLocation: 'left_leg' }),
      },
      {
        label: 'front-leg hip crit in settled numeric vehicle mode 1',
        damage: makeDamage({ hipLocation: 'left_arm' }),
      },
    ])(
      'suppresses running-damage PSR for settled catalog Arion ($label)',
      ({ damage }) => {
        const arion = makeCatalogRunnerUnit('arion-settled', arionCatalog, {
          conversionMode: 1,
          componentDamage: damage,
        });
        expect('isQuad' in arion).toBe(false);

        const result = runCommit({
          unitId: 'arion-settled',
          unit: arion,
          capability: arionCapability,
        });

        expect(result.psrCodes).toEqual([]);
        expect(
          result.nextState.units['arion-settled'].pendingPSRs ?? [],
        ).toEqual([]);
      },
    );

    it.each(['left_arm', 'right_arm'] as const)(
      'rolls RunningDamagedHip for catalog Arion in Mek mode with intact front-leg (%s) hip crit and skips if destroyed',
      (frontLeg) => {
        const intact = makeCatalogRunnerUnit('arion-mek', arionCatalog, {
          componentDamage: makeDamage({ hipLocation: frontLeg }),
        });
        expect('isQuad' in intact).toBe(false);

        const intactResult = runCommit({
          unitId: 'arion-mek',
          unit: intact,
          capability: arionCapability,
        });
        expect(intactResult.psrCodes).toEqual([PSRTrigger.RunningDamagedHip]);

        const destroyed = makeCatalogRunnerUnit('arion-mek-bad', arionCatalog, {
          componentDamage: makeDamage({ hipLocation: frontLeg }),
          destroyedLocations: [frontLeg],
        });
        const destroyedResult = runCommit({
          unitId: 'arion-mek-bad',
          unit: destroyed,
          capability: arionCapability,
        });
        expect(destroyedResult.psrCodes).toEqual([]);
      },
    );

    it.each([1, 'tracked'] as const)(
      'rolls front-leg RunningDamagedHip while converting Mek -> Vehicle (%s) and still clears pending reserves afterward',
      (conversionMode) => {
        const converting = makeCatalogRunnerUnit('arion-conv', arionCatalog, {
          conversionMode,
          pendingConversionStepCount: 1,
          pendingConversionMpCost: 2,
          componentDamage: makeDamage({ hipLocation: 'left_arm' }),
        });

        const result = runCommit({
          unitId: 'arion-conv',
          unit: converting,
          capability: arionCapability,
        });

        expect(result.psrCodes).toEqual([PSRTrigger.RunningDamagedHip]);
        expect(
          result.nextState.units['arion-conv'].pendingConversionStepCount,
        ).toBeUndefined();
        expect(
          result.nextState.units['arion-conv'].pendingConversionMpCost,
        ).toBeUndefined();
      },
    );

    it('keeps prone converting Arion exempt from running-damage PSR (QuadVee.java:403-404)', () => {
      const proneConverting = makeCatalogRunnerUnit(
        'arion-prone',
        arionCatalog,
        {
          prone: true,
          conversionMode: 1,
          pendingConversionStepCount: 1,
          pendingConversionMpCost: 2,
          componentDamage: makeDamage({ gyroHits: 1, hipLocation: 'left_arm' }),
        },
      );

      const result = runCommit({
        unitId: 'arion-prone',
        unit: proneConverting,
        capability: arionCapability,
      });

      expect(result.psrCodes).toEqual([]);
    });

    it('forwards verified Quad leg profiles from capability for synthetic QuadMeks without unit.isQuad, and honors Goliath + isQuad: false', () => {
      const syntheticQuad: IUnitGameState = {
        ...createMinimalUnitState('syn-quad', GameSide.Player, ORIGIN),
        unitType: 'BattleMech',
        componentDamage: makeDamage({ hipLocation: 'left_arm' }),
      };

      const viaStandUp = runCommit({
        unitId: 'syn-quad',
        unit: syntheticQuad,
        capability: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          standUpCapability: { standUpLegProfile: 'quad' },
        },
      });
      expect(viaStandUp.psrCodes).toEqual([PSRTrigger.RunningDamagedHip]);

      const viaMekLegProfile = runCommit({
        unitId: 'syn-quad',
        unit: syntheticQuad,
        capability: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          mekLegProfile: 'quad',
        },
      });
      expect(viaMekLegProfile.psrCodes).toEqual([PSRTrigger.RunningDamagedHip]);

      // Explicit isQuad: false overrides capability profile.
      const explicitlyNotQuad = runCommit({
        unitId: 'syn-quad',
        unit: { ...syntheticQuad, isQuad: false },
        capability: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          mekLegProfile: 'quad',
          standUpCapability: { standUpLegProfile: 'quad' },
        },
      });
      expect(explicitlyNotQuad.psrCodes).toEqual([]);

      // Real catalog Goliath GOL-1H intact vs destroyed front leg.
      const goliathIntact = makeCatalogRunnerUnit('goliath-1', goliathCatalog, {
        componentDamage: makeDamage({ hipLocation: 'right_arm' }),
      });
      expect(
        runCommit({
          unitId: 'goliath-1',
          unit: goliathIntact,
          capability: goliathCapability,
        }).psrCodes,
      ).toEqual([PSRTrigger.RunningDamagedHip]);

      const goliathDestroyed = makeCatalogRunnerUnit(
        'goliath-2',
        goliathCatalog,
        {
          componentDamage: makeDamage({ hipLocation: 'right_arm' }),
          destroyedLocations: ['right_arm'],
        },
      );
      expect(
        runCommit({
          unitId: 'goliath-2',
          unit: goliathDestroyed,
          capability: goliathCapability,
        }).psrCodes,
      ).toEqual([]);
    });

    it('never treats Biped Atlas or Tripod Ares arm hip crits as Quad front legs while keeping Ares center_leg', () => {
      const atlasArmHip = makeCatalogRunnerUnit('atlas-1', atlasCatalog, {
        componentDamage: makeDamage({ hipLocation: 'left_arm' }),
      });
      expect(
        runCommit({
          unitId: 'atlas-1',
          unit: atlasArmHip,
          capability: atlasCapability,
        }).psrCodes,
      ).toEqual([]);

      const aresArmHip = makeCatalogRunnerUnit('ares-1', aresCatalog, {
        componentDamage: makeDamage({ hipLocation: 'right_arm' }),
      });
      expect(
        runCommit({
          unitId: 'ares-1',
          unit: aresArmHip,
          capability: aresCapability,
        }).psrCodes,
      ).toEqual([]);

      const aresCenterHip = makeCatalogRunnerUnit('ares-2', aresCatalog, {
        componentDamage: makeDamage({ hipLocation: 'center_leg' }),
      });
      expect(
        runCommit({
          unitId: 'ares-2',
          unit: aresCenterHip,
          capability: aresCapability,
        }).psrCodes,
      ).toEqual([PSRTrigger.RunningDamagedHip]);
    });

    it('disambiguates LAM numeric conversionMode 1 (AirMek falls) vs 2 (Fighter cannot fall)', () => {
      const lamCapability: IMovementCapability = {
        walkMP: 6,
        runMP: 9,
        jumpMP: 3,
        movementMode: 'walk',
        movementHeatProfile: 'mek',
        unitHeightProfile: { kind: 'lam', standingHeight: 2 },
      };

      const airMek: IUnitGameState = {
        ...createMinimalUnitState('lam-airmek', GameSide.Player, ORIGIN),
        unitType: 'BattleMech',
        conversionMode: 1,
        componentDamage: makeDamage({ gyroHits: 1 }),
      };
      expect(
        runCommit({
          unitId: 'lam-airmek',
          unit: airMek,
          capability: lamCapability,
        }).psrCodes,
      ).toEqual([PSRTrigger.RunningDamagedGyro]);

      const fighter: IUnitGameState = {
        ...createMinimalUnitState('lam-fighter', GameSide.Player, ORIGIN),
        unitType: 'BattleMech',
        conversionMode: 2,
        componentDamage: makeDamage({ gyroHits: 1 }),
      };
      expect(
        runCommit({
          unitId: 'lam-fighter',
          unit: fighter,
          capability: lamCapability,
        }).psrCodes,
      ).toEqual([]);
    });
  });
});
