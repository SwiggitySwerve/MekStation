/**
 * MP-RECOVERY-UNITS-2: real activated-branch boot and legacy custom definitions.
 */
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { buildGmCombatRewindCommitDeps } from '@/api-routes/rewindCommitDeps';
import { subscribeToCombatOutcome } from '@/engine/combatOutcomeBus';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import {
  GameEventType,
  GamePhase,
  type IGameCreatedPayload,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { Facing } from '@/types/gameplay/HexGridInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { logger } from '@/utils/logger';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { DurableMatchStore } from '../DurableMatchStore';
import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import {
  recoverActiveMatches,
  rebuildSessionFromEvents,
} from '../MatchRecovery';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
} from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import { buildHostSession } from '../ServerMatchHostBootstrap';

const AT = '2026-10-18T00:00:00.000Z';
let dir: string, store: DurableMatchStore;
const realFetch = global.fetch;

function meta(id: string, unitRef?: string): IMatchMeta {
  return {
    matchId: id,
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
    layout: '1v1',
    seats: defaultSeats('1v1').map((s, i) => ({
      ...s,
      occupant: { playerId: i === 0 ? 'host' : 'guest', displayName: 'Seat' },
      ready: true,
    })),
    unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 4).map((u) =>
      unitRef && u.side === 'player' ? { ...u, unitRef } : u,
    ),
  };
}

/**
 * `current`: launched as the host does, with the match's own ID on a
 * producer 3 opening and hosted (seeded) dice. `legacy`: the original bare
 * construction, kept as a retained recording through `logOf`.
 */
type Producer = 'current' | 'legacy';
const PRODUCERS: readonly Producer[] = ['current', 'legacy'];

async function engineFor(
  m: IMatchMeta,
  producer: Producer = 'current',
): Promise<InteractiveSession> {
  const boot = await buildMatchHostBootstrapFromMeta(m);
  if (producer === 'current')
    return buildHostSession({ ...boot, diceSeed: 6611 }).session;
  let roll = 0;
  return new InteractiveSession(
    4,
    8,
    boot.random,
    boot.grid,
    boot.playerUnits,
    boot.opponentUnits,
    boot.gameUnits,
    {},
    () => [6, 6, 1, 1][roll++ % 4],
  );
}

/** The stored log: a retained recording keeps its IDs and placements. */
function logOf(
  engine: InteractiveSession,
  producer: Producer,
): readonly IGameEvent[] {
  const events = engine.getSession().events;
  return producer === 'current' ? events : historicalBattleEvents(events);
}

async function writeLegacy(
  m: IMatchMeta,
  events: readonly IGameEvent[],
): Promise<void> {
  await store.createMatch(m);
  for (const e of events) await store.appendEvent(m.matchId, e);
}

function withoutSnapshot(events: readonly IGameEvent[]): IGameEvent[] {
  return events.map((e) => {
    if (e.type !== GameEventType.GameCreated) return e;
    const payload = e.payload as IGameCreatedPayload;
    return {
      ...e,
      payload: {
        ...payload,
        units: payload.units.map(
          ({ customUnitDefinition: _snapshot, ...unit }) => unit,
        ),
      },
    };
  });
}

function refuseHttp(): jest.Mock {
  resetCanonicalUnitService();
  const fetch = jest.fn(async () => {
    throw new Error('no HTTP listener');
  });
  global.fetch = fetch as unknown as typeof global.fetch;
  return fetch;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'mp-recovery2-legacy-'));
  resetUnitRepository();
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'journal.db') }).initialize();
  store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
  _setCombatJournalAuthorityModeForTests('off');
  global.fetch = (async (input) => {
    const url = new URL(String(input), 'http://localhost');
    const data = readFileSync(
      path.join(process.cwd(), 'public', decodeURIComponent(url.pathname)),
      'utf8',
    );
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(data) as unknown,
    } as Response;
  }) as typeof fetch;
});
afterEach(async () => {
  jest.restoreAllMocks();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  _setCombatJournalAuthorityModeForTests(null);
  store.close();
  resetUnitRepository();
  resetSQLiteService();
  if (!dir.startsWith(path.join(tmpdir(), 'mp-recovery2-legacy-')))
    throw new Error('Unexpected cleanup path');
  await rm(dir, { recursive: true, force: true });
});

