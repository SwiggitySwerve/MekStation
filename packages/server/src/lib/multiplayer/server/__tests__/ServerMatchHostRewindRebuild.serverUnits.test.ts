/**
 * MP-RECOVERY-UNITS-2: a real activated journal branch rebuilds without HTTP.
 * MP-REWIND-DICE-1: live rolls use capture; recovery and replay consume no dice.
 */
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { buildGmCombatRewindCommitDeps } from '@/api-routes/rewindCommitDeps';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import {
  RollCapture,
  SeededDiceRoller,
} from '@/lib/multiplayer/server/RollCapture';
import { writeCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  getNodeCanonicalUnitService,
  resetNodeCanonicalUnitService,
} from '@/services/units/NodeCanonicalUnitService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';

import type { IRewindRebuildHost } from '../ServerMatchHostRewindRebuild';

import { CryptoDiceRoller } from '../CryptoDiceRoller';
import { DurableMatchStore } from '../DurableMatchStore';
import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
  recoverServerInteractiveSession,
} from '../matchUnitBootstrap';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { buildHostSession } from '../ServerMatchHostBootstrap';
import {
  rebuildHostFromActivatedBranch,
  tryFoldActivatedRewindBranch,
} from '../ServerMatchHostRewindRebuild';
import {
  nextRecoveryTurnStep,
  stepRecoveryTurn,
} from './interactiveRecoveryTurn.test-helpers';

const ID = 'recovery2-live-rewind',
  AT = '2026-10-18T00:00:00.000Z';
let dir: string, store: DurableMatchStore;
const realFetch = global.fetch;
const hosts: ServerMatchHost[] = [];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'mp-recovery2-live-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'journal.db') }).initialize();
  store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
  _setCombatJournalAuthorityModeForTests('enabled');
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
});
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.closeMatch()));
  jest.restoreAllMocks();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  resetNodeCanonicalUnitService();
  _setCombatJournalAuthorityModeForTests(null);
  store.close();
  resetSQLiteService();
  if (!dir.startsWith(path.join(tmpdir(), 'mp-recovery2-live-')))
    throw new Error('Unexpected cleanup path');
  await rm(dir, { recursive: true, force: true });
});

/** The host's public random seed. A current opening records it. */
const RANDOM_SEED = 4242;

/**
 * `current` is the hosted live opening: the match's own ID, the recorded
 * seed, the hosted dice provider and alternating activations, with the
 * winner's order choice and a pass after the cut. `legacy` keeps the same
 * IDs under a producer 2 opening with no seed, played six-phase as every
 * hosted match was before activation, so its suffix holds no event a
 * producer 2 host could not have written.
 */
