/**
 * Hosted co-op encounter completion (complete-encounters-without-page 4.3-4.4).
 * A committed `GameEnded` for the linked match completes the encounter; host
 * teardown without one never does.
 */
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate } from 'node:timers';

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';

import { buildGmCombatRewindCommitDeps } from '@/api-routes/rewindCommitDeps';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { coopMissionMatchConfig } from '@/lib/campaign/coop/coopMissionMatchConfig';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getEncounterRepository,
  resetEncounterRepository,
} from '@/services/encounter/EncounterRepository';
import { linkHostedEncounter } from '@/services/encounter/HostedEncounterLink';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { resetNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { EncounterStatus } from '@/types/encounter';
import { GameSide, type IGameUnit } from '@/types/gameplay';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  type IIntent,
  nowIso,
  RECONNECT_GRACE_MS,
} from '@/types/multiplayer/Protocol';
import {
  endGame,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSession';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { logger } from '@/utils/logger';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { DurableMatchStore } from '../DurableMatchStore';
import {
  _setDefaultMatchStoreForTests,
  _resetDefaultMatchStore,
} from '../getDefaultMatchStore';
import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import {
  markMatchCompleted,
  readEffectiveCommittedEvents,
  repairHostedEncounterCompletions,
} from '../matchCompletion';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
} from '../MatchHostRegistry';
import { recoverActiveMatches } from '../MatchRecovery';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
} from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import { buildHostSession } from '../ServerMatchHostBootstrap';
import { createPersistedHost } from './matchHostPersistence.test-helpers';
import { loseRival } from './missingRival.test-helpers';

const AT = '2026-12-14T00:00:00.000Z';
let dir: string;

function meta(matchId: string): IMatchMeta {
  return {
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1'],
    sideAssignments: [{ playerId: 'p1', side: 'player' }],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5 },
  };
}

function event(type: GameEventType, sequence: number, gameId: string) {
  return {
    id: `${gameId}-${sequence}`,
    gameId,
    sequence,
    timestamp: AT,
    turn: 1,
    phase: 'end',
    type,
    payload: {},
  } as unknown as IGameEvent;
}

/** A Ready repository encounter linked to `matchId`, as the route leaves it. */
function linkedEncounter(matchId: string): string {
  const repo = getEncounterRepository();
  const created = repo.createEncounter({ name: `Hosted ${matchId}` });
  if (!created.success || !created.id) throw new Error(created.error);
  const encounter = repo.getEncounterById(created.id);
  if (!encounter) throw new Error('missing encounter');
  const linked = linkHostedEncounter(
    getSQLiteService().getDatabase(),
    {
      encounterId: created.id,
      matchId,
      campaignId: 'campaign-1',
      sessionId: 'session-1',
      missionId: 'mission-1',
      contractId: null,
      scenarioId: null,
      requestFingerprint: 'fingerprint-1',
    },
    { active: true, config: coopMissionMatchConfig(encounter) },
  );
  if (linked.kind === 'refused') throw new Error(linked.error);
  return created.id;
}

function encounterRow(id: string) {
  const encounter = getEncounterRepository().getEncounterById(id);
  if (!encounter) throw new Error('missing encounter');
  return {
    status: encounter.status,
    gameSessionId: encounter.gameSessionId,
    updatedAt: encounter.updatedAt,
  };
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hosted-encounter-completion-'));
  resetEncounterRepository();
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
});

afterEach(async () => {
  jest.restoreAllMocks();
  resetEncounterRepository();
  resetSQLiteService();
  if (!dir.startsWith(path.join(tmpdir(), 'hosted-encounter-completion-')))
    throw new Error('Unexpected cleanup path');
  await rm(dir, { recursive: true, force: true });
});

