/**
 * Phase 5: a hosted match whose GM rewind was committed and fully applied
 * resumes after a cold restart exactly where the live rebuilt host stood.
 * Restart recovery re-derives the rewound effective generation from the
 * recorded evidence (the activated journal path, the supersession chain
 * and the cut match log) and then holds the head to the receipt's
 * post-state digest as before. The next command plays the same events,
 * state and server dice as uninterrupted play.
 *
 * Where the evidence is short of the head, restart still fails closed: a
 * cut inside a command batch leaves no recorded post-state digest for the
 * head, and a changed log or supersession row leaves the generation
 * unexplained.
 */

import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchCommandReceipt } from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import { buildGmCombatRewindCommitDeps } from '@/api-routes/rewindCommitDeps';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { dropMatchRecord } from '@/lib/multiplayer/server/DurableMatchStore.record';
import { revisionForMatchSequence } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { resetNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { SeededD6Roller } from '@/simulation/core';
import {
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay/GameSessionInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';

import { CryptoDiceRoller } from '../CryptoDiceRoller';
import { DurableMatchStore } from '../DurableMatchStore';
import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import { splitsAnOrder } from '../history/gmRewindPoints';
import { recoverActiveMatches } from '../MatchRecovery';
import { proveRewoundEffectiveGeneration } from '../matchRewoundRollbackGeneration';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
} from '../matchUnitBootstrap';
import {
  selectRecoveredMatchRollbackReader,
  ServerMatchHost,
} from '../ServerMatchHost';
import { readActivatedRewindPath } from '../ServerMatchHostRewindRebuild';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';

jest.mock('../history/gmRewindPoints', () => {
  const actual = jest.requireActual<typeof import('../history/gmRewindPoints')>(
    '../history/gmRewindPoints',
  );
  return { ...actual, splitsAnOrder: jest.fn(actual.splitsAnOrder) };
});

const MATCH_ID = 'phase5-rewound-restart';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const AT = '2026-12-14T00:00:00.000Z';
const ATTACKER = 'player-1-atlas-as7-d';
const TARGET = 'opponent-1-marauder-mad-3r';
const RECORDED: RecordedHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 4,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
};

/** Server dice: a fixed script indexed by draw, unrelated to any seed. */
const SCRIPT = [3, 5, 2, 6, 1, 4, 6, 2, 5, 3, 4, 1, 6, 3, 2, 5, 1, 3, 2, 4];

class ScriptedServerDice {
  draws = 0;
  next = (): number => {
    const index = this.draws;
    this.draws += 1;
    return SCRIPT[index % SCRIPT.length];
  };
  valuesFrom(start: number, count: number): number[] {
    const saved = this.draws;
    this.draws = start;
    const out = Array.from({ length: count }, () => this.next());
    this.draws = saved;
    return out;
  }
}

