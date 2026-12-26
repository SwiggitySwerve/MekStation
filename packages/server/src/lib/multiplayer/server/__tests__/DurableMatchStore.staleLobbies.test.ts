/**
 * A lobby that never started is removed a week after its last change. A match
 * that was played, is being played, or belongs to a co-op campaign is kept.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';

import { DurableMatchStore } from '../DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '../getDefaultMatchStore';
import { STALE_LOBBY_AGE_MS } from '../matchDatabaseFile';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
} from '../MatchHostRegistry';
import { buildMatchHostBootstrapFromMeta } from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';

const CREATED = '2026-01-01T00:00:00.000Z';
const NOW = Date.parse(CREATED) + STALE_LOBBY_AGE_MS + 1;

function meta(matchId: string, over: Partial<IMatchMeta> = {}): IMatchMeta {
  return {
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1'],
    sideAssignments: [{ playerId: 'p1', side: 'player' }],
    status: 'lobby',
    createdAt: CREATED,
    updatedAt: CREATED,
    config: { mapRadius: 8, turnLimit: 20 },
    ...over,
  };
}

function event(
  matchId: string,
  sequence: number,
  type: GameEventType,
): IGameEvent {
  return {
    id: `${matchId}-${sequence}`,
    gameId: matchId,
    sequence,
    timestamp: CREATED,
    type,
    turn: 0,
    phase: GamePhase.Initiative,
    payload: { fromPhase: GamePhase.Initiative, toPhase: GamePhase.Movement },
  } as unknown as IGameEvent;
}

/** The `GameCreated` and `GameStarted` a new host stores for its lobby. */
const opening = (): readonly IGameEvent[] =>
  startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 20,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [],
    ),
    GameSide.Player,
  ).events;

const count = (store: DurableMatchStore, table: string): number =>
  (
    store.getDatabase().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
      n: number;
    }
  ).n;

describe('removeStaleLobbies', () => {
  let store: DurableMatchStore;
  beforeEach(() => {
    store = new DurableMatchStore({ path: ':memory:' });
  });
  afterEach(() => {
    _resetMatchHostRegistry();
    _resetDefaultMatchStore();
    store.close();
  });

  it('removes a week-old lobby with its rows, and only past the week', async () => {
    await store.createMatch(meta('old'), opening());
    // Appending bumps updated_at; put it back.
    store
      .getDatabase()
      .prepare('UPDATE mp_matches SET updated_at = ?')
      .run(CREATED);
    expect(store.removeStaleLobbies(NOW - 1)).toBe(0);
    expect(store.removeStaleLobbies(NOW)).toBe(1);
    expect(store.size()).toBe(0);
    expect(count(store, 'mp_match_events')).toBe(0);
    expect(count(store, 'mp_match_records')).toBe(0);
  });

  it.each<[string, Partial<IMatchMeta>]>([
    ['a young lobby', { updatedAt: new Date(NOW).toISOString() }],
    ['a running match', { status: 'active' }],
    [
      'a co-op campaign session',
      { coopCampaign: { campaignId: 'c' } as IMatchMeta['coopCampaign'] },
    ],
    [
      'a co-op mission',
      { coopMission: { campaignId: 'c' } as IMatchMeta['coopMission'] },
    ],
  ])('keeps %s', async (_name, over) => {
    await store.createMatch(meta('kept', over));
    expect(store.removeStaleLobbies(NOW)).toBe(0);
    expect(store.size()).toBe(1);
  });

  // Nothing refers back to such a lobby: the hosted encounter link takes only
  // an active co-op mission.
  it.each(['encounterId', 'contractId', 'scenarioId'])(
    'removes a lobby that names an %s',
    async (key) => {
      await store.createMatch(
        meta('named', {
          config: { mapRadius: 8, turnLimit: 20, [key]: 'x' },
        }),
      );
      expect(store.removeStaleLobbies(NOW)).toBe(1);
      expect(store.size()).toBe(0);
    },
  );

  it('keeps a finished match', async () => {
    await store.createMatch(meta('done', { status: 'active' }));
    await store.closeMatch('done');
    expect(
      store.removeStaleLobbies(Date.now() + 100 * STALE_LOBBY_AGE_MS),
    ).toBe(0);
    expect(store.size()).toBe(1);
  });

  it('keeps a lobby that holds more than the opening', async () => {
    await store.createMatch(meta('played'), [
      ...opening(),
      event('played', 2, GameEventType.PhaseChanged),
    ]);
    expect(store.removeStaleLobbies(NOW)).toBe(0);
    expect(store.size()).toBe(1);
  });

  it('removes a lobby holding the opening a real host stored', async () => {
    await store.createMatch(meta('hosted'));
    const host = ServerMatchHost.create(
      'hosted',
      store,
      await buildMatchHostBootstrapFromMeta(meta('hosted')),
    );
    await host.whenOpeningSaved();
    expect(count(store, 'mp_match_events')).toBeGreaterThan(0);
    expect(store.removeStaleLobbies(Date.now() + 2 * STALE_LOBBY_AGE_MS)).toBe(
      1,
    );
  });

  it('runs at server start', async () => {
    await store.createMatch(meta('old'));
    await store.createMatch(
      meta('young', { updatedAt: new Date().toISOString() }),
    );
    _setDefaultMatchStoreForTests(store);
    await bootstrapMultiplayerServer();
    expect((await store.listMatches()).map((m) => m.matchId)).toEqual([
      'young',
    ]);
  });

  it('does not stop the server start when it fails', async () => {
    const failing = jest.fn(() => {
      throw new Error('disk full');
    });
    store.removeStaleLobbies = failing;
    _setDefaultMatchStoreForTests(store);
    await expect(bootstrapMultiplayerServer()).resolves.toMatchObject({
      failed: 0,
    });
    expect(failing).toHaveBeenCalledTimes(1);
  });
});