async function committedFixture(producer: 'current' | 'legacy' = 'current') {
  const meta: IMatchMeta = {
    matchId: ID,
    hostPlayerId: 'host',
    playerIds: ['host', 'guest'],
    sideAssignments: [
      { playerId: 'host', side: 'player' },
      { playerId: 'guest', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 8 },
    unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 4),
  };
  const boot = await buildMatchHostBootstrapFromMeta(meta, { diceSeed: 7 });
  const { session: initial } = buildHostSession({
    ...boot,
    random: new SeededRandom(RANDOM_SEED),
    randomSeed: RANDOM_SEED,
    ...(producer === 'legacy' ? { sequencedTurns: false } : {}),
  });
  expect(initial.getSession().config.seed).toBe(RANDOM_SEED);
  expect(initial.getState().sequencedTurns ?? false).toBe(
    producer === 'current',
  );
  for (
    let step = 0;
    step < 6 && initial.getState().phase !== GamePhase.Movement;
    step++
  )
    stepRecoveryTurn(initial);
  expect(initial.getState().phase).toBe(GamePhase.Movement);
  if (producer === 'current')
    expect(initial.getState().firstMover).toBe(GameSide.Player);
  const played = initial.getSession().events.length;
  stepRecoveryTurn(initial);
  const stored =
    producer === 'current'
      ? initial.getSession().events
      : historicalBattleEvents(initial.getSession().events);
  const prefix = stored.slice(0, played),
    targetRevision = prefix.length;
  expect(stored.length).toBeGreaterThan(targetRevision);
  expect(Object.hasOwn(stored[0].payload as object, 'turnSequence')).toBe(
    producer === 'current',
  );
  await store.createMatch(meta);
  // Two orders, the first ending at the rewind target.
  for (const [commandId, first, events] of [
    ['opening-log', 0, prefix],
    ['opening-log-rest', targetRevision, stored.slice(targetRevision)],
  ] as const) {
    expect(
      await store.appendCommandBatch(ID, {
        commandId,
        actorId: 'host',
        expectedRevision: first,
        events,
      }),
    ).toMatchObject({ kind: 'committed' });
  }
  const db = getSQLiteService().getDatabase(),
    branches = new SQLiteEventHistoryBranchStore(db),
    stream = matchStreamRef(ID);
  const head = readEffectiveStreamHead(db, branches, stream),
    effective = branches.readEffectiveHead(stream)!;
  const result = await commitGmCombatRewind(
    buildGmCombatRewindCommitDeps({
      store,
      meta,
      priorHeadRevision: head.revision,
      nowIso: () => AT,
    }),
    { actorId: 'host', role: 'gm', gameId: ID, ownedStateRefs: [`game:${ID}`] },
    {
      matchId: ID,
      targetRevision,
      expectedBranchId: head.branchId,
      expectedRevision: head.revision,
      expectedDigest: head.digest,
      expectedGeneration: effective.effectiveGeneration,
      actor: 'host',
      reason: 'test activated prefix',
    },
  );
  expect(result.kind).toBe('committed');
  if (result.kind !== 'committed') throw new Error('Rewind fixture failed');

  return { meta, initial, prefix, targetRevision, result };
}