function hostedMeta(): IMatchMeta {
  return {
    matchId: MATCH_ID,
    hostPlayerId: 'host',
    playerIds: ['host', 'guest'],
    sideAssignments: [
      { playerId: 'host', side: 'player' },
      { playerId: 'guest', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: {
      mapRadius: 4,
      turnLimit: 8,
      fogOfWar: false,
      houseRules: RECORDED,
    },
    seats: defaultSeats('1v1').map((seat, index) => ({
      ...seat,
      occupant:
        index === 0
          ? { playerId: 'host', displayName: 'Host' }
          : { playerId: 'guest', displayName: 'Guest' },
    })),
    unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 4),
  };
}

/** Real seat owners: `host` holds the Player side, `guest` the Opponent. */
const turns = createHostedTurnDriver(MATCH_ID);

/** Deep copy minus what a wall clock or a random UUID writes. */
function scrub<T>(value: T): unknown {
  return JSON.parse(
    JSON.stringify(value, (key, field: unknown) =>
      key === 'timestamp' ||
      (key === 'id' && typeof field === 'string' && UUID.test(field))
        ? undefined
        : field,
    ),
  ) as unknown;
}

/** Stored and broadcast copies carry roll and intent stamps; a fold does not. */
function unstamped(events: readonly IGameEvent[]): unknown[] {
  return events.map((event) => {
    const {
      rolls: _rolls,
      intentId: _intentId,
      ...payload
    } = event.payload as unknown as Record<string, unknown>;
    return scrub({ ...event, payload });
  });
}

interface IOutcome {
  readonly config: IGameSession['config'];
  readonly currentState: unknown;
  readonly nextEvents: unknown[];
  readonly allEvents: unknown[];
  readonly nextStored: unknown[];
  readonly drawsBefore: number;
  readonly drawsAfter: number;
}

describe('a committed, applied hosted rewind after a cold restart', () => {
  let dir: string;
  let store: DurableMatchStore;
  let dice: ScriptedServerDice;
  const realFetch = global.fetch;

  function openJournal(): void {
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'journal.db') }).initialize();
  }

  function openStore(): DurableMatchStore {
    return new DurableMatchStore({ path: path.join(dir, 'matches.db') });
  }

  /** Process death: nothing is closed or completed, only dropped. */
  async function coldRestart(
    beforeBoot: (fresh: DurableMatchStore) => void = () => {},
  ): Promise<ServerMatchHost> {
    store.close();
    resetCanonicalUnitService();
    resetNodeCanonicalUnitService();
    openJournal();
    store = openStore();
    beforeBoot(store);
    const result = await recoverActiveMatches(store);
    expect(result.failed).toEqual([]);
    const host = result.hosts.get(MATCH_ID);
    if (!host) throw new Error('hosted match was not recovered');
    return host;
  }

  async function resetWorld(): Promise<void> {
    store.close();
    resetCanonicalUnitService();
    resetNodeCanonicalUnitService();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    dir = await mkdtemp(path.join(tmpdir(), 'p5-rewound-restart-'));
    openJournal();
    store = openStore();
    dice = new ScriptedServerDice();
  }

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'p5-rewound-restart-'));
    openJournal();
    store = openStore();
    dice = new ScriptedServerDice();
    _setCombatJournalAuthorityModeForTests('enabled');
    jest
      .spyOn(CryptoDiceRoller.prototype, 'd6')
      .mockImplementation(() => dice.next());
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
    _setCombatJournalAuthorityModeForTests(null);
    jest.restoreAllMocks();
    global.fetch = realFetch;
    resetCanonicalUnitService();
    resetNodeCanonicalUnitService();
    store.close();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  async function openHostedMatch(): Promise<ServerMatchHost> {
    const meta = hostedMeta();
    await store.createMatch(meta);
    const bootstrap = await buildMatchHostBootstrapFromMeta(meta);
    const host = ServerMatchHost.create(MATCH_ID, store, {
      ...bootstrap,
      journalAuthority: true,
    });
    await host.whenOpeningSaved();
    return host;
  }

  /**
   * Initiative (rolls, then the winner hands the first move to the Player
   * side), then every unit passes its movement, leaving the weapon-attack
   * phase open with the attacker active.
   */
  async function playToWeaponAttack(
    host: ServerMatchHost,
    tag: string,
  ): Promise<void> {
    await turns.playToWeaponAttack(host, tag);
    expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(ATTACKER);
  }

  /** Two real commands the rewind must discard. */
  async function abandonTwo(host: ServerMatchHost, tag: string): Promise<void> {
    await turns.step(host, tag);
    await turns.step(host, tag);
  }

  /** The next action: a declared attack and its resolution, with dice. */
  async function nextAction(host: ServerMatchHost): Promise<IOutcome> {
    const drawsBefore = dice.draws;
    const head = host.getSessionForTests().events.length;
    const headSequence = host.getSessionForTests().events.at(-1)!.sequence;
    const weaponIds = (
      host as unknown as { readonly session: InteractiveSession }
    ).session
      .getUnitWeapons(ATTACKER)
      .filter((weapon) => /laser/i.test(weapon.name))
      .slice(0, 2)
      .map((weapon) => weapon.id);
    expect(weaponIds).toHaveLength(2);
    // The attacker shoots first; its seat orders the fire.
    expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(ATTACKER);
    await turns.submit(host, {
      intentId: 'next-attack',
      playerId: turns.seatOf(GameSide.Player),
      intent: {
        kind: 'Attack',
        attackerId: ATTACKER,
        targetId: TARGET,
        weaponIds,
      },
    });
    // The target holds its fire, and the phase close resolves the attack.
    expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(TARGET);
    await turns.finishPhase(host, 'next');
    const session = host.getSessionForTests();
    expect(session.currentState.phase).not.toBe(GamePhase.WeaponAttack);
    expect(session.currentState.status).not.toBe(GameStatus.Completed);
    return {
      config: session.config,
      currentState: scrub(session.currentState),
      nextEvents: unstamped(session.events.slice(head)),
      allEvents: unstamped(session.events),
      nextStored: scrub(
        await store.getEvents(MATCH_ID, headSequence + 1),
      ) as unknown[],
      drawsBefore,
      drawsAfter: dice.draws,
    };
  }

  /** The action after: phases until turn 2 movement, rolling initiative. */
  async function followUpAction(host: ServerMatchHost): Promise<IOutcome> {
    return advanceToMovement(host, 2, 'follow');
  }

  /** Phases until `turn`'s movement, rolling that turn's initiative. */
  async function advanceToMovement(
    host: ServerMatchHost,
    turn: number,
    tag: string,
  ): Promise<IOutcome> {
    const drawsBefore = dice.draws;
    const head = host.getSessionForTests().events.length;
    const headSequence = host.getSessionForTests().events.at(-1)!.sequence;
    await turns.driveTo(host, tag, GamePhase.Movement, turn);
    const session = host.getSessionForTests();
    expect(session.currentState.turn).toBe(turn);
    expect(session.currentState.phase).toBe(GamePhase.Movement);
    return {
      config: session.config,
      currentState: scrub(session.currentState),
      nextEvents: unstamped(session.events.slice(head)),
      allEvents: unstamped(session.events),
      nextStored: scrub(
        await store.getEvents(MATCH_ID, headSequence + 1),
      ) as unknown[],
      drawsBefore,
      drawsAfter: dice.draws,
    };
  }

  /** Uninterrupted play: the reference every resumed run must equal. */
  async function uninterrupted(): Promise<{
    readonly next: IOutcome;
    readonly followUp: IOutcome;
    readonly third: IOutcome;
  }> {
    const host = await openHostedMatch();
    await playToWeaponAttack(host, 'p');
    const next = await nextAction(host);
    const followUp = await followUpAction(host);
    return {
      next,
      followUp,
      third: await advanceToMovement(host, 3, 'third'),
    };
  }

  /** The rolls drawn were the server script's, not the public seed's. */
  function expectServerRolls(outcome: IOutcome): void {
    const consumed = outcome.drawsAfter - outcome.drawsBefore;
    expect(consumed).toBeGreaterThan(0);
    const scripted = dice.valuesFrom(outcome.drawsBefore, consumed);
    const publicStream = new SeededD6Roller(outcome.config.seed!);
    expect(scripted).not.toEqual(
      Array.from({ length: consumed }, () => publicStream.rollD6()),
    );
    const stamped = (
      outcome.nextStored as { payload?: { rolls?: unknown } }[]
    ).flatMap((event) =>
      Array.isArray(event.payload?.rolls)
        ? (event.payload!.rolls as number[])
        : [],
    );
    expect(stamped.length).toBeGreaterThan(0);
    expect(scripted.slice(0, stamped.length)).toEqual(stamped);
  }

  /**
   * Play to the weapon-attack phase, abandon two commands, then commit a GM
   * rewind to `target` (default: the weapon-attack head) and apply it to
   * the live host, as the route does. `target` also receives the receipt of
   * the winner's order choice, the command that opened movement.
   */
  async function rewoundLiveHost(
    target?: (
      host: ServerMatchHost,
      orderChoice: IMatchCommandReceipt,
    ) => Promise<number>,
  ): Promise<{
    readonly host: ServerMatchHost;
    readonly drawsAtTarget: number;
    readonly branchId: string;
    readonly effectiveGeneration: number;
    readonly targetRevision: number;
  }> {
    const host = await openHostedMatch();
    await turns.driveTo(host, 'p', GamePhase.Movement);
    const orderChoice = (await store.getLastCommandReceipt(MATCH_ID))!;
    await playToWeaponAttack(host, 'p');
    const drawsAtTarget = dice.draws;
    const targetRevision = target
      ? await target(host, orderChoice)
      : revisionForMatchSequence(
          host.getSessionForTests().events.at(-1)!.sequence,
        );
    await abandonTwo(host, 'abandoned');
    const committed = await commitRewind(host, targetRevision);
    return { host, drawsAtTarget, ...committed, targetRevision };
  }

  /**
   * Commit a GM rewind of the effective branch to `targetRevision` with the
   * route's deps, then apply it to the live host, as the route does.
   */
  async function commitRewind(
    host: ServerMatchHost,
    targetRevision: number,
  ): Promise<{
    readonly branchId: string;
    readonly priorBranchId: string;
    readonly effectiveGeneration: number;
  }> {
    const db = getSQLiteService().getDatabase();
    const branches = new SQLiteEventHistoryBranchStore(db);
    const stream = matchStreamRef(MATCH_ID);
    const head = readEffectiveStreamHead(db, branches, stream);
    const effective = branches.readEffectiveHead(stream)!;
    const committed = await commitGmCombatRewind(
      buildGmCombatRewindCommitDeps({
        store,
        meta: hostedMeta(),
        priorHeadRevision: head.revision,
        nowIso: () => AT,
      }),
      {
        actorId: 'host',
        role: 'gm',
        gameId: MATCH_ID,
        ownedStateRefs: [`game:${MATCH_ID}`],
      },
      {
        matchId: MATCH_ID,
        targetRevision,
        expectedBranchId: head.branchId,
        expectedRevision: head.revision,
        expectedDigest: head.digest,
        expectedGeneration: effective.effectiveGeneration,
        actor: 'host',
        reason: 'phase 5 rewound restart resume',
      },
    );
    if (committed.kind !== 'committed') {
      throw new Error(`rewind refused: ${JSON.stringify(committed)}`);
    }
    await host.rebuildFromActivatedBranch({
      branchId: committed.activatedBranchId,
      effectiveRevision: targetRevision,
      effectiveGeneration: committed.effectiveGeneration,
    });
    return {
      branchId: committed.activatedBranchId,
      priorBranchId: committed.priorBranchId,
      effectiveGeneration: committed.effectiveGeneration,
    };
  }

  /** The owner's answer for the session the recovered host holds. */
  async function selectionOf(host: ServerMatchHost) {
    return selectRecoveredMatchRollbackReader(
      MATCH_ID,
      store,
      (host as unknown as { readonly session: InteractiveSession }).session,
    );
  }

  /** The generation proof for the session the recovered host holds. */
  async function generationProofOf(
    host: ServerMatchHost,
    branchId: string,
    effectiveGeneration = 2,
  ) {
    return proveRewoundEffectiveGeneration(
      MATCH_ID,
      store,
      { branchId, effectiveGeneration },
      host.getSessionForTests().events,
    );
  }

  /**
   * A blocked host refuses the command and changes nothing. The wire error
   * is redacted; the reason is the owner's selection, asserted beside it.
   */
  async function expectRefused(host: ServerMatchHost): Promise<void> {
    const before = scrub(host.getSessionForTests().events);
    const storedBefore = scrub(await store.getEvents(MATCH_ID, 0));
    const drawsBefore = dice.draws;
    const messages = await host.handleIntent(
      turns.envelope('after-restart', { kind: 'AdvancePhase' }),
    );
    expect(messages).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'INTERNAL_ERROR',
        intentId: 'after-restart',
      }),
    ]);
    expect(scrub(host.getSessionForTests().events)).toEqual(before);
    expect(scrub(await store.getEvents(MATCH_ID, 0))).toEqual(storedBefore);
    expect(dice.draws).toBe(drawsBefore);
  }

  it('resumes a boundary rewind restarted before its next command as uninterrupted play', async () => {
    const baseline = await uninterrupted();
    await resetWorld();
    const rewound = await rewoundLiveHost();
    const liveEvents = unstamped(rewound.host.getSessionForTests().events);
    expect(rewound.effectiveGeneration).toBe(2);

    const restarted = await coldRestart();
    expect(unstamped(restarted.getSessionForTests().events)).toEqual(
      liveEvents,
    );
    expect(await selectionOf(restarted)).toEqual({
      kind: 'journal-compatible',
      head: expect.objectContaining({
        streamType: 'match',
        streamId: MATCH_ID,
        branchId: rewound.branchId,
        revision: rewound.targetRevision - 1,
        effectiveGeneration: 2,
      }),
    });
    expect(restarted.isJournalAuthorityEnabled()).toBe(true);

    // Same server callback values from the same point as uninterrupted play.
    dice.draws = rewound.drawsAtTarget;
    const resumed = await nextAction(restarted);
    expect(resumed.config).toEqual(baseline.next.config);
    expect(resumed.currentState).toEqual(baseline.next.currentState);
    expect(resumed.nextEvents).toEqual(baseline.next.nextEvents);
    expect(resumed.allEvents).toEqual(baseline.next.allEvents);
    expect(resumed.nextStored).toEqual(baseline.next.nextStored);
    expectServerRolls(resumed);
  }, 120000);

  // Going back to an older build: one that opens this match file knows its
  // version and the newest migration (an older one refuses both files, see
  // `assertMatchDatabaseNotNewer` and `newerDatabaseError`), but opens new
  // battles without a journal. The stored head decides, not that switch.
  it('keeps the corrected history on a build that opens new battles without a journal', async () => {
    const baseline = await uninterrupted();
    await resetWorld();
    const rewound = await rewoundLiveHost();
    const superseded = () => {
      const db = new Database(path.join(dir, 'matches.db'), { readonly: true });
      const row = db
        .prepare('SELECT COUNT(*) AS n FROM mp_match_events_superseded')
        .get();
      db.close();
      return row;
    };
    const setAside = superseded();
    expect(setAside).not.toEqual({ n: 0 });

    _setCombatJournalAuthorityModeForTests('off');
    const older = await coldRestart();
    expect(older.isJournalAuthorityEnabled()).toBe(true);
    dice.draws = rewound.drawsAtTarget;
    const played = await nextAction(older);
    expect(played.allEvents).toEqual(baseline.next.allEvents);

    // Back on this build: the order given meanwhile stands on the same branch.
    _setCombatJournalAuthorityModeForTests('enabled');
    const newer = await coldRestart();
    expect(unstamped(newer.getSessionForTests().events)).toEqual(
      played.allEvents,
    );
    expect(await selectionOf(newer)).toMatchObject({
      kind: 'journal-compatible',
      head: { branchId: rewound.branchId, effectiveGeneration: 2 },
    });
    expect(superseded()).toEqual(setAside);
  }, 120000);

  it('resumes a rewound match played on its branch, restarted, as uninterrupted play', async () => {
    const baseline = await uninterrupted();
    await resetWorld();
    const rewound = await rewoundLiveHost();
    dice.draws = rewound.drawsAtTarget;
    const live = await nextAction(rewound.host);
    expect(live.allEvents).toEqual(baseline.next.allEvents);

    const restarted = await coldRestart();
    expect(unstamped(restarted.getSessionForTests().events)).toEqual(
      live.allEvents,
    );
    expect((await selectionOf(restarted)).kind).toBe('journal-compatible');
    const followed = await followUpAction(restarted);
    expect(followed.config).toEqual(baseline.followUp.config);
    expect(followed.currentState).toEqual(baseline.followUp.currentState);
    expect(followed.nextEvents).toEqual(baseline.followUp.nextEvents);
    expect(followed.allEvents).toEqual(baseline.followUp.allEvents);
    expect(followed.nextStored).toEqual(baseline.followUp.nextStored);
    expectServerRolls(followed);
  }, 120000);

  it('keeps a cut inside a command batch blocked: no post-state digest names that head', async () => {
    // The commit now refuses a target inside a command. The order check
    // answers no once here, to store the rows such a rewind leaves behind.
    jest.mocked(splitsAnOrder).mockReturnValueOnce(false);
    const rewound = await rewoundLiveHost(async (_host, receipt) => {
      // Version 4 movement passes and closes one event per command; the
      // order choice records the order and opens movement in one batch,
      // so it must span events for a cut to fall inside it.
      expect(receipt.lastRevision).toBeGreaterThan(receipt.firstRevision);
      return revisionForMatchSequence(receipt.firstRevision);
    });
    const restarted = await coldRestart();
    // The generation is proven; the head's post-state is what is missing.
    expect(await generationProofOf(restarted, rewound.branchId)).toEqual({
      kind: 'proven',
      effectiveGeneration: 2,
    });
    expect(await selectionOf(restarted)).toMatchObject({
      kind: 'blocked',
      reason: 'missing-journal-head',
    });
    expect(rewound.effectiveGeneration).toBe(2);
    await expectRefused(restarted);
  }, 120000);

  it('proves the generation only for the journal head and its exact path', async () => {
    const rewound = await rewoundLiveHost();
    const restarted = await coldRestart();
    const events = restarted.getSessionForTests().events;
    const prove = (
      head: { branchId: string; effectiveGeneration: number },
      session: readonly IGameEvent[],
    ) => proveRewoundEffectiveGeneration(MATCH_ID, store, head, session);
    const head = { branchId: rewound.branchId, effectiveGeneration: 2 };

    expect(await prove(head, events)).toEqual({
      kind: 'proven',
      effectiveGeneration: 2,
    });
    expect(await prove({ ...head, effectiveGeneration: 3 }, events)).toEqual({
      kind: 'unproven',
      reason: 'the journal head is not the started head',
    });
    expect(await prove({ ...head, branchId: 'other' }, events)).toEqual({
      kind: 'unproven',
      reason: 'the journal head is not the started head',
    });
    expect(
      await prove({ branchId: 'main', effectiveGeneration: 2 }, events),
    ).toEqual({ kind: 'unproven', reason: 'the head is on the live path' });
    const changed = events.map((event, at) =>
      at === events.length - 1
        ? { ...event, payload: { ...event.payload, tampered: 1 } }
        : event,
    ) as IGameEvent[];
    expect(await prove(head, changed)).toEqual({
      kind: 'unproven',
      reason: 'the recovered session is not the effective path',
    });
    expect(await prove(head, events.slice(0, -1))).toEqual({
      kind: 'unproven',
      reason: 'the recovered session is not the effective path',
    });
  }, 120000);

  it.each([
    {
      name: 'the first supersession recorded against another live-path branch',
      reason: "was not created on 'root'",
      tamper: () => {
        const db = getSQLiteService().getDatabase();
        for (const { name } of db
          .prepare(
            `SELECT name FROM sqlite_master
              WHERE type = 'trigger' AND tbl_name = 'event_history_supersessions'`,
          )
          .all() as { name: string }[])
          db.exec(`DROP TRIGGER "${name}"`);
        // This stream never held a `root` branch row; the tamper drops the key.
        db.pragma('foreign_keys = OFF');
        const moved = db
          .prepare(
            `UPDATE event_history_supersessions
                SET superseded_branch_id = 'root'
              WHERE stream_type = 'match' AND stream_id = ?
                AND superseded_branch_id <> 'root'`,
          )
          .run(MATCH_ID);
        db.pragma('foreign_keys = ON');
        expect(moved.changes).toBe(1);
      },
    },
    {
      name: 'a match log row changed after the cut',
      reason: 'the match log is not the effective path',
      tamper: (fresh: DurableMatchStore) => {
        const db = (
          fresh as unknown as { readonly db: import('better-sqlite3').Database }
        ).db;
        const changed = db
          .prepare(
            `UPDATE mp_match_events
                SET event_json = json_set(event_json, '$.payload.tampered', 1)
              WHERE match_id = ?
                AND sequence = (SELECT MAX(sequence) FROM mp_match_events
                                 WHERE match_id = ?)`,
          )
          .run(MATCH_ID, MATCH_ID);
        expect(changed.changes).toBe(1);
        // Without a record, as a match from before it: recovery refuses a
        // recorded match with a changed row before it looks at generations.
        dropMatchRecord(db, MATCH_ID);
      },
    },
    {
      name: 'the supersession that explains the generation removed',
      reason: "the supersessions end at 'none' generation 1",
      tamper: () => {
        const db = getSQLiteService().getDatabase();
        for (const { name } of db
          .prepare(
            `SELECT name FROM sqlite_master
              WHERE type = 'trigger' AND tbl_name = 'event_history_supersessions'`,
          )
          .all() as { name: string }[])
          db.exec(`DROP TRIGGER "${name}"`);
        const removed = db
          .prepare(
            `DELETE FROM event_history_supersessions
              WHERE stream_type = 'match' AND stream_id = ?`,
          )
          .run(MATCH_ID);
        expect(removed.changes).toBe(1);
      },
    },
    {
      name: 'a supersession that skips the first generation',
      reason: 'supersession 2->3 does not follow generation 1',
      tamper: () => {
        const db = getSQLiteService().getDatabase();
        for (const { name } of db
          .prepare(
            `SELECT name FROM sqlite_master
              WHERE type = 'trigger' AND tbl_name = 'event_history_supersessions'`,
          )
          .all() as { name: string }[])
          db.exec(`DROP TRIGGER "${name}"`);
        const moved = db
          .prepare(
            `UPDATE event_history_supersessions
                SET prior_generation = 2, replacement_generation = 3
              WHERE stream_type = 'match' AND stream_id = ?`,
          )
          .run(MATCH_ID);
        expect(moved.changes).toBe(1);
      },
    },
  ])(
    'keeps the rewound generation blocked with $name',
    async ({ reason, tamper }) => {
      const rewound = await rewoundLiveHost();
      const restarted = await coldRestart(tamper);
      expect(await generationProofOf(restarted, rewound.branchId)).toEqual({
        kind: 'unproven',
        reason: expect.stringContaining(reason),
      });
      expect(await selectionOf(restarted)).toMatchObject({
        kind: 'blocked',
        reason: 'unsupported-effective-generation',
      });
      expect(restarted.isJournalAuthorityEnabled()).toBe(false);
      await expectRefused(restarted);
    },
    120000,
  );

  /**
   * Two sequential committed rewinds, both cut at command boundaries. The
   * first takes the weapon-attack head back (generation 2). The attack and
   * its resolution are played on that branch, two more commands follow, and
   * the second rewind takes that branch back to the resolved head
   * (generation 3). `expected`, when given, is the uninterrupted log the
   * live host must hold at each cut.
   */
  async function twiceRewoundLiveHost(expected?: {
    readonly atFirst: readonly unknown[];
    readonly atSecond: readonly unknown[];
  }) {
    const first = await rewoundLiveHost();
    const host = first.host;
    expect(first.effectiveGeneration).toBe(2);
    if (expected)
      expect(unstamped(host.getSessionForTests().events)).toEqual(
        expected.atFirst,
      );
    dice.draws = first.drawsAtTarget;
    await nextAction(host);
    const drawsAtSecond = dice.draws;
    const secondTarget = revisionForMatchSequence(
      host.getSessionForTests().events.at(-1)!.sequence,
    );
    if (expected)
      expect(unstamped(host.getSessionForTests().events)).toEqual(
        expected.atSecond,
      );
    await abandonTwo(host, 'abandoned-again');
    const second = await commitRewind(host, secondTarget);
    expect(second.effectiveGeneration).toBe(3);
    expect(second.priorBranchId).toBe(first.branchId);
    if (expected)
      expect(unstamped(host.getSessionForTests().events)).toEqual(
        expected.atSecond,
      );
    return { host, first, second, secondTarget, drawsAtSecond };
  }

  /** The recorded chain: both supersessions and every branch's standing. */
  function expectRecordedChain(firstBranch: string, secondBranch: string) {
    const branches = new SQLiteEventHistoryBranchStore(
      getSQLiteService().getDatabase(),
    );
    const stream = matchStreamRef(MATCH_ID);
    expect(
      [...branches.readSupersessions(stream)].sort(
        (a, b) => a.priorGeneration - b.priorGeneration,
      ),
    ).toEqual([
      expect.objectContaining({
        priorGeneration: 1,
        replacementGeneration: 2,
        supersededBranchId: 'main',
        replacementBranchId: firstBranch,
      }),
      expect.objectContaining({
        priorGeneration: 2,
        replacementGeneration: 3,
        supersededBranchId: firstBranch,
        replacementBranchId: secondBranch,
      }),
    ]);
    expect(branches.readBranch(stream, firstBranch)).toMatchObject({
      parentBranchId: 'main',
      status: 'superseded',
    });
    expect(branches.readBranch(stream, secondBranch)).toMatchObject({
      parentBranchId: firstBranch,
      status: 'effective',
    });
    expect(branches.readEffectiveHead(stream)).toMatchObject({
      branchId: secondBranch,
      effectiveGeneration: 3,
    });
  }

  it('resumes the second of two boundary rewinds, restarted before its next command, as uninterrupted play', async () => {
    const baseline = await uninterrupted();
    const atFirst = baseline.next.allEvents.slice(
      0,
      baseline.next.allEvents.length - baseline.next.nextEvents.length,
    );
    await resetWorld();
    const twice = await twiceRewoundLiveHost({
      atFirst,
      atSecond: baseline.next.allEvents,
    });
    const liveEvents = unstamped(twice.host.getSessionForTests().events);

    const restarted = await coldRestart();
    expectRecordedChain(twice.first.branchId, twice.second.branchId);
    expect(unstamped(restarted.getSessionForTests().events)).toEqual(
      liveEvents,
    );
    expect(
      await generationProofOf(restarted, twice.second.branchId, 3),
    ).toEqual({ kind: 'proven', effectiveGeneration: 3 });
    expect(await selectionOf(restarted)).toEqual({
      kind: 'journal-compatible',
      head: expect.objectContaining({
        streamType: 'match',
        streamId: MATCH_ID,
        branchId: twice.second.branchId,
        revision: twice.secondTarget - 1,
        effectiveGeneration: 3,
      }),
    });
    expect(restarted.isJournalAuthorityEnabled()).toBe(true);

    // Same server callback values from the same point as uninterrupted play.
    dice.draws = twice.drawsAtSecond;
    const resumed = await followUpAction(restarted);
    expect(resumed.config).toEqual(baseline.followUp.config);
    expect(resumed.currentState).toEqual(baseline.followUp.currentState);
    expect(resumed.nextEvents).toEqual(baseline.followUp.nextEvents);
    expect(resumed.allEvents).toEqual(baseline.followUp.allEvents);
    expect(resumed.nextStored).toEqual(baseline.followUp.nextStored);
    expectServerRolls(resumed);
  }, 180000);

  it('resumes the second of two boundary rewinds played on its branch, restarted, as uninterrupted play', async () => {
    const baseline = await uninterrupted();
    await resetWorld();
    const twice = await twiceRewoundLiveHost();
    dice.draws = twice.drawsAtSecond;
    const live = await followUpAction(twice.host);
    expect(live.allEvents).toEqual(baseline.followUp.allEvents);
    expect(live.nextStored).toEqual(baseline.followUp.nextStored);

    const restarted = await coldRestart();
    expectRecordedChain(twice.first.branchId, twice.second.branchId);
    expect(unstamped(restarted.getSessionForTests().events)).toEqual(
      live.allEvents,
    );
    expect(
      await generationProofOf(restarted, twice.second.branchId, 3),
    ).toEqual({ kind: 'proven', effectiveGeneration: 3 });
    expect(await selectionOf(restarted)).toMatchObject({
      kind: 'journal-compatible',
      head: { branchId: twice.second.branchId, effectiveGeneration: 3 },
    });
    const third = await advanceToMovement(restarted, 3, 'third');
    expect(third.config).toEqual(baseline.third.config);
    expect(third.currentState).toEqual(baseline.third.currentState);
    expect(third.nextEvents).toEqual(baseline.third.nextEvents);
    expect(third.allEvents).toEqual(baseline.third.allEvents);
    expect(third.nextStored).toEqual(baseline.third.nextStored);
    expectServerRolls(third);
  }, 180000);

  /** The supersession table refuses edits; a tampered copy drops the guard. */
  function unguardedJournal(): import('better-sqlite3').Database {
    const db = getSQLiteService().getDatabase();
    for (const { name } of db
      .prepare(
        `SELECT name FROM sqlite_master
          WHERE type = 'trigger' AND tbl_name = 'event_history_supersessions'`,
      )
      .all() as { name: string }[])
      db.exec(`DROP TRIGGER "${name}"`);
    return db;
  }

  it.each([
    {
      name: 'the generation-2 supersession removed',
      reason: () => 'supersession 2->3 does not follow generation 1',
      tamper: () => {
        const removed = unguardedJournal()
          .prepare(
            `DELETE FROM event_history_supersessions
              WHERE stream_type = 'match' AND stream_id = ?
                AND replacement_generation = 2`,
          )
          .run(MATCH_ID);
        expect(removed.changes).toBe(1);
      },
    },
    {
      name: 'the generation-2 supersession detached from its branch',
      reason: () => "branch 'detached' was not created on 'main'",
      tamper: () => {
        const db = unguardedJournal();
        db.pragma('foreign_keys = OFF');
        const moved = db
          .prepare(
            `UPDATE event_history_supersessions
                SET replacement_branch_id = 'detached'
              WHERE stream_type = 'match' AND stream_id = ?
                AND replacement_generation = 2`,
          )
          .run(MATCH_ID);
        db.pragma('foreign_keys = ON');
        expect(moved.changes).toBe(1);
      },
    },
    {
      name: 'the generation-2 supersession recorded against the latest branch',
      reason: (latest: string) =>
        `supersession to generation 2 replaces '${latest}', not the effective line`,
      tamper: (latest: string) => {
        const moved = unguardedJournal()
          .prepare(
            `UPDATE event_history_supersessions
                SET superseded_branch_id = ?
              WHERE stream_type = 'match' AND stream_id = ?
                AND replacement_generation = 2`,
          )
          .run(latest, MATCH_ID);
        expect(moved.changes).toBe(1);
      },
    },
  ])(
    'blocks the second rewind with $name while the latest head is intact',
    async ({ reason, tamper }) => {
      const twice = await twiceRewoundLiveHost();
      const liveEvents = unstamped(twice.host.getSessionForTests().events);
      const restarted = await coldRestart(() => tamper(twice.second.branchId));

      // The latest head, its branch and its journal path are untouched.
      const db = getSQLiteService().getDatabase();
      const stream = matchStreamRef(MATCH_ID);
      const branches = new SQLiteEventHistoryBranchStore(db);
      expect(branches.readEffectiveHead(stream)).toMatchObject({
        branchId: twice.second.branchId,
        effectiveGeneration: 3,
      });
      expect(branches.readBranch(stream, twice.second.branchId)).toMatchObject({
        parentBranchId: twice.first.branchId,
        status: 'effective',
      });
      const path = (await readActivatedRewindPath(db, MATCH_ID))!;
      expect(path.branchId).toBe(twice.second.branchId);
      expect(path.effectiveGeneration).toBe(3);
      expect(unstamped(path.events)).toEqual(liveEvents);
      expect(unstamped(restarted.getSessionForTests().events)).toEqual(
        liveEvents,
      );

      expect(
        await generationProofOf(restarted, twice.second.branchId, 3),
      ).toEqual({ kind: 'unproven', reason: reason(twice.second.branchId) });
      expect(await selectionOf(restarted)).toEqual({
        kind: 'blocked',
        reason: 'unsupported-effective-generation',
        preserved: expect.anything(),
      });
      expect(restarted.isJournalAuthorityEnabled()).toBe(false);
      await expectRefused(restarted);
    },
    180000,
  );
});
