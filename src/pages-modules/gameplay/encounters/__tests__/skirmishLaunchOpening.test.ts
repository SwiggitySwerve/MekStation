/**
 * The real skirmish launch and its scaffold record one battle opening:
 * the seed SeededRandom actually uses, the launched grid's terrain, the
 * encounter's configured scenario flags and victory conditions, and the
 * standalone defaults.
 */
import type { NextRouter } from 'next/router';

import '@/lib/p2p/localBattleHost';
import { act, renderHook, waitFor } from '@testing-library/react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAdaptedUnit } from '@/engine/types';
import type {
  IGameCreatedPayload,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { ISkirmishLaunchConfig } from '@/utils/gameplay/preBattleSessionBuilder';

import { battleConditions } from '@/constants/scenario/battleConditions';
import { SeededRandom } from '@/simulation/core';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
} from '@/types/encounter';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IHexCoordinate,
} from '@/types/gameplay';
import { battleSeedSchema } from '@/types/gameplay/BattleLimits';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { CURRENT_REPLAY_FIDELITY_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  wetStarts,
  wetValley,
} from '@/utils/gameplay/battlefield/__tests__/wetStarts';
import { validateBattleFlags } from '@/utils/gameplay/houseRules';
import { forcedWithdrawalApplies } from '@/utils/gameplay/morale';
import {
  createEncounterGrid,
  createGridFromTerrainPreset,
  createRecoveredGridFromSession,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

const mockScaffolds: IGameSession[] = [];
jest.mock('@/utils/gameplay/preBattleSessionBuilder', () => {
  const actual = jest.requireActual('@/utils/gameplay/preBattleSessionBuilder');
  return {
    ...actual,
    buildFromSkirmishConfig: (...args: unknown[]) => {
      const scaffold = actual.buildFromSkirmishConfig(...args);
      mockScaffolds.push(scaffold);
      return scaffold;
    },
  };
});
jest.mock('@/services/encounter/encounterLifecycleClient', () => ({
  linkEncounterSession: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/engine/adapters/CompendiumAdapter', () => ({
  adaptUnit: (unitRef: string, options: { side: GameSide }) =>
    Promise.resolve(mockAdaptedUnit(unitRef, options.side)),
}));
jest.mock('@/engine/InteractiveSession.persistence', () => ({
  persistInteractiveLaunchRecoveryLog: jest.fn().mockResolvedValue(undefined),
}));

import { usePreBattleSkirmish } from '@/pages-modules/gameplay/encounters/usePreBattleSkirmish';
import { useSkirmishStarts } from '@/pages-modules/gameplay/encounters/useSkirmishStarts';

function mockAdaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  const structure = {
    head: 3,
    center_torso: 21,
    left_torso: 14,
    right_torso: 14,
    left_arm: 11,
    right_arm: 11,
    left_leg: 14,
    right_leg: 14,
  };
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -2 } : { q: 0, r: 2 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { ...structure, head: 9, center_torso: 31 },
    structure,
    startingInternalStructure: structure,
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    tonnage: 65,
    ...(id.startsWith('vehicles:') && {
      unitType: UnitType.VEHICLE,
      motionType: GroundMotionType.TRACKED,
      vehicleInit: {
        motionType: GroundMotionType.TRACKED,
        originalCruiseMP: 4,
        armor: {},
        structure: {},
      },
    }),
  };
}

function selection(unitId: string) {
  return {
    unitId,
    designation: unitId,
    tonnage: 65,
    bv: 1500,
    pilot: {
      pilotId: `${unitId}-pilot`,
      callsign: unitId,
      gunnery: 4,
      piloting: 5,
    },
  };
}