describe('markMatchCompleted completes the hosted encounter', () => {
  it('completes the linked encounter on a committed terminal', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta('coop-ended'));
    const encounterId = linkedEncounter('coop-ended');
    expect(encounterRow(encounterId).status).toBe(EncounterStatus.Launched);

    await expect(
      markMatchCompleted(store, 'coop-ended', [
        event(GameEventType.GameEnded, 9, 'coop-ended'),
      ]),
    ).resolves.toBe(true);

    expect(encounterRow(encounterId)).toMatchObject({
      status: EncounterStatus.Completed,
      gameSessionId: 'coop-ended',
    });
    expect((await store.getMatchMeta('coop-ended')).status).toBe('completed');
  });

  it('treats a journal duplicate retry as a no-op that keeps timestamps', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta('coop-retry'));
    const encounterId = linkedEncounter('coop-retry');
    const ended = [event(GameEventType.GameEnded, 9, 'coop-retry')];
    await markMatchCompleted(store, 'coop-retry', ended);
    const first = encounterRow(encounterId);
    expect(first.status).toBe(EncounterStatus.Completed);
    const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});
    await new Promise((resolve) => setTimeout(resolve, 5));

    await expect(markMatchCompleted(store, 'coop-retry', ended)).resolves.toBe(
      true,
    );

    expect(encounterRow(encounterId)).toEqual(first);
    expect(errors).not.toHaveBeenCalled();
  });

  it('does not complete without a committed GameEnded', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta('coop-live'));
    const encounterId = linkedEncounter('coop-live');

    await expect(
      markMatchCompleted(store, 'coop-live', [
        event(GameEventType.TurnEnded, 4, 'coop-live'),
      ]),
    ).resolves.toBe(false);

    expect(encounterRow(encounterId).status).toBe(EncounterStatus.Launched);
    expect((await store.getMatchMeta('coop-live')).status).toBe('active');
  });

  it('leaves unlinked matches and other encounters untouched', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta('coop-unlinked'));
    const other = linkedEncounter('coop-other');

    await markMatchCompleted(store, 'coop-unlinked', [
      event(GameEventType.GameEnded, 3, 'coop-unlinked'),
    ]);

    expect(encounterRow(other).status).toBe(EncounterStatus.Launched);
    expect((await store.getMatchMeta('coop-unlinked')).status).toBe(
      'completed',
    );
  });

  it('logs a refused completion and still closes the match', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta('coop-refused'));
    const encounterId = linkedEncounter('coop-refused');
    getSQLiteService()
      .getDatabase()
      .prepare(
        "UPDATE encounters SET status='draft', game_session_id=NULL WHERE id=?",
      )
      .run(encounterId);
    const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});

    await expect(
      markMatchCompleted(store, 'coop-refused', [
        event(GameEventType.GameEnded, 9, 'coop-refused'),
      ]),
    ).resolves.toBe(true);

    expect((await store.getMatchMeta('coop-refused')).status).toBe('completed');
    expect(encounterRow(encounterId).status).toBe(EncounterStatus.Draft);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0]?.[0])).toContain('coop-refused');
  });

  it('skips silently when the encounter database is not open', async () => {
    resetEncounterRepository();
    resetSQLiteService();
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta('coop-no-db'));
    const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});

    await expect(
      markMatchCompleted(store, 'coop-no-db', [
        event(GameEventType.GameEnded, 9, 'coop-no-db'),
      ]),
    ).resolves.toBe(true);
    expect(errors).not.toHaveBeenCalled();
  });
});

/** Let real storage work finish while the clock is faked. */
async function settled(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 5_000 && !done(); turn += 1)
    await new Promise((resolve) => setImmediate(resolve));
  expect(done()).toBe(true);
}

