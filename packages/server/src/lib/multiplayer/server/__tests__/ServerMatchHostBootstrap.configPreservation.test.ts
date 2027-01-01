import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import {
  historicalBattleEvents,
  openingOf,
} from '@/utils/gameplay/__tests__/historicalBattle';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import {
  buildMatchHostBootstrapFromMeta,
  DEFAULT_SERVER_RANDOM_SEED,
  recoverStoredMatchSession,
} from '../matchUnitBootstrap';
import { buildHostSession } from '../ServerMatchHostBootstrap';
import { runtimeContextOf } from './bootstrapRuntime.test-helpers';

/** A linked battle opens only with the campaign's authorized rules. */
const BOUND_RULES: RecordedHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 2,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
};

function makeMatchMeta(overrides: Partial<IMatchMeta> = {}): IMatchMeta {
  const now = '2026-12-12T00:00:00.000Z';
  return {
    matchId: 'mp-config-r4a',
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_guest'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_guest', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: {
      mapRadius: 6,
      turnLimit: 12,
      fogOfWar: false,
      optionalRules: ['tacops_los1', 'tacops_leg_damage'],
      contractId: 'contract-42',
      scenarioId: 'scenario-9',
      encounterId: 'encounter-7',
    },
    unitBootstrap: [],
    ...overrides,
  };
}

/** As the co-op create path stores it: the campaign's rules bound at creation. */
function withBoundRules(overrides: Partial<IMatchMeta>): IMatchMeta {
  const meta = makeMatchMeta(overrides);
  return { ...meta, config: { ...meta.config, houseRules: BOUND_RULES } };
}