function makeEncounter(optionalRules: readonly string[]): IEncounter {
  return {
    id: 'enc-opening',
    name: 'Opening Skirmish',
    status: EncounterStatus.Ready,
    mapConfig: {
      radius: 8,
      terrain: TerrainPreset.Rough,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [...optionalRules],
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
  };
}

/** Exactly what SkirmishLauncher hands to launchSkirmish. */
function launcherConfig(encounter: IEncounter): ISkirmishLaunchConfig {
  return {
    encounterId: encounter.id,
    mapRadius: encounter.mapConfig.radius,
    terrainPreset: encounter.mapConfig.terrain,
    player: { units: [selection('atlas-as7-d')] },
    opponent: { units: [selection('marauder-mad-3r')] },
  };
}

function opening(session: IGameSession): IGameCreatedPayload {
  return session.events[0].payload as IGameCreatedPayload;
}

async function attemptLaunch(options: {
  readonly seedOverride?: number;
  readonly minefields?: ISkirmishLaunchConfig['minefields'];
  readonly optionalRules?: readonly string[];
  readonly victoryConditions?: IEncounter['victoryConditions'];
  readonly conditions?: IEncounter['mapConfig']['conditions'];
  readonly minefieldSetting?: IEncounter['mapConfig']['minefields'];
  readonly hiddenInformation?: IEncounter['mapConfig']['hiddenInformation'];
  readonly board?: IEncounter['mapConfig']['board'];
  readonly origin?: IEncounter['mapConfig']['origin'];
  readonly mapNumber?: number;
  readonly map?: Pick<
    IEncounter['mapConfig'],
    'radius' | 'terrain' | 'mapNumber'
  >;
  readonly players?: ISkirmishLaunchConfig['player']['units'];
}) {
  mockScaffolds.length = 0;
  const base = makeEncounter(options.optionalRules ?? []);
  const encounter: IEncounter = {
    ...base,
    mapConfig: {
      ...base.mapConfig,
      conditions: options.conditions,
      minefields: options.minefieldSetting,
      hiddenInformation: options.hiddenInformation,
      board: options.board,
      origin: options.origin,
      mapNumber: options.mapNumber,
      ...options.map,
    },
    ...(options.victoryConditions && {
      victoryConditions: options.victoryConditions,
    }),
  };
  const setInteractiveSession = jest.fn<void, [InteractiveSession]>();
  const showToast = jest.fn();
  const push = jest.fn().mockResolvedValue(true);
  const { result } = renderHook(() =>
    usePreBattleSkirmish({
      encounter,
      router: { push } as unknown as NextRouter,
      setInteractiveSession,
      showToast,
      seedOverride: options.seedOverride,
    }),
  );
  await act(async () =>
    result.current.launchSkirmish({
      ...launcherConfig(encounter),
      ...(options.players && { player: { units: options.players } }),
      minefields: options.minefields,
    }),
  );
  return { setInteractiveSession, showToast, push };
}

async function launch(
  options: Parameters<typeof attemptLaunch>[0],
): Promise<{ live: IGameSession; scaffold: IGameSession }> {
  const { setInteractiveSession, showToast } = await attemptLaunch(options);
  expect(showToast).not.toHaveBeenCalledWith(
    expect.objectContaining({ variant: 'error' }),
  );
  expect(setInteractiveSession).toHaveBeenCalledTimes(1);
  expect(mockScaffolds).toHaveLength(1);
  return {
    live: setInteractiveSession.mock.calls[0][0].getSession(),
    scaffold: mockScaffolds[0],
  };
}

function firstDraws(seed: number): number[] {
  const random = new SeededRandom(seed);
  return [random.next(), random.next(), random.next()];
}

afterEach(() => jest.restoreAllMocks());

describe('skirmish launch opening', () => {
  it('keeps a uint32 player seed override unchanged on both openings', async () => {
    const { live, scaffold } = await launch({ seedOverride: 123_456 });
    expect(live.config.seed).toBe(123_456);
    expect(scaffold.config.seed).toBe(123_456);
  });

  it.each([
    ['negative', -1, 4_294_967_295],
    ['above uint32', 4_294_967_296 + 77, 77],
  ])(
    'records the uint32 SeededRandom uses for a %s override',
    async (_label, override, expected) => {
      const { live, scaffold } = await launch({ seedOverride: override });
      expect(live.config.seed).toBe(expected);
      expect(scaffold.config.seed).toBe(expected);
      expect(battleSeedSchema.parse(live.config.seed)).toBe(expected);
      expect(firstDraws(live.config.seed as number)).toEqual(
        firstDraws(override),
      );
    },
  );

  it('records the uint32 SeededRandom uses for the clock seed', async () => {
    const now = 1_765_432_100_123;
    jest.spyOn(Date, 'now').mockReturnValue(now);
    const { live, scaffold } = await launch({});
    expect(live.config.seed).toBe(now >>> 0);
    expect(scaffold.config.seed).toBe(live.config.seed);
    expect(battleSeedSchema.parse(live.config.seed)).toBe(now >>> 0);
    expect(firstDraws(live.config.seed as number)).toEqual(firstDraws(now));
  });

  it('keeps coordinate-authored scenario state on the interactive opening', async () => {
    const minefields = {
      '1,0': { type: 'conventional', damagePerLeg: 7, source: 'scenario' },
    } as const;
    const { live, scaffold } = await launch({ seedOverride: 5, minefields });
    for (const session of [scaffold, live]) {
      expect(opening(session).minefields).toEqual(minefields);
      expect(session.currentState.minefields).toEqual(minefields);
    }
  });

  it('lays the fields the encounter asks for, and none without the setting', async () => {
    const { live } = await launch({
      seedOverride: 5,
      minefieldSetting: { count: 8, density: 10 },
    });
    expect(Object.keys(live.currentState.minefields ?? {})).toHaveLength(8);
    const plain = await launch({ seedOverride: 5 });
    expect(plain.live.currentState.minefields).toBeUndefined();
  });

  it('hides the enemy as the encounter asks for, and nothing without the setting', async () => {
    const { live, scaffold } = await launch({
      hiddenInformation: 'contact',
      map: { radius: 5, terrain: TerrainPreset.Clear },
    });
    for (const { config } of [live, scaffold])
      expect(config).toMatchObject({
        fogOfWar: true,
        fogDetail: 'contact',
        // On so small a map one hex in would leave them in sensor range.
        deployRow: 5,
      });
    const plain = await launch({});
    expect(plain.live.config.fogOfWar).toBeUndefined();
    expect(plain.live.config.deployRow).toBeUndefined();
  });

  it.each([undefined, 7])(
    'records the launched grid terrain of map %s on both openings',
    async (mapNumber) => {
      const { live, scaffold } = await launch({ seedOverride: 5, mapNumber });
      const expected = seedHexTerrainFromGrid(
        createGridFromTerrainPreset(8, TerrainPreset.Rough, mapNumber),
      );
      expect(expected.length).toBeGreaterThan(0);
      expect(opening(live).hexTerrain).toEqual(expected);
      expect(opening(scaffold).hexTerrain).toEqual(expected);
    },
  );

  it('fights on the loaded board instead of the preset, and records it', async () => {
    const board = {
      name: 'Ridge',
      radius: 8,
      width: 17,
      height: 17,
      hexesOutside: 72,
      hexes: [
        {
          coordinate: { q: 0, r: 0 },
          elevation: 2,
          features: [{ type: TerrainType.Water, level: 0 }],
        },
      ],
      leftOut: [],
      simplified: [],
    };
    const { live, scaffold } = await launch({ seedOverride: 5, board });
    for (const session of [scaffold, live]) {
      expect(opening(session).hexTerrain).toEqual(board.hexes);
    }
    expect(createRecoveredGridFromSession(live).hexes).toEqual(
      createEncounterGrid({ radius: 8, board }).hexes,
    );
  });

  it('starts nobody in water on a generated map, and as ever on the same board without its origin', async () => {
    const { board, origin } = wetValley();
    const map = { radius: board.radius, terrain: TerrainPreset.Clear };
    const made = await launch({ seedOverride: 5, map, board, origin });
    expect(wetStarts(made.live.events)).toEqual([]);
    const loaded = await launch({ seedOverride: 5, map, board });
    expect(wetStarts(loaded.live.events)).toHaveLength(1);
    expect(opening(loaded.live).units.every(({ startHex }) => !startHex)).toBe(
      true,
    );
  });

  it('records the configured scenario flags and nothing else', async () => {
    const flags = ['tacops_los1', 'tacops_trip_attack'];
    const { live, scaffold } = await launch({
      seedOverride: 5,
      optionalRules: flags,
    });
    expect(live.config.optionalRules).toEqual(flags);
    expect(scaffold.config.optionalRules).toEqual(flags);
    expect(() => validateBattleFlags(live.config.optionalRules)).not.toThrow();
  });

  it('refuses a flag that would set a battle choice before publishing', async () => {
    const { setInteractiveSession, showToast, push } = await attemptLaunch({
      seedOverride: 5,
      optionalRules: ['rangedPenaltyPerWound:2'],
    });
    expect(setInteractiveSession).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith({
      message:
        'optionalRules cannot set a battle choice: rangedPenaltyPerWound:2',
      variant: 'error',
    });
  });

  it('records no flags when the encounter configures none', async () => {
    const { live, scaffold } = await launch({ seedOverride: 5 });
    expect(live.config.optionalRules).toEqual([]);
    expect(scaffold.config.optionalRules).toEqual([]);
  });

  it('plays 30 turns when the encounter sets no turn limit', async () => {
    const { live, scaffold } = await launch({ seedOverride: 5 });
    expect(live.config.turnLimit).toBe(30);
    expect(scaffold.config.turnLimit).toBe(30);
  });

  it('launches with the encounter’s victory condition and turn limit', async () => {
    const { live, scaffold } = await launch({
      seedOverride: 5,
      victoryConditions: [
        { type: VictoryConditionType.Cripple, threshold: 50 },
        { type: VictoryConditionType.TurnLimit, turnLimit: 15 },
      ],
    });
    expect(live.config.turnLimit).toBe(15);
    expect(live.currentState.crippleVictory?.threshold).toBe(50);
    expect(scaffold.config.victoryConditions).toEqual(
      live.config.victoryConditions,
    );
  });

  it('launches with Force Enemy Retreat as a condition the battle judges', async () => {
    const { live } = await launch({
      seedOverride: 5,
      victoryConditions: [{ type: VictoryConditionType.Retreat }],
    });
    expect(live.currentState.retreatVictory).toBe(true);
    expect(forcedWithdrawalApplies(live.config)).toBe(true);
  });

  it('launches in the light, weather and gravity the encounter chose', async () => {
    const conditions = battleConditions({
      light: 'moonless',
      blowingSand: true,
      gravity: 0.8,
    });
    const { live } = await launch({ seedOverride: 5, conditions });
    expect(live.config.environmentalConditions).toEqual(conditions);
    expect(conditions.wind).toBe('moderate');
  });

  it('records the same producer version and defaults on both openings', async () => {
    const { live, scaffold } = await launch({ seedOverride: 5 });
    expect(opening(live).replayFidelityVersion).toBe(
      CURRENT_REPLAY_FIDELITY_VERSION,
    );
    expect(opening(scaffold).replayFidelityVersion).toBe(
      CURRENT_REPLAY_FIDELITY_VERSION,
    );
    expect(live.config.houseRules).toEqual(STANDALONE_HOUSE_RULES);
    expect(scaffold.config.houseRules).toEqual(STANDALONE_HOUSE_RULES);
    expect(scaffold.config.mapRadius).toBe(live.config.mapRadius);
    expect(live.config.campaignId ?? null).toBeNull();
  });
});

describe('the start hexes the map preview marks', () => {
  const tanks = ['vehicles:a', 'vehicles:b'].map(selection);
  const places = (
    units: readonly { side: GameSide; position: IHexCoordinate }[],
  ) => units.map(({ side, position: { q, r } }) => `${side} ${q},${r}`).sort();
  const preview = async (
    player: ISkirmishLaunchConfig['player']['units'],
    opponent: ISkirmishLaunchConfig['player']['units'],
    hiddenInformation?: IEncounter['mapConfig']['hiddenInformation'],
  ) => {
    const { result } = renderHook(() =>
      useSkirmishStarts(player, opponent, 2, hiddenInformation),
    );
    const before = result.current;
    if (player.length + opponent.length > 0)
      await waitFor(() => expect(result.current).not.toBe(before));
    return result.current;
  };

  it('are those of the battle, also for a tank that had to move', async () => {
    const mission = { kind: 'convoy', attacker: 'opponent' } as const;
    const opponents = [selection('marauder-mad-3r')];
    const startsOn = await preview(tanks, opponents);

    for (const mapNumber of [4, 15, 16]) {
      const map = { radius: 12, terrain: TerrainPreset.HeavyWoods, mapNumber };
      const { live } = await launch({
        seedOverride: 5,
        map,
        players: tanks,
        victoryConditions: [{ type: VictoryConditionType.Mission, mission }],
      });
      expect(opening(live).config.deployRow).toBe(11);
      expect(
        places(startsOn(createEncounterGrid({ ...map, mission }), mission)),
      ).toEqual(places(Object.values(live.currentState.units)));
      expect(opening(live).units.some(({ startHex }) => startHex)).toBe(true);
    }
  });

  it('are those of a convoy battle with hidden information, and so is the road', async () => {
    const mission = { kind: 'convoy', attacker: 'opponent' } as const;
    const map = { radius: 5, terrain: TerrainPreset.HeavyWoods };
    const hiddenInformation = 'exact';
    const startsOn = await preview(
      tanks,
      [selection('marauder-mad-3r')],
      hiddenInformation,
    );
    const { live } = await launch({
      seedOverride: 5,
      map,
      players: tanks,
      hiddenInformation,
      victoryConditions: [{ type: VictoryConditionType.Mission, mission }],
    });
    const grid = createEncounterGrid({ ...map, mission, deployRow: 5 });
    expect(grid).not.toEqual(createEncounterGrid({ ...map, mission }));
    expect(opening(live).hexTerrain).toEqual(seedHexTerrainFromGrid(grid));
    expect(places(startsOn(grid, mission))).toEqual(
      places(Object.values(live.currentState.units)),
    );
  });

  it('are those of two units a side until one is picked', async () => {
    const grid = createEncounterGrid({ radius: 8 });
    const starts = async (players: typeof tanks) =>
      places((await preview(players, []))(grid, undefined));
    expect(await starts([])).toEqual([
      'opponent -1,-5',
      'opponent -2,-5',
      'player -1,5',
      'player -2,5',
    ]);
    expect(await starts(tanks.slice(0, 1))).toEqual([
      'opponent -1,-5',
      'opponent -2,-5',
      'player -2,5',
    ]);
  });
});