it.each(PRODUCERS)(
  'repairs only committed terminal histories, logs once, and keeps unfinished recovery working (%s opening)',
  async (producer) => {
    const finished = meta('historical-finished');
    const ended = await engineFor(finished, producer);
    ended.concede(GameSide.Opponent);
    await writeLegacy(finished, logOf(ended, producer));
    const live = meta('unfinished-control');
    const unfinished = await engineFor(live, producer);
    await writeLegacy(live, logOf(unfinished, producer));
    // A copy of the finished log stored under another match: its own ID.
    const completed = meta('already-completed');
    await writeLegacy(
      completed,
      producer === 'current'
        ? logOf(await concededFor(completed), producer)
        : logOf(ended, producer),
    );
    await store.closeMatch(completed.matchId);
    const construct = jest.spyOn(ServerMatchHost, 'recover');
    const repaired = jest.spyOn(logger, 'info').mockImplementation(() => {});
    const publish = jest.fn();
    const stop = subscribeToCombatOutcome(publish);
    try {
      for (let restart = 0; restart < 2; restart++) {
        const recovered = await recoverActiveMatches(store);
        expect(recovered.failed).toEqual([]);
        expect([...recovered.hosts.keys()]).toEqual([live.matchId]);
        expect((await store.getMatchMeta(finished.matchId)).status).toBe(
          'completed',
        );
        expect((await store.getMatchMeta(live.matchId)).status).toBe('active');
      }
      expect(construct.mock.calls.map(([matchId]) => matchId)).toEqual([
        live.matchId,
        live.matchId,
      ]);
      expect(repaired).toHaveBeenCalledTimes(1);
      expect(repaired).toHaveBeenCalledWith(
        `[MatchRecovery] repaired completed match ${finished.matchId}`,
      );
      expect(publish).not.toHaveBeenCalled();
    } finally {
      stop();
      construct.mockRestore();
      repaired.mockRestore();
    }
  },
);

/**
 * One phase step as release 4 plays it. The initiative winner chooses the
 * order once the roll is pending; it sends the player side first so the
 * host's later Move is the active activation and only the receipt fence
 * can refuse it. A sequenced phase advances only after every pending
 * activation is passed. Unsequenced (legacy) sessions advance directly.
 */
function advanceSequenced(engine: InteractiveSession): void {
  if (pendingInitiativeWinner(engine.getSession()) !== null) {
    engine.advancePhase(GameSide.Player);
    return;
  }
  if (engine.getState().sequencedTurns)
    for (
      let unitId = getActivePhaseUnitId(engine.getSession());
      unitId !== null;
      unitId = getActivePhaseUnitId(engine.getSession())
    )
      engine.passActivation(unitId);
  engine.advancePhase();
}

async function concededFor(m: IMatchMeta): Promise<InteractiveSession> {
  const engine = await engineFor(m, 'current');
  engine.concede(GameSide.Opponent);
  return engine;
}