describe('real host paths', () => {
  function unit(id: string, side: GameSide): IGameUnit {
    return {
      id,
      name: id,
      side,
      unitRef: id,
      pilotRef: `${id}-pilot`,
      gunnery: 4,
      piloting: 5,
    } as IGameUnit;
  }

  async function host(store: IMatchStore, matchId: string) {
    await store.createMatch(meta(matchId));
    const created = ServerMatchHost.create(matchId, store, {
      mapRadius: 4,
      turnLimit: 5,
      random: new SeededRandom(42),
      grid: createMinimalGrid(4),
      playerUnits: [],
      opponentUnits: [],
      gameUnits: [
        unit('player', GameSide.Player),
        unit('opponent', GameSide.Opponent),
      ],
      diceSeed: 42,
    });
    await Promise.resolve();
    await Promise.resolve();
    return created;
  }

  it('a host forfeit commits GameEnded and completes the linked encounter', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const matchHost = await host(store, 'coop-forfeit');
    const encounterId = linkedEncounter('coop-forfeit');
    try {
      await loseRival(store, matchHost, 'coop-forfeit', 'p1');
      const frames = await matchHost.handleIntent({
        kind: 'Intent',
        matchId: 'coop-forfeit',
        ts: nowIso(),
        playerId: 'p1',
        intentId: 'forfeit-1',
        intent: { kind: 'ForfeitMatch' },
      } as unknown as IIntent);
      expect(frames.some((frame) => frame.kind === 'Error')).toBe(false);
      expect((await store.getEvents('coop-forfeit')).at(-1)?.type).toBe(
        GameEventType.GameEnded,
      );
      expect(encounterRow(encounterId).status).toBe(EncounterStatus.Completed);
    } finally {
      await matchHost.closeMatch();
    }
  });

  it('host closeMatch mid-fight closes the match but never completes', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const matchHost = await host(store, 'coop-teardown');
    const encounterId = linkedEncounter('coop-teardown');

    await matchHost.closeMatch();

    expect((await store.getMatchMeta('coop-teardown')).status).toBe(
      'completed',
    );
    expect(
      (await store.getEvents('coop-teardown')).some(
        (e) => e.type === GameEventType.GameEnded,
      ),
    ).toBe(false);
    expect(encounterRow(encounterId).status).toBe(EncounterStatus.Launched);
  });

  it.each([
    ['a forfeit', 'off'],
    ['a forfeit', 'enabled'],
    ['a rival who stays away', 'enabled'],
    ['a rival who stays away while a write fails', 'enabled'],
  ] as const)(
    'boot repair completes the encounter of a match ended by %s (journal %s)',
    async (ending, mode) => {
      _setCombatJournalAuthorityModeForTests(mode);
      resetUnitRepository();
      const custom = getUnitRepository().create({
        chassis: 'Atlas',
        variant: 'AS7-HOSTED-BOOT',
        data: { ...atlas, id: 'ignored-inner-id', variant: 'Hosted Boot' },
        notes: 'hosted encounter boot repair fixture',
      });
      if (!custom.success || !custom.data) throw new Error('custom unit');
      const unitRef = custom.data.id;
      const finished: IMatchMeta = {
        ...meta('coop-boot-ended'),
        playerIds: ['p1', 'p2'],
        sideAssignments: [
          { playerId: 'p1', side: 'player' },
          { playerId: 'p2', side: 'opponent' },
        ],
        unitBootstrap: [
          {
            unitId: 'player-1',
            unitRef,
            side: 'player',
            startHex: { q: -2, r: 0 },
          },
          {
            unitId: 'opponent-1',
            unitRef,
            side: 'opponent',
            startHex: { q: 2, r: 0 },
          },
        ],
      };
      const store = new DurableMatchStore({
        path: path.join(dir, 'matches.db'),
        capabilityDb: () => getSQLiteService().getDatabase(),
      });
      try {
        await store.createMatch(finished);
        const bootstrap = await buildMatchHostBootstrapFromMeta(finished);
        const matchHost = await createPersistedHost(() =>
          ServerMatchHost.create('coop-boot-ended', store, bootstrap),
        );
        const encounterId = linkedEncounter('coop-boot-ended');
        // Crash after the GameEnded commit and before the lifecycle close.
        const close = jest
          .spyOn(store, 'closeMatch')
          .mockRejectedValueOnce(new Error('process died'));
        // Only the reconnect time runs on the fake clock; storage stays real.
        jest.useFakeTimers({
          doNotFake: [
            'nextTick',
            'queueMicrotask',
            'setImmediate',
            'performance',
          ],
        });
        await loseRival(store, matchHost, 'coop-boot-ended', 'p1', 'p2');
        if (ending === 'a forfeit')
          await matchHost
            .handleIntent({
              kind: 'Intent',
              matchId: 'coop-boot-ended',
              ts: nowIso(),
              playerId: 'p1',
              intentId: 'forfeit-boot',
              intent: { kind: 'ForfeitMatch' },
            } as unknown as IIntent)
            .catch(() => undefined);
        else {
          await settled(() => matchHost.getPendingPeersForTests().length > 0);
          const write = jest.spyOn(store, 'appendCommandBatch');
          if (ending === 'a rival who stays away while a write fails')
            write.mockRejectedValueOnce(new Error('disk full'));
          jest.advanceTimersByTime(RECONNECT_GRACE_MS);
          if (ending === 'a rival who stays away while a write fails') {
            // Nothing was stored, so the rival gets another reconnect time.
            await settled(
              () =>
                write.mock.calls.length > 0 &&
                matchHost.getPendingPeersForTests().length > 0,
            );
            expect(close).not.toHaveBeenCalled();
            jest.advanceTimersByTime(RECONNECT_GRACE_MS);
          }
          await settled(() => close.mock.calls.length > 0);
        }
        jest.useRealTimers();
        // The end is on the effective history, where every reader looks for it.
        expect(
          (await readEffectiveCommittedEvents(store, 'coop-boot-ended'))?.at(-1)
            ?.type,
        ).toBe(GameEventType.GameEnded);
        close.mockRestore();
        expect((await store.getEvents('coop-boot-ended')).at(-1)?.type).toBe(
          GameEventType.GameEnded,
        );
        expect((await store.getMatchMeta('coop-boot-ended')).status).toBe(
          'active',
        );
        expect(encounterRow(encounterId).status).toBe(EncounterStatus.Launched);
        jest.spyOn(logger, 'info').mockImplementation(() => {});
        const warnings = jest
          .spyOn(logger, 'warn')
          .mockImplementation(() => {});

        const recovered = await recoverActiveMatches(store);

        expect(warnings.mock.calls).toEqual([]);
        expect(recovered.failed).toEqual([]);
        expect([...recovered.hosts.keys()]).toEqual([]);
        expect((await store.getMatchMeta('coop-boot-ended')).status).toBe(
          'completed',
        );
        expect(encounterRow(encounterId)).toMatchObject({
          status: EncounterStatus.Completed,
          gameSessionId: 'coop-boot-ended',
        });
      } finally {
        jest.useRealTimers();
        _setCombatJournalAuthorityModeForTests(null);
        resetUnitRepository();
        store.close();
      }
    },
  );
});