it.each(['current', 'legacy'] as const)(
  'rebuilds the activated prefix from disk with the host roller and retains the reset protocol (%s producer)',
  async (producer) => {
    const { prefix, targetRevision, result } = await committedFixture(producer);
    // The host's trusted dice after a rewind: a seeded host reseeds its
    // capture from the journal dice seed (`rewindRebuildPort`), never from
    // the opening's public random seed.
    const trustedHostDice = () =>
      new SeededDiceRoller(new SeededRandom(7)).asD6Roller();
    const roller = jest.fn(trustedHostDice());
    resetCanonicalUnitService();
    const fetch = jest.fn(async () => {
      throw new Error('no HTTP listener');
    });
    global.fetch = fetch as unknown as typeof global.fetch;
    const order: string[] = [];
    let rebuilt: InteractiveSession | undefined;
    const host: IRewindRebuildHost & { d6: D6Roller } = {
      d6: roller,
      matchId: ID,
      store,
      journalRandomSeed: 4242,
      journalDiceSeed: 7,
      nowIso: () => AT,
      replaceSession: (session) => {
        rebuilt = session;
        order.push('replace');
      },
      setServedBranchId: (branch) => {
        expect(branch).toBe(result.activatedBranchId);
        order.push('branch');
      },
      reseedDice: (seed) => {
        expect(seed).toBe(7);
        order.push('dice');
      },
      resetIntentWindow: (events) => {
        expect(events.map((e) => e.id)).toEqual(prefix.map((e) => e.id));
        order.push('intents');
      },
      resetBroadcastCursor: (seq) => {
        expect(seq).toBe(prefix.at(-1)!.sequence);
        order.push('cursor');
      },
      setRewindReplayCeiling: (seq) => {
        expect(seq).toBe(prefix.at(-1)!.sequence);
        order.push('ceiling');
      },
      discardViewerDeliveries: () => {
        order.push('discard');
      },
      markViewersForResync: (ids) => {
        expect(ids).toEqual(['host', 'guest']);
        order.push('resync');
      },
      replayToAttachedViewers: async () => {
        expect(rebuilt).toBeDefined();
        order.push('replay');
      },
    };
    await rebuildHostFromActivatedBranch(host, {
      branchId: result.activatedBranchId,
      effectiveRevision: targetRevision,
      effectiveGeneration: result.effectiveGeneration,
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(roller).not.toHaveBeenCalled();
    expect(rebuilt!.getSession().events.map((e) => e.id)).toEqual(
      prefix.map((e) => e.id),
    );
    expect(
      rebuilt!.getMovementCapability('player-1-atlas-as7-d'),
    ).not.toBeNull();
    expect(
      rebuilt!.getUnitWeapons('player-1-atlas-as7-d').length,
    ).toBeGreaterThan(0);
    expect(order).toEqual([
      'replace',
      'branch',
      'dice',
      'intents',
      'cursor',
      'ceiling',
      'discard',
      'resync',
      'replay',
    ]);
    const folded = foldMatchSession(ID, prefix);
    // The rebuild never rewrites the recorded opening: a current one keeps
    // its own seed, and a legacy one stays unseeded although the host
    // injects its journal seed into the RNG.
    expect(rebuilt!.getSession().config).toEqual(folded.config);
    if (producer === 'current') {
      expect(folded.config.seed).toBe(RANDOM_SEED);
    } else {
      expect('seed' in rebuilt!.getSession().config).toBe(false);
    }
    // Control: a session seeded with the host's journal seed from the start.
    // A legacy opening can only receive that seed outside its recording.
    // Recovery never rolls a current opening's public seed by default, so
    // the control rolls on its own copy of the host's trusted dice.
    const control = await recoverServerInteractiveSession(
      producer === 'current'
        ? folded
        : { ...folded, config: { ...folded.config, seed: RANDOM_SEED } },
      undefined,
      trustedHostDice(),
    );
    const shape = (events: readonly IGameEvent[]) =>
      events.map(({ type, payload }) => ({ type, payload }));
    // Play both on to the next initiative roll: a current opening passes
    // each activation and takes the winner's order choice, a legacy one
    // advances six-phase.
    for (let step = 0; step < 24 && roller.mock.calls.length === 0; step++) {
      stepRecoveryTurn(rebuilt!);
      stepRecoveryTurn(control);
    }
    expect(roller).toHaveBeenCalled();
    expect(
      rebuilt!
        .getSession()
        .events.slice(prefix.length)
        .some((e) => e.type === GameEventType.InitiativeRolled),
    ).toBe(true);
    expect(shape(rebuilt!.getSession().events.slice(prefix.length))).toEqual(
      shape(control.getSession().events.slice(prefix.length)),
    );
  },
);

it('captures crypto dice after live rewind across intents and replays durable rolls without new entropy', async () => {
  const { initial, prefix, targetRevision, result } = await committedFixture();
  const host = new ServerMatchHost(
    ID,
    store,
    await recoverServerInteractiveSession(initial.getSession()),
    undefined,
    {
      recovered: true,
      rollbackReader: { kind: 'legacy-compatible' },
      // As ServerMatchHost.recover: the journal seed is the recorded seed.
      randomSeed: RANDOM_SEED,
    },
  );
  hosts.push(host);
  const crypto = jest.spyOn(CryptoDiceRoller.prototype, 'd6');
  const capture = jest.spyOn(RollCapture.prototype, 'd6');
  const frames: { kind: string; event?: IGameEvent; events?: IGameEvent[] }[] =
    [];
  const socket: IMatchSocket = {
    readyState: 1,
    send: (data: string) => {
      frames.push(JSON.parse(data));
    },
    close: () => {},
  } as IMatchSocket;
  host.attachSocket(socket, 'host');
  await host.handleSessionJoin(
    socket,
    'host',
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  const request = {
    branchId: result.activatedBranchId,
    effectiveRevision: targetRevision,
    effectiveGeneration: result.effectiveGeneration,
  };
  await host.rebuildFromActivatedBranch(request);
  expect(crypto).not.toHaveBeenCalled();
  expect(host.getSessionForTests().events.map((e) => e.id)).toEqual(
    prefix.map((e) => e.id),
  );
  expect(host.servedBranchId()).toBe(result.activatedBranchId);
  const seenCaptures = new Set<unknown>();
  let rolledIntents = 0;
  for (let step = 0; step < 48 && rolledIntents < 2; step++) {
    const before = (await store.getEvents(ID)).length;
    const calls = crypto.mock.results.length;
    const contexts = capture.mock.contexts.length;
    const sent = frames.length;
    // The winner's controller chooses the order and each seat passes its
    // own active unit; any seat may advance otherwise.
    const { side, intent } = nextRecoveryTurnStep(host.getSessionForTests());
    const playerId = side === GameSide.Opponent ? 'guest' : 'host';
    // A deterministic burst through multiple turns must not consume one
    // connection's entire rate bucket before reaching the second dice roll.
    const connection = `conn-${playerId}`;
    host.releaseConnection(connection);
    const messages = await host.handleIntent(
      {
        kind: 'Intent',
        matchId: ID,
        playerId,
        ts: AT,
        intent,
      },
      connection,
      playerId,
    );
    expect(messages.filter((message) => message.kind === 'Error')).toEqual([]);
    const fresh = (await store.getEvents(ID)).slice(before);
    if (!fresh.some((e) => e.type === GameEventType.InitiativeRolled)) continue;
    const consumed = crypto.mock.results
      .slice(calls)
      .map((r) => r.value as number);
    expect(consumed.length).toBeGreaterThan(0);
    expect(consumed.every((n) => Number.isInteger(n) && n >= 1 && n <= 6)).toBe(
      true,
    );
    const rolls = (events: readonly IGameEvent[]) =>
      events.flatMap((e) => (e.payload as { rolls?: number[] }).rolls ?? []);
    expect(rolls(fresh)).toEqual(consumed);
    expect(
      rolls(
        frames
          .slice(sent)
          .flatMap((f) => (f.kind === 'Event' && f.event ? [f.event] : [])),
      ),
    ).toEqual(consumed);
    for (const context of capture.mock.contexts.slice(contexts))
      seenCaptures.add(context);
    rolledIntents++;
  }
  expect(rolledIntents).toBe(2);
  expect(seenCaptures.size).toBe(2);
  const stored = await store.getEvents(ID);
  const calls = crypto.mock.calls.length;
  crypto.mockImplementation(() => {
    throw new Error('replay must not draw entropy');
  });
  const folded = foldMatchSession(ID, stored);
  expect(folded.currentState).toEqual(host.getSessionForTests().currentState);
  const recovered = await recoverServerInteractiveSession(
    folded,
    undefined,
    () => {
      throw new Error('hydrate must not roll');
    },
  );
  expect(recovered.getSession().currentState).toEqual(folded.currentState);
  const replayHost = new ServerMatchHost(ID, store, recovered, undefined, {
    recovered: true,
    rollbackReader: { kind: 'legacy-compatible' },
    randomSeed: RANDOM_SEED,
  });
  hosts.push(replayHost);
  frames.length = 0;
  replayHost.attachSocket(socket, 'host');
  await replayHost.handleSessionJoin(
    socket,
    'host',
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  const replay = frames.flatMap((f) =>
    f.kind === 'ReplayChunk' ? (f.events ?? []) : [],
  );
  const expectedRollEvents = stored.filter(
    (e) => (e.payload as { rolls?: number[] }).rolls?.length,
  );
  expect(expectedRollEvents.length).toBe(2);
  for (const { id, type, payload } of expectedRollEvents)
    expect(replay).toContainEqual(
      expect.objectContaining({ id, type, payload }),
    );
  expect(crypto.mock.calls.length).toBe(calls);
});

describe('rewind rebuild of a co-op bound built-in', () => {
  const UNIT = 'player-1-atlas-as7-d',
    CAMPAIGN = 'rewind-campaign';

  /** Assign the Atlas, record it on the match, then drop it from the catalog. */
  async function boundFixture(tamperCopy: boolean) {
    const fixture = await committedFixture();
    const db = getSQLiteService().getDatabase();
    const catalog = getNodeCanonicalUnitService();
    const atlas = catalog.getByIdSync('atlas-as7-d');
    if (!atlas) throw new Error('Atlas missing from the catalog');
    const assign = (data: unknown) =>
      writeCampaignUnitConstruction(db, {
        campaignId: CAMPAIGN,
        unitId: UNIT,
        unitRef: 'atlas-as7-d',
        unitSource: 'canonical',
        data: JSON.stringify(data),
      });
    const unit = {
      unitId: UNIT,
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical' as const,
    };
    assign(atlas);
    const bound = readAssignedDesign(CAMPAIGN, unit);
    if (bound.kind !== 'bound') throw new Error('Assignment not bound');
    if (tamperCopy) {
      for (const table of [
        'campaign_unit_construction',
        'campaign_unit_assignment',
      ])
        db.prepare(`DELETE FROM ${table} WHERE campaign_id = ?`).run(CAMPAIGN);
      assign({ ...atlas, tonnage: 95 });
    }
    const matches = new Database(path.join(dir, 'matches.db'));
    try {
      const row = matches
        .prepare('SELECT meta_json FROM mp_matches WHERE match_id = ?')
        .get(ID) as { meta_json: string };
      const coopMission: IMatchMeta['coopMission'] = {
        campaignId: CAMPAIGN,
        sessionId: 'rewind-session',
        missionId: 'rewind-mission',
        acceptedHead: { branchId: 'main', revision: 1, effectiveGeneration: 1 },
        requestFingerprint: 'rewind-fixture',
        assignedCatalogUnits: [
          { sessionUnitId: UNIT, unit, digest: bound.digest },
        ],
      };
      matches
        .prepare('UPDATE mp_matches SET meta_json = ? WHERE match_id = ?')
        .run(JSON.stringify({ ...JSON.parse(row.meta_json), coopMission }), ID);
    } finally {
      matches.close();
    }
    const read = catalog.getByIdSync;
    jest
      .spyOn(catalog, 'getByIdSync')
      .mockImplementation((id, options) =>
        id === 'atlas-as7-d' ? null : read(id, options),
      );
    return fixture;
  }

  function rebuildHost(replaced: InteractiveSession[]): IRewindRebuildHost {
    return {
      d6: () => 1,
      matchId: ID,
      store,
      journalRandomSeed: 4242,
      journalDiceSeed: 7,
      nowIso: () => AT,
      replaceSession: (session) => {
        replaced.push(session);
      },
      setServedBranchId: () => {},
      reseedDice: () => {},
      resetIntentWindow: () => {},
      resetBroadcastCursor: () => {},
      setRewindReplayCeiling: () => {},
      discardViewerDeliveries: () => {},
      markViewersForResync: () => {},
      replayToAttachedViewers: async () => {},
    };
  }

  it('keeps the store tail when a restart cannot verify the assigned copy', async () => {
    await boundFixture(true);
    const before = await store.getEvents(ID);
    await expect(tryFoldActivatedRewindBranch(store, ID)).rejects.toThrow(
      /missing or changed/,
    );
    expect(await store.getEvents(ID)).toEqual(before);
  });

  it.each([false, true])(
    'rebuilds from the assigned copy after the catalog drops it, refusing a changed copy (changed=%s)',
    async (tamperCopy) => {
      const { targetRevision, result } = await boundFixture(tamperCopy);
      const before = await store.getEvents(ID);
      const replaced: InteractiveSession[] = [];
      const rebuild = rebuildHostFromActivatedBranch(rebuildHost(replaced), {
        branchId: result.activatedBranchId,
        effectiveRevision: targetRevision,
        effectiveGeneration: result.effectiveGeneration,
      });
      if (tamperCopy) {
        await expect(rebuild).rejects.toThrow(/missing or changed/);
        expect(replaced).toHaveLength(0);
        expect(await store.getEvents(ID)).toEqual(before);
        return;
      }
      await rebuild;
      expect(replaced).toHaveLength(1);
      expect(replaced[0].getMovementCapability(UNIT)).not.toBeNull();
      expect(replaced[0].getUnitWeapons(UNIT).length).toBeGreaterThan(0);
    },
  );
});