it.each(PRODUCERS)(
  'boots the real activated prefix with unit capabilities and preserves the missing-receipt fence (%s opening)',
  async (producer) => {
    const m = meta('recovery2-rewound-boot'),
      engine = await engineFor(m, producer);
    for (
      let i = 0;
      i < 6 && engine.getState().phase !== GamePhase.Movement;
      i++
    )
      advanceSequenced(engine);
    expect(engine.getState().phase).toBe(GamePhase.Movement);
    if (engine.getState().sequencedTurns)
      expect(engine.getState().firstMover).toBe(GameSide.Player);
    const prefix = [...logOf(engine, producer)],
      targetRevision = prefix.length;
    advanceSequenced(engine);
    expect(engine.getState().phase).not.toBe(GamePhase.Movement);
    expect(logOf(engine, producer).length).toBeGreaterThan(targetRevision);
    _setCombatJournalAuthorityModeForTests('enabled');
    await store.createMatch(m);
    // Two orders, so the rewind target is where one order ends.
    const log = logOf(engine, producer);
    for (const [commandId, expectedRevision, events] of [
      ['opening-log', 0, log.slice(0, targetRevision)],
      ['after-target', targetRevision, log.slice(targetRevision)],
    ] as const)
      expect(
        await store.appendCommandBatch(m.matchId, {
          commandId,
          actorId: 'host',
          expectedRevision,
          events,
        }),
      ).toMatchObject({ kind: 'committed' });
    const db = getSQLiteService().getDatabase(),
      branches = new SQLiteEventHistoryBranchStore(db),
      stream = matchStreamRef(m.matchId);
    const head = readEffectiveStreamHead(db, branches, stream),
      effective = branches.readEffectiveHead(stream)!;
    const result = await commitGmCombatRewind(
      buildGmCombatRewindCommitDeps({
        store,
        meta: m,
        priorHeadRevision: head.revision,
        nowIso: () => AT,
      }),
      {
        actorId: 'host',
        role: 'gm',
        gameId: m.matchId,
        ownedStateRefs: [`game:${m.matchId}`],
      },
      {
        matchId: m.matchId,
        targetRevision,
        expectedBranchId: head.branchId,
        expectedRevision: head.revision,
        expectedDigest: head.digest,
        expectedGeneration: effective.effectiveGeneration,
        actor: 'host',
        reason: 'boot fixture',
      },
    );
    expect(result.kind).toBe('committed');
    if (result.kind !== 'committed') throw new Error('Rewind fixture failed');
    store.close();
    resetUnitRepository();
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'journal.db') }).initialize();
    store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
    _setCombatJournalAuthorityModeForTests('off');
    const fetch = refuseHttp(),
      boot = await recoverActiveMatches(store);
    expect(boot.failed).toEqual([]);
    const host = boot.hosts.get(m.matchId)!;
    expect(host).toBeDefined();
    expect(host.servedBranchId()).toBe(result.activatedBranchId);
    expect(host.getSessionForTests().events.map((e) => e.id)).toEqual(
      prefix.map((e) => e.id),
    );
    expect(host.getSessionForTests().currentState.phase).toBe(
      GamePhase.Movement,
    );
    const unitId = 'player-1-atlas-as7-d',
      from = host.getSessionForTests().currentState.units[unitId].position;
    const recoveredEngine = (host as unknown as { session: InteractiveSession })
      .session;
    expect(recoveredEngine.getMovementCapability(unitId)).not.toBeNull();
    expect(recoveredEngine.getUnitWeapons(unitId).length).toBeGreaterThan(0);
    // A crash immediately after branch activation has no matching command receipt.
    // Unit hydration must not bypass that separate, pre-existing rollback fence.
    const refused = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    const messages = await host.handleIntent({
      kind: 'Intent',
      matchId: m.matchId,
      playerId: 'host',
      ts: AT,
      intent: {
        kind: 'Move',
        unitId,
        to: { q: from.q, r: from.r - 1 },
        facing: Facing.North,
        movementType: 'walk',
      },
    });
    expect(messages).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'INTERNAL_ERROR',
        reason: 'Unable to process the command.',
      }),
    ]);
    expect(host.getSessionForTests().events.map((e) => e.id)).toEqual(
      prefix.map((e) => e.id),
    );
    expect(refused).toHaveBeenCalledWith(
      '[multiplayer] intent refused',
      expect.objectContaining({
        matchId: m.matchId,
        code: 'INTERNAL_ERROR',
        diagnostic: 'rollback-reader-blocked:missing-journal-head',
      }),
    );
    expect(fetch).not.toHaveBeenCalled();
  },
);

it('recovers a custom-ref without a recorded snapshot through the stored definition', async () => {
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'Recovery2',
    data: { ...atlas, variant: 'Recovery2' },
  });
  expect(created.success).toBe(true);
  if (!created.success || !created.data)
    throw new Error('Custom fixture failed');
  // Historical only: a producer 3 opening always records the snapshot.
  const m = meta('recovery2-custom-present', created.data.id),
    engine = await engineFor(m, 'legacy');
  const events = withoutSnapshot(logOf(engine, 'legacy'));
  await writeLegacy(m, events);
  const fetch = refuseHttp(),
    boot = await recoverActiveMatches(store);
  expect(boot.failed).toEqual([]);
  expect(boot.hosts.get(m.matchId)).toBeDefined();
  const rebuilt = await rebuildSessionFromEvents(m.matchId, events);
  expect(rebuilt.getMovementCapability('player-1-atlas-as7-d')).not.toBeNull();
  expect(rebuilt.getUnitWeapons('player-1-atlas-as7-d').length).toBeGreaterThan(
    0,
  );
  expect(fetch).not.toHaveBeenCalled();
});

it.each(PRODUCERS)(
  'fails only the missing-definition custom match instead of silently skipping it (%s healthy control)',
  async (producer) => {
    const created = getUnitRepository().create({
      chassis: 'Atlas',
      variant: 'Recovery2Missing',
      data: { ...atlas, variant: 'Recovery2Missing' },
    });
    if (!created.success || !created.data)
      throw new Error('Custom fixture failed');
    const bad = meta('recovery2-custom-missing', created.data.id),
      good = meta('recovery2-healthy');
    // The missing-definition match is historical: no recorded snapshot.
    await writeLegacy(
      bad,
      withoutSnapshot(logOf(await engineFor(bad, 'legacy'), 'legacy')),
    );
    await writeLegacy(good, logOf(await engineFor(good, producer), producer));
    expect(getUnitRepository().delete(created.data.id).success).toBe(true);
    const fetch = refuseHttp(),
      boot = await recoverActiveMatches(store);
    expect(boot.failed).toEqual([bad.matchId]);
    expect(boot.hosts.has(bad.matchId)).toBe(false);
    expect(boot.hosts.has(good.matchId)).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  },
);
