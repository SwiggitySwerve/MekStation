/** @spec openspec/specs/game-session-management/spec.md */
import type { IInteractiveSessionRuntimeContext } from '@/engine/InteractiveSession.runtime';
import type { IWeapon } from '@/simulation/ai/types';
import type { IEnvironmentalConditions } from '@/types/gameplay/EnvironmentalConditions';
import type {
  IGameConfig,
  IGameEvent,
  IGameSession,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

jest.mock('../adapters/CompendiumAdapter', () => {
  const mockAdaptUnit = jest.fn();
  return {
    adaptUnit: mockAdaptUnit,
    __mockAdaptUnit: mockAdaptUnit,
  };
});

import {
  _resetCombatOutcomeBus,
  subscribeToCombatOutcome,
} from '@/engine/combatOutcomeBus';
import { GameEngine } from '@/engine/GameEngine';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { Facing, GameSide, LockState, MovementType } from '@/types/gameplay';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';
import { defaultD6Roller } from '@/utils/gameplay/diceTypes';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import type { IAdaptedUnit } from '../types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const adapterModule = require('../adapters/CompendiumAdapter') as {
  __mockAdaptUnit: jest.Mock;
};
const mockAdaptUnit = adapterModule.__mockAdaptUnit;

interface IInspectableSession {
  readonly gameConfig: IGameConfig;
  readonly runtimeContext: IInteractiveSessionRuntimeContext;
}

function inspectSession(session: InteractiveSession): IInspectableSession {
  return session as unknown as IInspectableSession;
}

function makeWeapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function makeAdaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -2 } : { q: 0, r: 2 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    startingInternalStructure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [makeWeapon(`${id}-ml`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function makeUnits(): readonly IGameUnit[] {
  return [
    {
      id: 'unit-p1',
      name: 'Atlas',
      side: GameSide.Player,
      unitRef: 'unit-p1',
      pilotRef: 'pilot-p1',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'unit-o1',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'unit-o1',
      pilotRef: 'pilot-o1',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

const FULL_ENV: IEnvironmentalConditions = {
  light: 'dusk',
  precipitation: 'light_rain',
  fog: 'light_fog',
  blowingSand: false,
  wind: 'moderate',
  gravity: 1.2,
  atmosphere: 'thin',
  temperature: 'extreme_heat',
};

/** The campaign's authorized selection, as the launch adapter binds it. */
const CAMPAIGN_RULES = reviewHouseRules({
  ...DEFAULT_HOUSE_RULES_DRAFT,
  revision: 4,
  overrides: { hullDownCover: 'stack', rangedPenaltyPerWound: 0 },
}).recorded;

function makeFullConfig(): IGameConfig {
  return {
    houseRules: CAMPAIGN_RULES,
    mapRadius: 6,
    turnLimit: 12,
    victoryConditions: ['elimination', 'objective'],
    optionalRules: ['maxtech-heat-scale', 'tacops_los1'],
    neuralInterfaceMode: 'vdni',
    fogOfWar: true,
    environmentalConditions: FULL_ENV,
    encounterId: 'enc-99',
    campaignId: 'camp-77',
    contractId: 'cont-55',
    scenarioId: 'scen-33',
    forcedWithdrawal: true,
    seed: 20261212,
  };
}

function makePersistedFullSession(): IGameSession {
  const created = createGameSession(makeFullConfig(), makeUnits(), {
    quickMeta: { bvTotal: 3200 },
  });
  const started = startGame(created, GameSide.Player);
  const serialized = JSON.parse(JSON.stringify(started.events)) as IGameEvent[];
  serialized[0] = { ...serialized[0], timestamp: '2026-12-10T01:02:03.000Z' };
  return hydrateGameSessionFromEvents(started.id, serialized);
}

function normalizeEvents(events: readonly IGameEvent[]): readonly unknown[] {
  return events.map(({ id: _id, timestamp: _timestamp, ...rest }) => rest);
}

describe('R4b InteractiveSession recovery config and linkage synchronization', () => {
  beforeEach(() => {
    mockAdaptUnit.mockReset();
    mockAdaptUnit.mockImplementation(
      async (unitRef: string, options: { side: GameSide }) =>
        makeAdaptedUnit(unitRef, options.side),
    );
  });

  afterEach(() => {
    _resetCombatOutcomeBus();
  });

  it('keeps runtimeContext.gameConfig and linkage synchronized across fromSession, fromHydratedSession, and fromSessionAsync', async () => {
    const persisted = makePersistedFullSession();
    const expectedConfig = makeFullConfig();

    const viaSync = InteractiveSession.fromSession(persisted, defaultD6Roller);
    const viaHydrated = InteractiveSession.fromHydratedSession(persisted, {
      random: new SeededRandom(expectedConfig.seed!),
      d6Roller: defaultD6Roller,
      playerUnits: [makeAdaptedUnit('unit-p1', GameSide.Player)],
      opponentUnits: [makeAdaptedUnit('unit-o1', GameSide.Opponent)],
    });
    const viaAsync = await InteractiveSession.fromSessionAsync(persisted);

    for (const recovered of [viaSync, viaHydrated, viaAsync]) {
      const inspected = inspectSession(recovered);
      expect(recovered.getSession().events[0].payload).toMatchObject({
        replayFidelityVersion: 3,
        config: { campaignId: 'camp-77', houseRules: CAMPAIGN_RULES },
      });
      expect(recovered.getState().rangedRules).toEqual(CAMPAIGN_RULES.values);
      expect(inspected.runtimeContext.startedAt).toBe(
        '2026-12-10T01:02:03.000Z',
      );
      expect(inspected.gameConfig).toEqual(expectedConfig);
      expect(inspected.runtimeContext.gameConfig).toEqual(expectedConfig);
      expect(inspected.runtimeContext.linkage).toEqual({
        campaignId: 'camp-77',
        contractId: 'cont-55',
        scenarioId: 'scen-33',
        encounterId: 'enc-99',
        quickMeta: { bvTotal: 3200 },
      });
    }
  });

  it('preserves campaign contractId and scenarioId in published CombatOutcomeReady and getOutcome after recovery', async () => {
    const persisted = makePersistedFullSession();
    const published: Array<{
      contractId: string | null;
      scenarioId: string | null;
    }> = [];
    subscribeToCombatOutcome((evt) => {
      published.push({
        contractId: evt.outcome.contractId,
        scenarioId: evt.outcome.scenarioId,
      });
    });

    const recovered = await InteractiveSession.fromSessionAsync(persisted);
    recovered.concede(GameSide.Player);
    const outcome = recovered.getOutcome({
      capturedAt: '2026-12-12T00:00:00.000Z',
    });

    expect(outcome.contractId).toBe('cont-55');
    expect(outcome.scenarioId).toBe('scen-33');
    expect(published).toEqual([
      { contractId: 'cont-55', scenarioId: 'scen-33' },
    ]);
  });

  it('exact resume: two seeded recoveries with optionalRules and linkage continue identically and keep full runtimeContext.gameConfig', async () => {
    const source = new GameEngine({
      seed: 884422,
      mapRadius: 6,
      turnLimit: 4,
      optionalRules: ['maxtech-heat-scale', 'tacops_los1'],
      victoryConditions: ['elimination'],
      houseRules: CAMPAIGN_RULES,
    }).createInteractiveSession(
      [makeAdaptedUnit('unit-p1', GameSide.Player)],
      [makeAdaptedUnit('unit-o1', GameSide.Opponent)],
      makeUnits(),
      {
        campaignId: 'camp-exact',
        contractId: 'cont-exact',
        scenarioId: 'scen-exact',
        encounterId: 'enc-exact',
      },
    );
    source.advancePhase();
    const persisted = hydrateGameSessionFromEvents(
      source.getSession().id,
      JSON.parse(JSON.stringify(source.getSession().events)) as IGameEvent[],
    );

    const recoveredA = await InteractiveSession.fromSessionAsync(persisted);
    const recoveredB = await InteractiveSession.fromSessionAsync(persisted);

    expect(inspectSession(recoveredA).runtimeContext.gameConfig).toMatchObject({
      campaignId: 'camp-exact',
      contractId: 'cont-exact',
      scenarioId: 'scen-exact',
      encounterId: 'enc-exact',
      optionalRules: ['maxtech-heat-scale', 'tacops_los1'],
      seed: 884422,
      houseRules: CAMPAIGN_RULES,
    });

    // The uninterrupted battle runs the same driver: each reload continues it.
    for (const recovered of [source, recoveredA, recoveredB]) {
      let guard = 0;
      while (!recovered.isGameOver() && guard < 60) {
        recovered.runAITurn(GameSide.Player);
        recovered.runAITurn(GameSide.Opponent);
        recovered.advancePhase();
        guard += 1;
      }
      expect(recovered.isGameOver()).toBe(true);
    }

    expect(normalizeEvents(recoveredA.getSession().events)).toEqual(
      normalizeEvents(recoveredB.getSession().events),
    );
    expect(normalizeEvents(recoveredA.getSession().events)).toEqual(
      normalizeEvents(source.getSession().events),
    );
    const outcomeA = recoveredA.getOutcome({
      capturedAt: '2026-12-12T00:00:00.000Z',
    });
    const outcomeB = recoveredB.getOutcome({
      capturedAt: '2026-12-12T00:00:00.000Z',
    });
    expect({
      ...outcomeA,
      report: { ...outcomeA.report, log: normalizeEvents(outcomeA.report.log) },
    }).toEqual({
      ...outcomeB,
      report: { ...outcomeB.report, log: normalizeEvents(outcomeB.report.log) },
    });
    expect(outcomeA.contractId).toBe('cont-exact');
    expect(outcomeA.scenarioId).toBe('scen-exact');
  });

  it('trust boundary: refuses a current recorded opening whose adopted config was altered, and clones the accepted one', () => {
    const persisted = makePersistedFullSession();
    const smuggled: IGameSession = {
      ...persisted,
      config: {
        ...persisted.config,
        smuggledExtraKey: 'must-not-enter-runtime',
      } as IGameConfig,
    };
    expect(() =>
      InteractiveSession.fromHydratedSession(smuggled, {
        random: new SeededRandom(42),
        d6Roller: defaultD6Roller,
      }),
    ).toThrow('Battle settings differ from the recorded opening');

    const mutableRules = [...persisted.config.optionalRules];
    const mutableVictory = [...persisted.config.victoryConditions];
    const mutableEnv = { ...persisted.config.environmentalConditions! };
    const recovered = InteractiveSession.fromHydratedSession(
      {
        ...persisted,
        config: {
          ...persisted.config,
          optionalRules: mutableRules,
          victoryConditions: mutableVictory,
          environmentalConditions: mutableEnv,
        },
      },
      { random: new SeededRandom(42), d6Roller: defaultD6Roller },
    );

    mutableRules.push('mutated-rule');
    mutableVictory.push('mutated-victory');
    (mutableEnv as { gravity: number }).gravity = 99;

    const runtimeCfg = inspectSession(recovered).runtimeContext.gameConfig;
    expect(runtimeCfg).toEqual(makeFullConfig());
  });

  it('trust boundary: strips unknown smuggled keys from a historical linked save and clones mutable arrays/objects', () => {
    const current = makePersistedFullSession();
    const persisted = hydrateGameSessionFromEvents(
      current.id,
      historicalBattleEvents(current.events),
    );
    expect(persisted.events[0].payload).toMatchObject({
      replayFidelityVersion: 2,
      config: { campaignId: 'camp-77' },
    });
    expect(persisted.config.houseRules).toBeUndefined();
    const mutableRules = ['tacops_los1'];
    const mutableVictory = ['elimination'];
    const mutableEnv = { ...FULL_ENV };
    const tamperedSession: IGameSession = {
      ...persisted,
      config: {
        ...persisted.config,
        optionalRules: mutableRules,
        victoryConditions: mutableVictory,
        environmentalConditions: mutableEnv,
        smuggledExtraKey: 'must-not-enter-runtime',
      } as IGameConfig,
    };

    const recovered = InteractiveSession.fromHydratedSession(tamperedSession, {
      random: new SeededRandom(42),
      d6Roller: defaultD6Roller,
    });

    mutableRules.push('mutated-rule');
    mutableVictory.push('mutated-victory');
    (mutableEnv as { gravity: number }).gravity = 99;

    const runtimeCfg = inspectSession(recovered).runtimeContext
      .gameConfig as unknown as Record<string, unknown>;
    expect(runtimeCfg.smuggledExtraKey).toBeUndefined();
    expect(runtimeCfg.houseRules).toBeUndefined();
    expect(runtimeCfg.campaignId).toBe('camp-77');
    expect(runtimeCfg.optionalRules).toEqual(['tacops_los1']);
    expect(runtimeCfg.victoryConditions).toEqual(['elimination']);
    expect(
      (runtimeCfg.environmentalConditions as IEnvironmentalConditions).gravity,
    ).toBe(1.2);
  });
});