/**
 * Restart repair: completion failed after the match closed, so the match is
 * `completed` and boot recovery (active matches only) never visits it again.
 * Real durable match store and real campaign SQLite, reopened cold.
 */
describe('boot repair of a hosted link whose completion failed', () => {
  let store: DurableMatchStore;

  const openStore = () =>
    new DurableMatchStore({
      path: path.join(dir, 'matches.db'),
      capabilityDb: () => getSQLiteService().getDatabase(),
    });

  function unit(id: string, side: GameSide): IGameUnit {
    return {
      id,
      name: id,
      side,
      unitRef: id,
      pilotRef: `${id}-pilot`,
      gunnery: 4,
      piloting: 5,
    } as IGameUnit;
  }

  /** The host's own opening events, then a real concede `GameEnded`. */
  async function hostedLog(matchId: string) {
    const scratch = new InMemoryMatchStore({ quiet: true });
    await scratch.createMatch(meta(matchId));
    const created = ServerMatchHost.create(matchId, scratch, {
      matchId,
      mapRadius: 4,
      turnLimit: 5,
      random: new SeededRandom(42),
      randomSeed: 42,
      grid: createMinimalGrid(4),
      playerUnits: [],
      opponentUnits: [],
      gameUnits: [
        unit('player', GameSide.Player),
        unit('opponent', GameSide.Opponent),
      ],
      diceSeed: 42,
    });
    const deadline = Date.now() + 2000;
    while ((await scratch.getEvents(matchId)).length < 2) {
      if (Date.now() > deadline) throw new Error('opening did not persist');
      await Promise.resolve();
    }
    // JSON round trip: the journal canonicalizer refuses `undefined` members.
    const opening = JSON.parse(
      JSON.stringify(await scratch.getEvents(matchId)),
    ) as IGameEvent[];
    await created.closeMatch();
    const ended = endGame(
      hydrateGameSessionFromEvents(matchId, opening),
      GameSide.Player,
      'concede',
    );
    const gameEnded = JSON.parse(
      JSON.stringify(ended.events.at(-1)),
    ) as IGameEvent;
    expect(gameEnded.type).toBe(GameEventType.GameEnded);
    return { opening, gameEnded };
  }

  async function appendAll(matchId: string, events: readonly IGameEvent[]) {
    for (const item of events) await store.appendEvent(matchId, item);
  }

  /** Process restart: both databases closed and reopened on the same files. */
  function coldReopen(): void {
    store.close();
    resetEncounterRepository();
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
    store = openStore();
  }

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  beforeEach(async () => {
    _setCombatJournalAuthorityModeForTests('off');
    store = openStore();
  });

  afterEach(() => {
    _setCombatJournalAuthorityModeForTests(null);
    _resetMatchHostRegistry();
    _resetDefaultMatchStore();
    store.close();
  });

  it('the boot call site completes it once; a later repair writes nothing', async () => {
    const matchId = 'coop-boot-closed';
    await store.createMatch(meta(matchId));
    const encounterId = linkedEncounter(matchId);
    const { opening, gameEnded } = await hostedLog(matchId);
    await appendAll(matchId, [...opening, gameEnded]);
    const db = getSQLiteService().getDatabase();
    // A real refused write: the completion transaction aborts after close.
    db.exec(`CREATE TRIGGER refuse_completion BEFORE UPDATE ON encounters
      BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});
    await expect(
      markMatchCompleted(store, matchId, [...opening, gameEnded]),
    ).resolves.toBe(true);
    expect(errors).toHaveBeenCalledTimes(1);
    expect((await store.getMatchMeta(matchId)).status).toBe('completed');
    expect(encounterRow(encounterId).status).toBe(EncounterStatus.Launched);
    db.exec('DROP TRIGGER refuse_completion');
    errors.mockClear();

    coldReopen();
    _setDefaultMatchStoreForTests(store);
    jest.spyOn(logger, 'info').mockImplementation(() => {});
    await bootstrapMultiplayerServer();

    expect(encounterRow(encounterId)).toMatchObject({
      status: EncounterStatus.Completed,
      gameSessionId: matchId,
    });
    expect(errors).not.toHaveBeenCalled();
    const completed = encounterRow(encounterId);
    await settle();

    coldReopen();
    await expect(repairHostedEncounterCompletions(store)).resolves.toEqual({
      completed: [],
      failed: [],
    });
    expect(encounterRow(encounterId)).toEqual(completed);
  });

  it('refuses teardown, a superseded GameEnded, an open match and a refused encounter without writing', async () => {
    const teardown = 'coop-boot-teardown';
    const superseded = 'coop-boot-superseded';
    const changed = 'coop-boot-changed';
    // Ended but never closed: active-match recovery owns this one.
    const open = 'coop-boot-open';
    const rows = new Map<string, string>();
    for (const matchId of [teardown, superseded, changed, open]) {
      await store.createMatch(meta(matchId));
      rows.set(matchId, linkedEncounter(matchId));
      const { opening, gameEnded } = await hostedLog(matchId);
      await appendAll(
        matchId,
        matchId === teardown ? opening : [...opening, gameEnded],
      );
    }
    // A rewind cut moved the terminal row into superseded storage.
    const cut = (await store.getEvents(superseded)).at(-1)!;
    expect(cut.type).toBe(GameEventType.GameEnded);
    await store.supersedeFrom(superseded, cut.sequence, AT);
    expect(
      (await store.getEvents(superseded)).some(
        (e) => e.type === GameEventType.GameEnded,
      ),
    ).toBe(false);
    getSQLiteService()
      .getDatabase()
      .prepare(
        "UPDATE encounters SET status='draft', game_session_id=NULL WHERE id=?",
      )
      .run(rows.get(changed));
    for (const matchId of [teardown, superseded, changed])
      await store.closeMatch(matchId);
    coldReopen();
    const before = new Map(
      Array.from(rows, ([matchId, id]) => [matchId, encounterRow(id)]),
    );
    const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});
    await settle();

    await expect(repairHostedEncounterCompletions(store)).resolves.toEqual({
      completed: [],
      failed: [changed],
    });

    for (const [matchId, id] of rows)
      expect(encounterRow(id)).toEqual(before.get(matchId));
    expect(before.get(changed)?.status).toBe(EncounterStatus.Draft);
    expect(before.get(teardown)?.status).toBe(EncounterStatus.Launched);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0]?.[0])).toContain(changed);
  });

  it('reads the journal-bounded history: a committed batch completes, an unmirrored tail does not', async () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    const mirrored = 'coop-boot-mirrored';
    const diverged = 'coop-boot-diverged';
    const ids = new Map<string, string>();
    for (const matchId of [mirrored, diverged]) {
      await store.createMatch(meta(matchId));
      ids.set(matchId, linkedEncounter(matchId));
      const { opening, gameEnded } = await hostedLog(matchId);
      const batch = matchId === mirrored ? [...opening, gameEnded] : opening;
      await expect(
        store.appendCommandBatch!(matchId, {
          commandId: `${matchId}-opening`,
          actorId: 'p1',
          expectedRevision: 0,
          events: batch,
        }),
      ).resolves.toMatchObject({ kind: 'committed' });
      // Past the batch boundary: the journal head never sees this row.
      if (matchId === diverged) await store.appendEvent(matchId, gameEnded);
      await store.closeMatch(matchId);
    }
    coldReopen();
    const divergedBefore = encounterRow(ids.get(diverged)!);
    await settle();

    await expect(repairHostedEncounterCompletions(store)).resolves.toEqual({
      completed: [mirrored],
      failed: [],
    });

    expect(encounterRow(ids.get(mirrored)!).status).toBe(
      EncounterStatus.Completed,
    );
    expect(encounterRow(ids.get(diverged)!)).toEqual(divergedBefore);
  });

  it('ignores a GameEnded a committed rewind cut, before the fold moves it aside', async () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    const matchId = 'coop-boot-rewound';
    const realFetch = global.fetch;
    global.fetch = (async (input) => {
      const url = new URL(String(input), 'http://localhost');
      const body = readFileSync(
        path.join(process.cwd(), 'public', decodeURIComponent(url.pathname)),
        'utf8',
      );
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(body) as unknown,
      } as Response;
    }) as typeof fetch;
    try {
      const rewound: IMatchMeta = {
        ...meta(matchId),
        playerIds: ['p1', 'p2'],
        sideAssignments: [
          { playerId: 'p1', side: 'player' },
          { playerId: 'p2', side: 'opponent' },
        ],
        unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 4),
      };
      const boot = await buildMatchHostBootstrapFromMeta(rewound, {
        diceSeed: 7,
      });
      const { session } = buildHostSession({
        ...boot,
        random: new SeededRandom(4242),
        randomSeed: 4242,
      });
      // Release 4: after the roll the initiative winner must choose the
      // order; it lets the loser move first, the six-phase default.
      for (
        let step = 0;
        step < 6 && session.getState().phase !== GamePhase.Movement;
        step++
      ) {
        const winner = pendingInitiativeWinner(session.getSession());
        session.advancePhase(
          winner === null
            ? undefined
            : winner === GameSide.Player
              ? GameSide.Opponent
              : GameSide.Player,
        );
      }
      expect(session.getState().phase).toBe(GamePhase.Movement);
      expect(
        session
          .getSession()
          .events.some((e) => e.type === GameEventType.InitiativeOrderSet),
      ).toBe(true);
      const targetRevision = session.getSession().events.length;
      const stored = JSON.parse(
        JSON.stringify(
          endGame(session.getSession(), GameSide.Player, 'concede').events,
        ),
      ) as IGameEvent[];
      expect(stored.at(-1)?.type).toBe(GameEventType.GameEnded);
      await store.createMatch(rewound);
      // Two orders, so the rewind target is where one order ends.
      for (const [commandId, expectedRevision, events] of [
        ['opening-log', 0, stored.slice(0, targetRevision)],
        ['ending', targetRevision, stored.slice(targetRevision)],
      ] as const)
        await expect(
          store.appendCommandBatch!(matchId, {
            commandId,
            actorId: 'p1',
            expectedRevision,
            events,
          }),
        ).resolves.toMatchObject({ kind: 'committed' });
      const encounterId = linkedEncounter(matchId);
      const db = getSQLiteService().getDatabase();
      const branches = new SQLiteEventHistoryBranchStore(db);
      const stream = matchStreamRef(matchId);
      const head = readEffectiveStreamHead(db, branches, stream);
      const result = await commitGmCombatRewind(
        buildGmCombatRewindCommitDeps({
          store,
          meta: rewound,
          priorHeadRevision: head.revision,
          nowIso: () => AT,
        }),
        {
          actorId: 'p1',
          role: 'gm',
          gameId: matchId,
          ownedStateRefs: [`game:${matchId}`],
        },
        {
          matchId,
          targetRevision,
          expectedBranchId: head.branchId,
          expectedRevision: head.revision,
          expectedDigest: head.digest,
          expectedGeneration:
            branches.readEffectiveHead(stream)!.effectiveGeneration,
          actor: 'p1',
          reason: 'cut the ending',
        },
      );
      expect(result.kind).toBe('committed');
      // The old tail is still live until a fold supersedes it.
      expect((await store.getEvents(matchId)).at(-1)?.type).toBe(
        GameEventType.GameEnded,
      );
      await store.closeMatch(matchId);
      coldReopen();
      const before = encounterRow(encounterId);
      await settle();

      await expect(repairHostedEncounterCompletions(store)).resolves.toEqual({
        completed: [],
        failed: [],
      });
      expect(encounterRow(encounterId)).toEqual(before);
      expect(before.status).toBe(EncounterStatus.Launched);
    } finally {
      global.fetch = realFetch;
      resetCanonicalUnitService();
      resetNodeCanonicalUnitService();
    }
  });
});
