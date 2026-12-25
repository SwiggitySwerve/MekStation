/**
 * Focused G9(a, b) verification for Mek chassis/token PSR eligibility and
 * running-with-damage hip/conversion checks across `terrainPsrTriggers.ts`,
 * `runningDamagePsr.ts`, and `gameSessionMovementTerrain.ts`.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/units/Mek.java:1377-1379,1410-1433,2154-2156`
 *   (`locationIsLeg`, `hasHipCrit`, `legHasHipCrit`, `canFall`)
 * - `megamek/src/megamek/common/units/QuadMek.java:265-268`
 *   (`locationIsLeg` includes front legs `LOC_LEFT_ARM` / `LOC_RIGHT_ARM`)
 * - `megamek/src/megamek/common/units/TripodMek.java:101-103`
 *   (`locationIsLeg` is `LOC_LEFT_LEG | LOC_RIGHT_LEG | LOC_CENTER_LEG`)
 * - `megamek/src/megamek/common/units/QuadVee.java:58,349-354,401-405`
 *   (`QuadVee extends QuadMek`; `hasHipCrit` false in settled vehicle mode;
 *   `canFall` false in vehicle mode unless `convertingNow` in Movement phase)
 * - `megamek/src/megamek/common/units/LandAirMek.java:1105-1107`
 *   (`canFall` false in `CONV_MODE_FIGHTER` or airborne)
 * - `megamek/src/megamek/common/units/Entity.java:9138-9148,9459-9534,17088-17100`
 *   (`checkRunningWithDamage`, `checkSkid`, default non-Mek `canFall() == false`)
 * - `megamek/src/megamek/common/rules/totalwarfare/TWRulesPSR.java:62-75`
 *   (`checkRunningWithDamage`)
 * - `megamek/src/megamek/server/totalWarfare/MovePathHandler.java:1282-1286`
 *   (`checkRunningWithDamage` gated by `entity.canFall()`)
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  Facing,
  GameEventType,
  GameSide,
  LockState,
  MovementType,
  PSRTrigger,
  type IComponentDamageState,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IPSRTriggeredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { buildInteractiveMovementTerrainEvents } from '@/utils/gameplay/gameSessionMovementTerrain';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  hasHipCrit,
  planRunningWithDamagePSR,
  type IRunningDamageMover,
  type RunningDamageStep,
} from '@/utils/gameplay/movement/runningDamagePsr';
import {
  canFall,
  planDisplacementTerrainPSRs,
  planMovementTerrainEffects,
  type TerrainBearingMovementStep,
} from '@/utils/gameplay/movement/terrainPsrTriggers';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

const UNITS_ROOT = path.resolve(process.cwd(), 'public/data/units');
const ARION_PATH = 'battlemechs/6-dark-age/experimental/Arion Unknown.json';
const GOLIATH_PATH = 'battlemechs/2-star-league/standard/Goliath GOL-1H.json';
const ATLAS_PATH = 'battlemechs/2-star-league/standard/Atlas AS7-D.json';
const AC2_CARRIER_PATH = 'vehicles/AC-2 Carrier.json';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const NORTH_1: IHexCoordinate = { q: 0, r: -1 };
const NORTH_2: IHexCoordinate = { q: 0, r: -2 };
const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);
const HEAVY_BUILDING = JSON.stringify([
  { type: TerrainType.Building, level: 2, constructionFactor: 40 },
]);

const RUN_STEPS: readonly RunningDamageStep[] = [
  { kind: 'forward', index: 0 },
  { kind: 'forward', index: 1 },
];

const NO_DAMAGE: IComponentDamageState = {
  engineHits: 0,
  gyroHits: 0,
  sensorHits: 0,
  lifeSupport: 0,
  cockpitHit: false,
  actuators: {},
  weaponsDestroyed: [],
  heatSinksDestroyed: 0,
  jumpJetsDestroyed: 0,
};

function makeDamage(
  overrides: Partial<IComponentDamageState> = {},
): IComponentDamageState {
  return { ...NO_DAMAGE, ...overrides };
}

function makeGrid(
  terrainByKey: Readonly<Record<string, string>> = {},
): IHexGrid {
  const base = createHexGrid({ radius: 4 });
  for (const [key, tag] of Object.entries(terrainByKey)) {
    const hex = base.hexes.get(key);
    if (hex) base.hexes.set(key, { ...hex, terrain: tag });
  }
  return base;
}

function loadCatalogUnit(relativePath: string): IFullUnit {
  return JSON.parse(
    readFileSync(path.join(UNITS_ROOT, relativePath), 'utf8'),
  ) as IFullUnit;
}

function psrCodes(
  events: readonly IGameEvent[],
): readonly (string | undefined)[] {
  return events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map((event) => (event.payload as IPSRTriggeredPayload).reasonCode);
}

function makeCatalogSession(
  unitId: string,
  fullUnit: IFullUnit,
  unitOverrides: Partial<IUnitGameState> = {},
): {
  readonly session: IGameSession;
  readonly mover: IUnitGameState;
  readonly capability: IMovementCapability;
} {
  const adapted = adaptUnitFromData(fullUnit, {
    side: GameSide.Player,
    position: ORIGIN,
    facing: Facing.North,
  });
  const capability = toMovementCapability(adapted);
  const unitType = Object.values(UnitType).find(
    (type) => type === adapted.unitType,
  );
  if (!unitType) throw new Error(`Missing catalog unitType for ${unitId}`);
  const gameUnit: IGameUnit = {
    id: unitId,
    name: `${fullUnit.chassis} ${fullUnit.model}`,
    unitRef: fullUnit.id,
    unitType,
    side: GameSide.Player,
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
      mapRadius: 4,
      turnLimit: 0,
      victoryConditions: [],
      optionalRules: [],
    },
    [gameUnit],
    { id: `g9-${unitId}` },
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  const baseMover = session.currentState.units[unitId];
  const mover: IUnitGameState = {
    ...baseMover,
    position: NORTH_1,
    facing: Facing.North,
    movementThisTurn: MovementType.Run,
    lockState: LockState.Pending,
    ...unitOverrides,
  };
  return { session, mover, capability };
}

describe('G9(a): shared Mek chassis tokens and fall/skid eligibility in terrainPsrTriggers', () => {
  const mekFamilyTokens = [
    'BattleMech',
    'BattleMek',
    'Mech',
    'Mek',
    'OmniMech',
    'OmniMek',
    'IndustrialMech',
    'IndustrialMek',
    'Quad',
    'QuadMech',
    'QuadMek',
    'QuadOmniMech',
    'QuadOmniMek',
    'Quad-Mech',
    'Tripod',
    'TripodMech',
    'TripodMek',
    'TripodOmniMech',
    'TripodOmniMek',
    'Tripod_Mek',
    'QuadVee',
    'LAM',
    'LandAirMek',
    'LandAirMech',
    'Land-Air Mech',
  ] as const;

  const nonMekTokens = [
    'Tank',
    'CombatVehicle',
    'Vehicle',
    'SupportVehicle',
    'SupportTank',
    'VTOL',
    'SupportVTOL',
    'ProtoMech',
    'ProtoMek',
    'QuadProtoMech',
    'QuadProtoMek',
    'Infantry',
    'ConventionalInfantry',
    'BattleArmor',
    'QuadBattleArmor',
    'Aero',
    'AerospaceFighter',
    'ConvFighter',
    'SmallCraft',
    'Dropship',
    '',
  ] as const;

  it('recognizes canonical and noncanonical Mek family tokens via shared identity owner', () => {
    const forwardStep: readonly TerrainBearingMovementStep[] = [
      { kind: 'forward', index: 0, from: ORIGIN, to: NORTH_1 },
    ];
    const skidSteps: readonly TerrainBearingMovementStep[] = [
      { kind: 'forward', index: 0, from: ORIGIN, to: NORTH_1 },
      { kind: 'forward', index: 1, from: NORTH_1, to: NORTH_2 },
      { kind: 'turn', index: 2, at: NORTH_2 },
      { kind: 'forward', index: 3, from: NORTH_2, to: { q: 1, r: -3 } },
    ];

    const waterGrid = makeGrid({ [coordToKey(NORTH_1)]: WATER_1 });
    const rubbleGrid = makeGrid({ [coordToKey(NORTH_1)]: 'rubble' });
    const iceGrid = makeGrid({ [coordToKey(NORTH_1)]: 'ice' });
    const swampGrid = makeGrid({ [coordToKey(NORTH_1)]: 'swamp' });
    const buildingGrid = makeGrid({ [coordToKey(NORTH_1)]: HEAVY_BUILDING });
    const pavementGrid = makeGrid({ [coordToKey(NORTH_2)]: 'pavement' });

    for (const unitType of mekFamilyTokens) {
      expect(isBattleMechLikeUnitType(unitType)).toBe(true);
      const unit = { unitType, tonnage: 50 };
      expect(canFall(unit)).toBe(true);

      expect(
        planMovementTerrainEffects({
          grid: waterGrid,
          unitId: 'u1',
          unit,
          movementType: MovementType.Walk,
          steps: forwardStep,
        }),
      ).toMatchObject([
        { kind: 'psr', psr: { reasonCode: PSRTrigger.EnteringWater } },
      ]);
      expect(
        planMovementTerrainEffects({
          grid: rubbleGrid,
          unitId: 'u1',
          unit,
          movementType: MovementType.Walk,
          steps: forwardStep,
        }),
      ).toMatchObject([
        { kind: 'psr', psr: { reasonCode: PSRTrigger.EnteringRubble } },
      ]);
      expect(
        planMovementTerrainEffects({
          grid: iceGrid,
          unitId: 'u1',
          unit,
          movementType: MovementType.Walk,
          steps: forwardStep,
        }),
      ).toMatchObject([
        { kind: 'psr', psr: { reasonCode: PSRTrigger.MovingOnIce } },
      ]);
      expect(
        planMovementTerrainEffects({
          grid: swampGrid,
          unitId: 'u1',
          unit,
          movementType: MovementType.Walk,
          steps: forwardStep,
        }),
      ).toMatchObject([
        { kind: 'psr', psr: { reasonCode: PSRTrigger.SwampBogDown } },
      ]);
      expect(
        planMovementTerrainEffects({
          grid: buildingGrid,
          unitId: 'u1',
          unit,
          movementType: MovementType.Jump,
          steps: [{ kind: 'jump', index: 0, from: ORIGIN, to: NORTH_1 }],
        }),
      ).toMatchObject([
        { kind: 'psr', psr: { reasonCode: PSRTrigger.BuildingCollapse } },
      ]);
      expect(
        planMovementTerrainEffects({
          grid: pavementGrid,
          unitId: 'u1',
          unit,
          movementType: MovementType.Run,
          steps: skidSteps,
        }),
      ).toMatchObject([
        { kind: 'psr', psr: { reasonCode: PSRTrigger.Skidding } },
      ]);
      expect(
        planDisplacementTerrainPSRs({
          grid: waterGrid,
          unitId: 'u1',
          unit,
          from: ORIGIN,
          to: NORTH_1,
        }).map((psr) => psr.reasonCode),
      ).toEqual([PSRTrigger.EnteringWater]);
      expect(
        planRunningWithDamagePSR({
          unitId: 'u1',
          unit: {
            unitType,
            componentDamage: makeDamage({ gyroHits: 1 }),
          },
          movementType: MovementType.Run,
          steps: RUN_STEPS,
        })?.reasonCode,
      ).toBe(PSRTrigger.RunningDamagedGyro);
    }
  });

  it('rejects all non-Mek unitType tokens without inferring Mek identity', () => {
    const rubbleGrid = makeGrid({ [coordToKey(NORTH_1)]: 'rubble' });
    const pavementGrid = makeGrid({ [coordToKey(NORTH_2)]: 'pavement' });
    const forwardStep: readonly TerrainBearingMovementStep[] = [
      { kind: 'forward', index: 0, from: ORIGIN, to: NORTH_1 },
    ];
    const skidSteps: readonly TerrainBearingMovementStep[] = [
      { kind: 'forward', index: 0, from: ORIGIN, to: NORTH_1 },
      { kind: 'forward', index: 1, from: NORTH_1, to: NORTH_2 },
      { kind: 'turn', index: 2, at: NORTH_2 },
      { kind: 'forward', index: 3, from: NORTH_2, to: { q: 1, r: -3 } },
    ];

    for (const unitType of nonMekTokens) {
      expect(isBattleMechLikeUnitType(unitType)).toBe(false);
      expect(canFall({ unitType })).toBe(false);
      expect(
        planMovementTerrainEffects({
          grid: rubbleGrid,
          unitId: 'v1',
          unit: { unitType, tonnage: 50 },
          movementType: MovementType.Run,
          steps: forwardStep,
        }),
      ).toEqual([]);
      expect(
        planMovementTerrainEffects({
          grid: pavementGrid,
          unitId: 'v1',
          unit: { unitType, tonnage: 50 },
          movementType: MovementType.Run,
          steps: skidSteps,
        }),
      ).toEqual([]);
      expect(
        planRunningWithDamagePSR({
          unitId: 'v1',
          unit: {
            unitType,
            isQuad: true,
            componentDamage: makeDamage({
              gyroHits: 1,
              actuators: { [ActuatorType.HIP]: true },
              actuatorsByLocation: { left_arm: { [ActuatorType.HIP]: true } },
            }),
          },
          movementType: MovementType.Run,
          steps: RUN_STEPS,
        }),
      ).toBeUndefined();
    }
  });

  it('gates LAM Fighter mode fall eligibility while keeping LAM Mek/grounded AirMek and QuadVee skid guards intact', () => {
    const rubbleGrid = makeGrid({ [coordToKey(NORTH_1)]: 'rubble' });
    const pavementGrid = makeGrid({ [coordToKey(NORTH_2)]: 'pavement' });
    const forwardStep: readonly TerrainBearingMovementStep[] = [
      { kind: 'forward', index: 0, from: ORIGIN, to: NORTH_1 },
    ];
    const skidSteps: readonly TerrainBearingMovementStep[] = [
      { kind: 'forward', index: 0, from: ORIGIN, to: NORTH_1 },
      { kind: 'forward', index: 1, from: NORTH_1, to: NORTH_2 },
      { kind: 'turn', index: 2, at: NORTH_2 },
      { kind: 'forward', index: 3, from: NORTH_2, to: { q: 1, r: -3 } },
    ];

    // LAM in Mek mode and grounded AirMek mode can fall (LandAirMek.java:1105-1107).
    expect(canFall({ unitType: 'LAM', conversionMode: 'mek' })).toBe(true);
    expect(canFall({ unitType: 'LAM', conversionMode: 0 })).toBe(true);
    expect(
      canFall(
        { unitType: 'LAM', conversionMode: 1 },
        {
          movementMode: 'wige',
          unitHeightProfile: { kind: 'lam', standingHeight: 1 },
        },
      ),
    ).toBe(true);

    // LAM in Fighter mode cannot fall ('fighter' or numeric 2 with LAM proof).
    expect(canFall({ unitType: 'LAM', conversionMode: 'fighter' })).toBe(false);
    expect(canFall({ unitType: 'LAM', conversionMode: 2 })).toBe(false);
    expect(
      canFall(
        { unitType: 'BattleMech', conversionMode: 2 },
        { unitHeightProfile: { kind: 'lam', standingHeight: 1 } },
      ),
    ).toBe(false);
    expect(
      planMovementTerrainEffects({
        grid: rubbleGrid,
        unitId: 'lam1',
        unit: { unitType: 'LAM', conversionMode: 'fighter' },
        movementType: MovementType.Run,
        steps: forwardStep,
      }),
    ).toEqual([]);
    // Bare numeric conversionMode: 2 without LAM identity does not infer Fighter mode.
    expect(canFall({ unitType: 'BattleMech', conversionMode: 2 })).toBe(true);

    // QuadVee skid guard preserved for explicit 'QuadVee' in vehicle mode:
    // cannot fall on rubble, yet still takes a Skidding check on running pavement turns.
    const veeQuadVee = {
      unitType: 'QuadVee',
      conversionMode: 'tracked' as const,
    };
    expect(canFall(veeQuadVee, { movementMode: 'tracked' })).toBe(false);
    expect(
      planMovementTerrainEffects({
        grid: rubbleGrid,
        unitId: 'qv1',
        unit: veeQuadVee,
        movementType: MovementType.Run,
        movementMode: 'tracked',
        steps: forwardStep,
      }),
    ).toEqual([]);
    expect(
      planMovementTerrainEffects({
        grid: pavementGrid,
        unitId: 'qv1',
        unit: veeQuadVee,
        movementType: MovementType.Run,
        movementMode: 'tracked',
        steps: skidSteps,
      }),
    ).toMatchObject([
      { kind: 'psr', psr: { reasonCode: PSRTrigger.Skidding } },
    ]);
  });
});

describe('G9(b): proven Quad front limbs and QuadVee vehicle/conversion hip checks in runningDamagePsr', () => {
  it('rolls for intact front-leg (left_arm/right_arm) hip crits on proven QuadMeks and ignores destroyed front legs', () => {
    const frontLeftOnly = makeDamage({
      actuatorsByLocation: { left_arm: { [ActuatorType.HIP]: true } },
    });
    const frontRightOnly = makeDamage({
      actuatorsByLocation: { right_arm: { [ActuatorType.HIP]: true } },
    });
    const frontLeftWithAggregate = makeDamage({
      actuators: { [ActuatorType.HIP]: true },
      actuatorsByLocation: { left_arm: { [ActuatorType.HIP]: true } },
    });

    const provenQuads: readonly {
      readonly label: string;
      readonly unit: IRunningDamageMover;
      readonly extra?: {
        readonly mekLegProfile?: 'quad';
        readonly standUpLegProfile?: 'quad';
        readonly unitHeightProfile?: {
          readonly kind: 'quadvee';
          readonly standingHeight: 1;
        };
      };
    }[] = [
      { label: 'isQuad flag', unit: { unitType: 'BattleMech', isQuad: true } },
      { label: 'QuadMech token', unit: { unitType: 'QuadMech' } },
      { label: 'QuadMek token', unit: { unitType: 'QuadMek' } },
      { label: 'QuadOmniMech token', unit: { unitType: 'QuadOmniMech' } },
      {
        label: 'QuadVee token (Mek mode)',
        unit: { unitType: 'QuadVee', conversionMode: 'mek' },
      },
      {
        label: 'capability mekLegProfile=quad',
        unit: { unitType: 'BattleMech' },
        extra: { mekLegProfile: 'quad' },
      },
      {
        label: 'capability standUpLegProfile=quad',
        unit: { unitType: 'BattleMech' },
        extra: { standUpLegProfile: 'quad' },
      },
      {
        label: 'capability unitHeightProfile=quadvee',
        unit: { unitType: 'BattleMech' },
        extra: { unitHeightProfile: { kind: 'quadvee', standingHeight: 1 } },
      },
    ];

    for (const candidate of provenQuads) {
      expect(
        planRunningWithDamagePSR({
          unitId: 'q1',
          unit: { ...candidate.unit, componentDamage: frontLeftOnly },
          movementType: MovementType.Run,
          steps: RUN_STEPS,
          ...candidate.extra,
        }),
      ).toMatchObject({
        entityId: 'q1',
        reasonCode: PSRTrigger.RunningDamagedHip,
        triggerSource: 'movement-step:1',
      });

      expect(
        planRunningWithDamagePSR({
          unitId: 'q1',
          unit: { ...candidate.unit, componentDamage: frontRightOnly },
          movementType: MovementType.Sprint,
          steps: RUN_STEPS,
          ...candidate.extra,
        }),
      ).toMatchObject({
        reasonCode: PSRTrigger.RunningDamagedHip,
      });

      // Destroyed front leg suppresses its hip crit even when aggregate flag is true (Mek.java:1422-1433).
      expect(
        planRunningWithDamagePSR({
          unitId: 'q1',
          unit: {
            ...candidate.unit,
            componentDamage: frontLeftWithAggregate,
            destroyedLocations: ['left_arm'],
          },
          movementType: MovementType.Run,
          steps: RUN_STEPS,
          ...candidate.extra,
        }),
      ).toBeUndefined();

      // Destroying the OTHER front leg does not suppress the intact front leg's hip crit.
      expect(
        planRunningWithDamagePSR({
          unitId: 'q1',
          unit: {
            ...candidate.unit,
            componentDamage: frontLeftWithAggregate,
            destroyedLocations: ['right_arm'],
          },
          movementType: MovementType.Run,
          steps: RUN_STEPS,
          ...candidate.extra,
        }),
      ).toMatchObject({
        reasonCode: PSRTrigger.RunningDamagedHip,
      });
    }
  });

  it('does not treat left_arm/right_arm as legs on Bipeds, Tripods, or units with explicit isQuad: false', () => {
    const armHipOnly = makeDamage({
      actuatorsByLocation: {
        left_arm: { [ActuatorType.HIP]: true },
        right_arm: { [ActuatorType.HIP]: true },
      },
    });

    for (const nonQuad of [
      { unitType: 'BattleMech' },
      { unitType: undefined },
      { unitType: 'TripodMech' },
      { unitType: 'LAM', conversionMode: 'mek' as const },
      { unitType: 'QuadMech', isQuad: false },
    ]) {
      expect(
        planRunningWithDamagePSR({
          unitId: 'b1',
          unit: { ...nonQuad, componentDamage: armHipOnly },
          movementType: MovementType.Run,
          steps: RUN_STEPS,
        }),
      ).toBeUndefined();
    }

    // Tripod center_leg hip crit still rolls when intact and stops when destroyed.
    const centerLegHip = makeDamage({
      actuators: { [ActuatorType.HIP]: true },
      actuatorsByLocation: { center_leg: { [ActuatorType.HIP]: true } },
    });
    expect(
      planRunningWithDamagePSR({
        unitId: 't1',
        unit: { unitType: 'TripodMech', componentDamage: centerLegHip },
        movementType: MovementType.Run,
        steps: RUN_STEPS,
      }),
    ).toMatchObject({ reasonCode: PSRTrigger.RunningDamagedHip });
    expect(
      planRunningWithDamagePSR({
        unitId: 't1',
        unit: {
          unitType: 'TripodMech',
          componentDamage: centerLegHip,
          destroyedLocations: ['center_leg'],
        },
        movementType: MovementType.Run,
        steps: RUN_STEPS,
      }),
    ).toBeUndefined();
  });

  it('suppresses QuadVee vehicle-mode hip/gyro PSRs when settled, but triggers them while actively converting', () => {
    const frontLegHip = makeDamage({
      actuatorsByLocation: { left_arm: { [ActuatorType.HIP]: true } },
    });
    const rearLegHip = makeDamage({
      actuators: { [ActuatorType.HIP]: true },
      actuatorsByLocation: { left_leg: { [ActuatorType.HIP]: true } },
    });

    // Settled vehicle mode suppresses both hip and gyro running-damage PSRs (QuadVee.java:349-354, 401-405).
    for (const [conversionMode, movementMode] of [
      ['tracked', 'tracked'],
      ['wheeled', 'wheeled'],
      ['vehicle', 'tracked'],
      [1, 'tracked'],
    ] as const) {
      // QuadVee.hasHipCrit() directly returns false in settled vehicle mode for front, rear, and aggregate hip crits.
      expect(
        hasHipCrit(
          {
            unitType: 'BattleMech',
            conversionMode,
            componentDamage: frontLegHip,
          },
          {
            movementMode,
            unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
          },
        ),
      ).toBe(false);
      expect(
        hasHipCrit(
          {
            unitType: 'BattleMech',
            conversionMode,
            componentDamage: rearLegHip,
          },
          {
            movementMode,
            unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
          },
        ),
      ).toBe(false);
      // While actively converting, QuadVee.hasHipCrit() delegates to QuadMek.hasHipCrit() (includes front limbs).
      expect(
        hasHipCrit(
          {
            unitType: 'BattleMech',
            conversionMode,
            componentDamage: frontLegHip,
          },
          {
            movementMode,
            unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
            convertingNow: true,
          },
        ),
      ).toBe(true);

      for (const componentDamage of [
        frontLegHip,
        rearLegHip,
        makeDamage({ gyroHits: 1 }),
      ]) {
        expect(
          planRunningWithDamagePSR({
            unitId: 'qv1',
            unit: {
              unitType: 'BattleMech',
              conversionMode,
              componentDamage,
            },
            movementType: MovementType.Run,
            steps: RUN_STEPS,
            movementMode,
            unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
          }),
        ).toBeUndefined();
      }

      // Actively converting via pendingConversion* or explicit convertingNow triggers PSR unless prone.
      expect(
        planRunningWithDamagePSR({
          unitId: 'qv1',
          unit: {
            unitType: 'BattleMech',
            conversionMode,
            pendingConversionStepCount: 1,
            pendingConversionMpCost: 2,
            componentDamage: frontLegHip,
          },
          movementType: MovementType.Run,
          steps: RUN_STEPS,
          movementMode,
          unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
        }),
      ).toMatchObject({ reasonCode: PSRTrigger.RunningDamagedHip });

      expect(
        planRunningWithDamagePSR({
          unitId: 'qv1',
          unit: {
            unitType: 'BattleMech',
            conversionMode,
            componentDamage: frontLegHip,
          },
          movementType: MovementType.Run,
          steps: RUN_STEPS,
          movementMode,
          unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
          convertingNow: true,
        }),
      ).toMatchObject({ reasonCode: PSRTrigger.RunningDamagedHip });

      expect(
        planRunningWithDamagePSR({
          unitId: 'qv1',
          unit: {
            unitType: 'BattleMech',
            conversionMode,
            componentDamage: frontLegHip,
            prone: true,
          },
          movementType: MovementType.Run,
          steps: RUN_STEPS,
          movementMode,
          unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
          convertingNow: true,
        }),
      ).toBeUndefined();
    }

    // LAM AirMek (conversionMode: 1 with LAM height profile) does NOT suppress rear-leg hip crits.
    expect(
      planRunningWithDamagePSR({
        unitId: 'lam1',
        unit: {
          unitType: 'LAM',
          conversionMode: 1,
          componentDamage: rearLegHip,
        },
        movementType: MovementType.Run,
        steps: RUN_STEPS,
        movementMode: 'wige',
        unitHeightProfile: { kind: 'lam', standingHeight: 1 },
      }),
    ).toMatchObject({ reasonCode: PSRTrigger.RunningDamagedHip });
  });

  it('wires real catalog Goliath, Arion (Mek / settled vehicle / converting), Atlas, and AC/2 Carrier through buildInteractiveMovementTerrainEvents', () => {
    const clearGrid = makeGrid();
    const frontLeftHip = makeDamage({
      actuatorsByLocation: { left_arm: { [ActuatorType.HIP]: true } },
    });

    // 1. Real catalog Goliath GOL-1H (QuadMek): front-leg hip crit triggers RunningDamagedHip.
    const goliath = makeCatalogSession(
      'goliath-1',
      loadCatalogUnit(GOLIATH_PATH),
      {
        componentDamage: frontLeftHip,
      },
    );
    expect(
      psrCodes(
        buildInteractiveMovementTerrainEvents(
          goliath.session,
          {
            grid: clearGrid,
            fromFacing: Facing.North,
            mover: goliath.mover,
            capability: goliath.capability,
            declared: {
              unitId: 'goliath-1',
              from: ORIGIN,
              to: NORTH_1,
              facing: Facing.North,
              movementType: MovementType.Run,
              mpUsed: 1,
              heatGenerated: 2,
              path: [ORIGIN, NORTH_1],
            },
          },
          goliath.session.events.length,
        ),
      ),
    ).toEqual([PSRTrigger.RunningDamagedHip]);

    // 2. Real catalog Arion (QuadVee) in Mek mode: unitHeightProfile proves Quad front limb even with isQuad undefined.
    const arionCatalog = loadCatalogUnit(ARION_PATH);
    const arionMek = makeCatalogSession('arion-mek', arionCatalog, {
      componentDamage: frontLeftHip,
    });
    expect(arionMek.mover.isQuad).toBe(true);
    expect(arionMek.capability.unitHeightProfile).toMatchObject({
      kind: 'quadvee',
    });
    expect(
      psrCodes(
        buildInteractiveMovementTerrainEvents(
          arionMek.session,
          {
            grid: clearGrid,
            fromFacing: Facing.North,
            mover: arionMek.mover,
            capability: arionMek.capability,
            declared: {
              unitId: 'arion-mek',
              from: ORIGIN,
              to: NORTH_1,
              facing: Facing.North,
              movementType: MovementType.Run,
              mpUsed: 1,
              heatGenerated: 2,
              path: [ORIGIN, NORTH_1],
            },
          },
          arionMek.session.events.length,
        ),
      ),
    ).toEqual([PSRTrigger.RunningDamagedHip]);

    // 3. Real catalog Arion settled in vehicle mode (both 'tracked' and numeric 1): suppressed.
    for (const conversionMode of ['tracked', 1] as const) {
      const arionVee = makeCatalogSession('arion-vee', arionCatalog, {
        conversionMode,
        componentDamage: frontLeftHip,
      });
      expect(
        psrCodes(
          buildInteractiveMovementTerrainEvents(
            arionVee.session,
            {
              grid: clearGrid,
              fromFacing: Facing.North,
              mover: arionVee.mover,
              capability: arionVee.capability,
              declared: {
                unitId: 'arion-vee',
                from: ORIGIN,
                to: NORTH_1,
                facing: Facing.North,
                movementType: MovementType.Run,
                mpUsed: 1,
                heatGenerated: 0,
                path: [ORIGIN, NORTH_1],
              },
            },
            arionVee.session.events.length,
          ),
        ),
      ).toEqual([]);
    }

    // 4. Real catalog Arion actively converting Mek -> 'tracked' (pendingConversion* already cleared on mover,
    //    conversion evidence carried on declared payload): front-leg hip crit triggers RunningDamagedHip.
    const arionConverting = makeCatalogSession('arion-conv', arionCatalog, {
      conversionMode: 'tracked',
      componentDamage: frontLeftHip,
    });
    expect(
      psrCodes(
        buildInteractiveMovementTerrainEvents(
          arionConverting.session,
          {
            grid: clearGrid,
            fromFacing: Facing.North,
            mover: arionConverting.mover,
            capability: arionConverting.capability,
            declared: {
              unitId: 'arion-conv',
              from: ORIGIN,
              to: NORTH_1,
              facing: Facing.North,
              movementType: MovementType.Run,
              mpUsed: 3,
              heatGenerated: 2,
              conversionStepCount: 1,
              conversionMpCost: 2,
              path: [ORIGIN, NORTH_1],
            },
          },
          arionConverting.session.events.length,
        ),
      ),
    ).toEqual([PSRTrigger.RunningDamagedHip]);

    // 5. Real catalog Atlas (Biped) ignores bogus left_arm hip crit without aggregate flag.
    const atlas = makeCatalogSession('atlas-1', loadCatalogUnit(ATLAS_PATH), {
      componentDamage: frontLeftHip,
    });
    expect(
      psrCodes(
        buildInteractiveMovementTerrainEvents(
          atlas.session,
          {
            grid: clearGrid,
            fromFacing: Facing.North,
            mover: atlas.mover,
            capability: atlas.capability,
            declared: {
              unitId: 'atlas-1',
              from: ORIGIN,
              to: NORTH_1,
              facing: Facing.North,
              movementType: MovementType.Run,
              mpUsed: 1,
              heatGenerated: 2,
              path: [ORIGIN, NORTH_1],
            },
          },
          atlas.session.events.length,
        ),
      ),
    ).toEqual([]);

    // 6. Real catalog AC/2 Carrier (Vehicle) emits no PSRs.
    const carrier = makeCatalogSession(
      'carrier-1',
      loadCatalogUnit(AC2_CARRIER_PATH),
      {
        componentDamage: makeDamage({
          gyroHits: 1,
          actuators: { [ActuatorType.HIP]: true },
        }),
      },
    );
    expect(
      psrCodes(
        buildInteractiveMovementTerrainEvents(
          carrier.session,
          {
            grid: clearGrid,
            fromFacing: Facing.North,
            mover: carrier.mover,
            capability: carrier.capability,
            declared: {
              unitId: 'carrier-1',
              from: ORIGIN,
              to: NORTH_1,
              facing: Facing.North,
              movementType: MovementType.Run,
              mpUsed: 1,
              heatGenerated: 0,
              path: [ORIGIN, NORTH_1],
            },
          },
          carrier.session.events.length,
        ),
      ),
    ).toEqual([]);
  });
});