describe('R4a server host bootstrap config preservation and trust boundary', () => {
  it('takes infantry tunnels where two sides fight and each unit has a player', async () => {
    const open = (overrides: Partial<IMatchMeta> = {}) => {
      const meta = makeMatchMeta(overrides);
      return buildMatchHostBootstrapFromMeta({
        ...meta,
        config: { ...meta.config, optionalRules: [MEKSTATION_TUNNELS] },
      });
    };
    await expect(open()).resolves.toMatchObject({
      optionalRules: [MEKSTATION_TUNNELS],
    });
    await expect(
      open({
        unitBootstrap: [GameSide.Player, GameSide.Opponent, GameSide.Third].map(
          (side) => ({
            unitId: side,
            unitRef: 'atlas-as7-d',
            side,
          }),
        ),
      }),
    ).rejects.toThrow('Tunnels need a battle of two sides.');
    await expect(
      open({ coopCampaign: { campaignId: 'campaign-coop-1' } as never }),
    ).rejects.toThrow('Tunnels need a player for every unit.');
  });

  it('preserves authorized optionalRules and linkage from meta through bootstrap and GameCreated', async () => {
    const meta = withBoundRules({
      coopMission: {
        campaignId: 'campaign-coop-1',
        sessionId: 'session-1',
        missionId: 'mission-1',
        acceptedHead: {
          branchId: 'main',
          revision: 3,
          effectiveGeneration: 1,
        },
        requestFingerprint: 'fp-1',
      },
    });

    const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
      diceSeed: 4242,
    });
    const { session } = buildHostSession(bootstrap);
    const live = session.getSession();
    const createdConfig = openingOf(live.events).config;

    const opened = {
      optionalRules: ['tacops_los1', 'tacops_leg_damage'],
      campaignId: 'campaign-coop-1',
      contractId: 'contract-42',
      scenarioId: 'scenario-9',
      encounterId: 'encounter-7',
    };
    expect(live.config).toMatchObject(opened);
    expect(createdConfig).toMatchObject(opened);
    expect(createdConfig.houseRules).toEqual(BOUND_RULES);
    // Trust boundary: debug diceSeed never leaks into persisted GameCreated
    // config.seed. Producer 3 records the public simulation seed instead.
    expect(live.config.seed).toBe(DEFAULT_SERVER_RANDOM_SEED);
    expect(createdConfig.seed).toBe(DEFAULT_SERVER_RANDOM_SEED);
    expect(createdConfig.seed).not.toBe(4242);
  });

  it('opens the battle with the encounter’s Cripple or retreat condition', async () => {
    const meta = makeMatchMeta();
    const open = async (config: Partial<IMatchMeta['config']>) => {
      const bootstrap = await buildMatchHostBootstrapFromMeta({
        ...meta,
        config: { ...meta.config, ...config },
      });
      return buildHostSession(bootstrap).session.getSession().currentState;
    };
    const cripple = await open({ crippleThreshold: 40 });
    expect(cripple.crippleVictory).toMatchObject({ threshold: 40 });
    expect((await open({ forceRetreat: true })).retreatVictory).toBe(true);
    // An encounter may carry both, and each ends the battle on its own.
    const both = await open({ crippleThreshold: 40, forceRetreat: true });
    expect(both.crippleVictory).toMatchObject({ threshold: 40 });
    expect(both.retreatVictory).toBe(true);
    const plain = await open({});
    expect(plain.crippleVictory).toBeUndefined();
    expect(plain.retreatVictory).toBeUndefined();
  });

  it('drops smuggled unauthorized fields on meta.config and isolates caller array mutation', async () => {
    const mutableRules = ['tacops_los1'];
    const smuggledConfig = {
      mapRadius: 5,
      turnLimit: 8,
      optionalRules: mutableRules,
      contractId: 'contract-1',
      scenarioId: 'scenario-1',
      encounterId: 'encounter-1',
      // Unauthorized/smuggled runtime keys not accepted on IMatchConfig:
      seed: 999999,
      campaignId: 'spoofed-campaign',
      forcedWithdrawal: true,
      victoryConditions: ['smuggled_win'],
      injectedAuthorityField: 'nope',
      houseRules: BOUND_RULES,
    } as unknown as IMatchMeta['config'];

    const meta = makeMatchMeta({
      config: smuggledConfig,
      coopCampaign: {
        campaignId: 'authorized-campaign',
        state: {} as never,
      },
    });

    const bootstrap = await buildMatchHostBootstrapFromMeta(meta);
    mutableRules.push('mutated-after-bootstrap');
    const { session } = buildHostSession(bootstrap);
    const liveConfig = session.getSession().config;

    expect(liveConfig.optionalRules).toEqual(['tacops_los1']);
    expect(liveConfig.campaignId).toBe('authorized-campaign');
    // The smuggled seed is dropped; the recorded seed is the producer's.
    expect(liveConfig.seed).toBe(DEFAULT_SERVER_RANDOM_SEED);
    expect(liveConfig.houseRules).toEqual(BOUND_RULES);
    expect(liveConfig.forcedWithdrawal).toBeUndefined();
    expect(liveConfig.victoryConditions).toEqual(['elimination']);
    expect(liveConfig).not.toHaveProperty('injectedAuthorityField');
  });

  it.each(['current', 'legacy'] as const)(
    'preserves authorized config and outcome linkage across server restart hydration and resume (%s opening)',
    async (producer) => {
      const meta = withBoundRules({
        coopMission: {
          campaignId: 'campaign-resume-1',
          sessionId: 'session-resume-1',
          missionId: 'mission-resume-1',
          acceptedHead: {
            branchId: 'main',
            revision: 5,
            effectiveGeneration: 1,
          },
          requestFingerprint: 'fp-resume-1',
        },
      });
      const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
        diceSeed: 1337,
      });
      const { session: initial } = buildHostSession(bootstrap);

      // Round-trip through JSON serialization as DurableMatchStore does.
      // `legacy` is the same launch as a retained recording.
      const written: IGameEvent[] = JSON.parse(
        JSON.stringify(initial.getSession().events),
      );
      const persistedEvents =
        producer === 'current' ? written : historicalBattleEvents(written);
      const hydrated = hydrateGameSessionFromEvents(
        meta.matchId,
        persistedEvents,
      );
      const recovered = await recoverStoredMatchSession(hydrated, meta);
      const ctx = runtimeContextOf(recovered);

      if (producer === 'current') {
        expect(recovered.getSession().config.seed).toBe(
          DEFAULT_SERVER_RANDOM_SEED,
        );
        expect(recovered.getSession().config.houseRules).toEqual(BOUND_RULES);
      } else {
        expect(Object.hasOwn(recovered.getSession().config, 'seed')).toBe(
          false,
        );
        expect(Object.hasOwn(recovered.getSession().config, 'houseRules')).toBe(
          false,
        );
      }

      // A stored producer 3 match rolls only on its trusted host's dice; its
      // recorded seed is public. A legacy match keeps the recorded reseed rule.
      const rolling = await recoverStoredMatchSession(hydrated, meta);
      if (producer === 'current') {
        expect(() => rolling.advancePhase()).toThrow(
          'A recovered match rolls only on its trusted host dice',
        );
      } else {
        expect(() => rolling.advancePhase()).not.toThrow();
      }

      expect(recovered.getSession().config.optionalRules).toEqual([
        'tacops_los1',
        'tacops_leg_damage',
      ]);
      expect(ctx.gameConfig.optionalRules).toEqual([
        'tacops_los1',
        'tacops_leg_damage',
      ]);
      expect(ctx.gameConfig.campaignId).toBe('campaign-resume-1');
      expect(ctx.gameConfig.contractId).toBe('contract-42');
      expect(ctx.gameConfig.scenarioId).toBe('scenario-9');
      expect(ctx.gameConfig.encounterId).toBe('encounter-7');

      recovered.concede(GameSide.Player);
      const outcome = recovered.getOutcome({
        capturedAt: '2026-12-12T12:00:00.000Z',
      });
      expect(outcome.contractId).toBe('contract-42');
      expect(outcome.scenarioId).toBe('scenario-9');
    },
  );

  it('keeps legacy defaults when direct buildHostSession omits optional config fields', () => {
    const units: readonly IGameUnit[] = [];
    const { session } = buildHostSession({
      mapRadius: 4,
      turnLimit: 6,
      random: new SeededRandom(7),
      grid: createMinimalGrid(4),
      playerUnits: [],
      opponentUnits: [],
      gameUnits: units,
      diceSeed: 7,
    });
    const config = session.getSession().config;
    expect(config.optionalRules).toEqual([]);
    expect(config.victoryConditions).toEqual(['elimination']);
    expect(config.campaignId).toBeNull();
    expect(config.contractId).toBeNull();
    expect(config.scenarioId).toBeNull();
    expect(config.encounterId).toBeNull();
    // Producer 3 records the simulation seed and the standalone rules.
    expect(config.seed).toBe(new SeededRandom(7).snapshot() >>> 0);
    expect(config.houseRules).toEqual(STANDALONE_HOUSE_RULES);
  });
});
