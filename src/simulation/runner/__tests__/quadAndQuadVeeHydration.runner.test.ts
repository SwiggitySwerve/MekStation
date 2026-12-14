/**
 * Genuine-catalog hydration proof for SimulationRunnerState, UnitHydrationState,
 * and UnitHydrationMovement covering Goliath GOL-1H, Arion (Mek, Vehicle, and
 * converting states), Atlas AS7-D (Biped), Ares ARS-V1 Zeus (Tripod), and
 * non-Meks (AC/2 Carrier, Buraq Quad BA, Basilisk Quad ProtoMech), plus legacy
 * synthetic omission preservation.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/units/QuadMek.java:53,631`
 * - `megamek/src/megamek/common/units/QuadVee.java:58-63,435-440,492-530,575-577`
 * - `megamek/src/megamek/common/units/TripodMek.java:111-113`
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292`
 * - `megamek/src/megamek/common/moves/SideStepStep.java:47-58`
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IMovementEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IAIPlayer } from '@/simulation/ai/IAIPlayer';
import type { ISimulationConfig } from '@/simulation/core/types';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  type IGameEvent,
  type IGameState,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import { resolveMovementCapabilityWithUnitLegProfile } from '@/utils/gameplay/movement/lateralShift';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';

import { canAttemptRunnerStandUp } from '../phases/movementStandUp';
import { runMovementUnitTurn } from '../phases/movementUnitTurn';
import {
  nativeRunnerConstruction,
  type IRunnerHydratedUnitData,
} from '../SimulationRunner.nativeUnits';
import { synthesizeGameUnits } from '../SimulationRunnerState';
import { createMinimalGrid } from '../SimulationRunnerSupport';
import { hydrateMovementCapabilityFromFullUnit } from '../UnitHydrationMovement';
import { createHydratedUnitState } from '../UnitHydrationState';

const UNITS_ROOT = path.resolve(process.cwd(), 'public/data/units');

function loadCatalogJson(relativePath: string): IFullUnit {
  return JSON.parse(
    readFileSync(path.join(UNITS_ROOT, relativePath), 'utf8'),
  ) as IFullUnit;
}

const GOLIATH_PATH = 'battlemechs/2-star-league/standard/Goliath GOL-1H.json';
const ARION_PATH = 'battlemechs/6-dark-age/experimental/Arion Unknown.json';
const ATLAS_PATH = 'battlemechs/2-star-league/standard/Atlas AS7-D.json';
const ARES_PATH = 'battlemechs/6-dark-age/experimental/Ares ARS-V1 Zeus.json';
const AC2_CARRIER_PATH = 'vehicles/AC-2 Carrier.json';
const BURAQ_QUAD_BA_PATH = 'battlearmor/Buraq Fast Battle Armor (Sqd4).json';
const BASILISK_QUAD_PROTO_PATH = 'protomechs/Basilisk ProtoMech (Quad) B.json';

function runnerHydratedData(
  fullUnit: IFullUnit,
  overrides: Partial<IRunnerHydratedUnitData> = {},
): IRunnerHydratedUnitData {
  return {
    runnerUnitId: 'player-1',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    fullUnit,
    aiWeapons: [],
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

function runRunnerLateralTurn(
  unit: IUnitGameState,
  capability: IMovementCapability,
  facing: Facing = Facing.North,
): {
  readonly declared?: IMovementDeclaredPayload;
  readonly invalid: boolean;
} {
  const positionedUnit: IUnitGameState = {
    ...unit,
    position: { q: 0, r: 0 },
    facing,
  };
  const to = hexNeighbor(positionedUnit.position, ((facing + 1) % 6) as Facing);
  const moveEvent: IMovementEvent = {
    type: GameEventType.MovementDeclared,
    payload: {
      unitId: positionedUnit.id,
      from: positionedUnit.position,
      to,
      facing,
      movementType: MovementType.Walk,
      mpUsed: 2,
      heatGenerated: 1,
    },
  };
  const botPlayer = {
    playMovementPhase: () => moveEvent,
  } as unknown as IAIPlayer;
  const state: IGameState = {
    gameId: 'runner-hydration-test',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: { [positionedUnit.id]: positionedUnit },
    turnEvents: [],
  };
  const events: IGameEvent[] = [];
  runMovementUnitTurn({
    currentState: state,
    unitId: positionedUnit.id,
    botPlayer,
    grid: createMinimalGrid(5),
    events,
    gameId: state.gameId,
    movementCapabilitiesByUnit: new Map([[positionedUnit.id, capability]]),
    d6Roller: () => 6,
  });
  const declared = events.find((e) => e.type === GameEventType.MovementDeclared)
    ?.payload as IMovementDeclaredPayload | undefined;
  const invalid = events.some((e) => e.type === GameEventType.MovementInvalid);
  return { declared, invalid };
}

const SINGLE_PLAYER_CONFIG: ISimulationConfig = {
  seed: 7,
  mapRadius: 5,
  turnLimit: 5,
  unitCount: { player: 1, opponent: 0 },
};

describe('SimulationRunnerState & UnitHydration Quad/QuadVee hydration', () => {
  it('hydrates Goliath GOL-1H across state, GameCreated seed, movement capability, runner lateral shift, and stand-up', () => {
    const goliath = loadCatalogJson(GOLIATH_PATH);
    const data = runnerHydratedData(goliath);

    const state = createHydratedUnitState(data);
    expect(state.isQuad).toBe(true);
    expect('isTripod' in state).toBe(false);
    expect('conversionMode' in state).toBe(false);

    const [gameUnit] = synthesizeGameUnits(
      SINGLE_PLAYER_CONFIG,
      new Map([['player-1', data]]),
    );
    expect(gameUnit.isQuad).toBe(true);
    expect('isTripod' in gameUnit).toBe(false);

    // Explicit sourceUnit.isQuad: false wins over catalog Quad default.
    const [overriddenGameUnit] = synthesizeGameUnits(
      SINGLE_PLAYER_CONFIG,
      new Map([
        [
          'player-1',
          runnerHydratedData(goliath, {
            sourceUnit: {
              id: 'player-1',
              name: 'Override',
              side: GameSide.Player,
              unitRef: goliath.id,
              pilotRef: 'pilot-1',
              gunnery: 4,
              piloting: 5,
              isQuad: false,
            },
          }),
        ],
      ]),
    );
    expect(overriddenGameUnit.isQuad).toBe(false);

    const capability = hydrateMovementCapabilityFromFullUnit(goliath);
    expect(capability).toEqual({
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      standUpCapability: { standUpLegProfile: 'quad' },
    });

    const resolvedCap = resolveMovementCapabilityWithUnitLegProfile(
      state,
      capability,
    );
    expect(resolvedCap?.mekLegProfile).toBe('quad');

    // Runner movement legality: ordinary (+1 -> 2 MP) and MA (+0 -> 1 MP).
    const ordinaryMove = runRunnerLateralTurn(state, capability!);
    expect(ordinaryMove.invalid).toBe(false);
    expect(ordinaryMove.declared?.mpUsed).toBe(2);
    expect(ordinaryMove.declared?.steps?.map((s) => s.kind)).toEqual([
      'lateral',
    ]);

    const maMove = runRunnerLateralTurn(
      { ...state, abilities: ['maneuvering_ace'] },
      capability!,
    );
    expect(maMove.invalid).toBe(false);
    expect(maMove.declared?.mpUsed).toBe(1);
    expect(maMove.declared?.steps?.map((s) => s.kind)).toEqual(['lateral']);

    // Standing: prone intact Goliath can attempt stand-up and auto-succeeds PSR.
    expect(
      canAttemptRunnerStandUp({
        unit: { ...state, prone: true },
        capability: capability!,
      }),
    ).toBe(true);
    expect(
      projectStandUpPsr({
        unitState: { ...state, prone: true },
        unitPiloting: 5,
        movementCapability: capability,
      }).required,
    ).toBe(false);
  });

  it('hydrates Arion (QuadVee) with unitHeightProfile and guards Mek, Vehicle, and converting states in the runner', () => {
    const arion = loadCatalogJson(ARION_PATH);
    const data = runnerHydratedData(arion);

    const mekState = createHydratedUnitState(data);
    expect('isQuad' in mekState).toBe(false);
    expect('isTripod' in mekState).toBe(false);
    expect('conversionMode' in mekState).toBe(false);

    const [gameUnit] = synthesizeGameUnits(
      SINGLE_PLAYER_CONFIG,
      new Map([['player-1', data]]),
    );
    expect('isQuad' in gameUnit).toBe(false);

    const capability = hydrateMovementCapabilityFromFullUnit(arion);
    expect(capability).toEqual({
      walkMP: 6,
      runMP: 9,
      jumpMP: 0,
      unitHeight: 1,
      unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
    });

    // Mek mode: ordinary (+1 -> 2 MP), MA (+0 -> 1 MP), prone can attempt stand-up.
    const mekOrdinaryMove = runRunnerLateralTurn(mekState, capability!);
    expect(mekOrdinaryMove.invalid).toBe(false);
    expect(mekOrdinaryMove.declared?.mpUsed).toBe(2);
    expect(mekOrdinaryMove.declared?.steps?.map((s) => s.kind)).toEqual([
      'lateral',
    ]);

    const mekMaMove = runRunnerLateralTurn(
      { ...mekState, abilities: ['maneuvering_ace'] },
      capability!,
    );
    expect(mekMaMove.invalid).toBe(false);
    expect(mekMaMove.declared?.mpUsed).toBe(1);
    expect(mekMaMove.declared?.steps?.map((s) => s.kind)).toEqual(['lateral']);

    expect(
      canAttemptRunnerStandUp({
        unit: { ...mekState, prone: true },
        capability: capability!,
      }),
    ).toBe(true);
    expect(
      projectStandUpPsr({
        unitState: { ...mekState, prone: true },
        unitPiloting: 5,
        movementCapability: capability,
      }).required,
    ).toBe(true);

    // Vehicle mode (runtime conversionMode: 'tracked', 'vehicle', or 1):
    // tracked runtime capability, mekLegProfile stripped, lateral shift blocked, stand-up blocked.
    for (const vehicleMode of ['tracked', 'vehicle', 1] as const) {
      const vehicleState: IUnitGameState = {
        ...mekState,
        conversionMode: vehicleMode,
        abilities: ['maneuvering_ace'],
      };
      const resolvedVehicleCap = resolveMovementCapabilityWithUnitLegProfile(
        vehicleState,
        { ...capability!, mekLegProfile: 'quad' },
      );
      expect(resolvedVehicleCap?.movementMode).toBe('tracked');
      expect(resolvedVehicleCap?.unitHeight).toBe(0);
      expect(resolvedVehicleCap?.mekLegProfile).toBeUndefined();

      const vehicleMove = runRunnerLateralTurn(vehicleState, capability!);
      expect(vehicleMove.invalid).toBe(false);
      expect(vehicleMove.declared?.mpUsed).toBe(3);
      expect(vehicleMove.declared?.steps?.map((s) => s.kind)).not.toContain(
        'lateral',
      );

      expect(
        canAttemptRunnerStandUp({
          unit: { ...vehicleState, prone: true },
          capability: capability!,
        }),
      ).toBe(false);
    }

    // Explicit static conversionMode on fullUnit is preserved on hydrated state without encoding isQuad.
    const staticVehicleArion = {
      ...arion,
      conversionMode: 'tracked',
    } as unknown as IFullUnit;
    const staticVehicleState = createHydratedUnitState(
      runnerHydratedData(staticVehicleArion),
    );
    const staticVehicleCap =
      hydrateMovementCapabilityFromFullUnit(staticVehicleArion);
    expect('isQuad' in staticVehicleState).toBe(false);
    expect(staticVehicleState.conversionMode).toBe('tracked');
    expect(staticVehicleCap?.unitHeight).toBe(0);
    expect(staticVehicleCap?.unitHeightProfile).toEqual({
      kind: 'quadvee',
      standingHeight: 1,
    });
    expect(
      canAttemptRunnerStandUp({
        unit: { ...staticVehicleState, prone: true },
        capability: staticVehicleCap!,
      }),
    ).toBe(false);

    // Actively converting Arion: lateral shift blocked even with MA.
    const convertingState: IUnitGameState = {
      ...mekState,
      abilities: ['maneuvering_ace'],
      pendingConversionStepCount: 1,
      pendingConversionMpCost: 2,
    };
    expect(
      resolveMovementCapabilityWithUnitLegProfile(convertingState, {
        ...capability!,
        mekLegProfile: 'quad',
      })?.mekLegProfile,
    ).toBeUndefined();
    const convertingMove = runRunnerLateralTurn(convertingState, capability!);
    expect(convertingMove.invalid).toBe(false);
    expect(convertingMove.declared?.mpUsed).toBe(5);
    expect(convertingMove.declared?.steps?.map((s) => s.kind)).not.toContain(
      'lateral',
    );
  });

  it('preserves exact Biped, Tripod, non-Mek (including Quad BA/ProtoMech), and legacy synthetic shapes', () => {
    // Regular Biped: Atlas AS7-D
    const atlas = loadCatalogJson(ATLAS_PATH);
    const atlasData = runnerHydratedData(atlas);
    const atlasState = createHydratedUnitState(atlasData);
    const [atlasUnit] = synthesizeGameUnits(
      SINGLE_PLAYER_CONFIG,
      new Map([['player-1', atlasData]]),
    );
    const atlasCap = hydrateMovementCapabilityFromFullUnit(atlas);
    expect('isQuad' in atlasState).toBe(false);
    expect('isTripod' in atlasState).toBe(false);
    expect('conversionMode' in atlasState).toBe(false);
    expect('isQuad' in atlasUnit).toBe(false);
    expect(atlasCap).toEqual({ walkMP: 3, runMP: 5, jumpMP: 0 });
    const atlasOrdinaryMove = runRunnerLateralTurn(atlasState, atlasCap!);
    expect(atlasOrdinaryMove.declared?.mpUsed).toBe(3);
    expect(atlasOrdinaryMove.declared?.steps?.map((s) => s.kind)).not.toContain(
      'lateral',
    );

    // Tripod: Ares ARS-V1 Zeus
    const ares = loadCatalogJson(ARES_PATH);
    const aresData = runnerHydratedData(ares);
    const aresState = createHydratedUnitState(aresData);
    const [aresUnit] = synthesizeGameUnits(
      SINGLE_PLAYER_CONFIG,
      new Map([['player-1', aresData]]),
    );
    const aresCap = hydrateMovementCapabilityFromFullUnit(ares);
    expect(aresState.isTripod).toBe(true);
    expect('isQuad' in aresState).toBe(false);
    expect(aresUnit.isTripod).toBe(true);
    expect('isQuad' in aresUnit).toBe(false);
    expect(aresCap).toEqual({ walkMP: 2, runMP: 3, jumpMP: 0 });

    const intactTripodMove = runRunnerLateralTurn(
      { ...aresState, abilities: ['maneuvering_ace'] },
      aresCap!,
    );
    expect(intactTripodMove.invalid).toBe(false);
    expect(intactTripodMove.declared?.mpUsed).toBe(2);
    expect(intactTripodMove.declared?.steps?.map((s) => s.kind)).toEqual([
      'lateral',
    ]);

    const damagedTripodMove = runRunnerLateralTurn(
      {
        ...aresState,
        abilities: ['maneuvering_ace'],
        destroyedLocations: ['left_leg'],
      },
      aresCap!,
    );
    expect(damagedTripodMove.invalid).toBe(true);

    // Non-Mek 1: Tracked Vehicle (AC/2 Carrier via nativeRunnerConstruction)
    const carrier = loadCatalogJson(AC2_CARRIER_PATH);
    const nativeCarrier = nativeRunnerConstruction(runnerHydratedData(carrier));
    expect(nativeCarrier).not.toBeNull();
    expect('isQuad' in nativeCarrier!.unit).toBe(false);
    expect(nativeCarrier!.state.isQuad).toBeUndefined();
    expect(nativeCarrier!.movement.movementMode).toBe('tracked');
    const carrierMove = runRunnerLateralTurn(
      { ...nativeCarrier!.state, abilities: ['maneuvering_ace'] },
      nativeCarrier!.movement,
    );
    expect(carrierMove.declared?.mpUsed).toBe(3);
    expect(carrierMove.declared?.steps?.map((s) => s.kind)).not.toContain(
      'lateral',
    );
    expect(
      canAttemptRunnerStandUp({
        unit: { ...nativeCarrier!.state, prone: true },
        capability: nativeCarrier!.movement,
      }),
    ).toBe(false);

    // Non-Mek 2 & 3: Quad BattleArmor and Quad ProtoMech must never hydrate as QuadMek.
    for (const rel of [BURAQ_QUAD_BA_PATH, BASILISK_QUAD_PROTO_PATH]) {
      const unit = loadCatalogJson(rel);
      const data = runnerHydratedData(unit);
      const state = createHydratedUnitState(data);
      const [seeded] = synthesizeGameUnits(
        SINGLE_PLAYER_CONFIG,
        new Map([['player-1', data]]),
      );
      const cap = hydrateMovementCapabilityFromFullUnit(unit);
      expect('isQuad' in state).toBe(false);
      expect('isTripod' in state).toBe(false);
      expect('isQuad' in seeded).toBe(false);
      expect('isTripod' in seeded).toBe(false);
      expect(cap?.standUpCapability).toBeUndefined();
      expect(cap?.unitHeightProfile).toBeUndefined();
    }

    // Legacy synthetic fallback omits isQuad and isTripod.
    const [synthetic] = synthesizeGameUnits(SINGLE_PLAYER_CONFIG, undefined);
    expect('isQuad' in synthetic).toBe(false);
    expect('isTripod' in synthetic).toBe(false);
  });
});
