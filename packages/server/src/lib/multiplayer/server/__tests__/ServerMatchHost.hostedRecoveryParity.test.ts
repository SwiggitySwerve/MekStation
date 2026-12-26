/**
 * Phase 5 hosted match recovery: a hosted opening with server-resolved
 * house rules and scenario flags, recovered by reconnect, by a cold
 * restart through full replay or a checkpoint plus tail (under legacy and
 * journal authority), and by a GM rewind, plays its next actions exactly as
 * uninterrupted play does with the same server-supplied dice callback. No
 * private roll comes from the public `config.seed`, and every restart hands
 * the host a session the event-log owner produced.
 * @see docs/CAMPAIGN-HOUSE-RULES.md
 */

import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IInteractiveSessionRuntimeContext } from '@/engine/InteractiveSession.runtime';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import { buildGmCombatRewindCommitDeps } from '@/api-routes/rewindCommitDeps';
import { BranchCheckpointCache } from '@/lib/events/checkpoints/BranchCheckpointCache';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { revisionForMatchSequence } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { resetNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { SeededD6Roller } from '@/simulation/core';
import { recoverBattleDice } from '@/simulation/core/recoverBattleDice';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { isOwnedGameSession } from '@/utils/gameplay/gameSession';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';

import { CryptoDiceRoller } from '../CryptoDiceRoller';
import { DurableMatchStore } from '../DurableMatchStore';
import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import { matchStoreHistoryReader } from '../MatchCheckpointHistory';
import { recoverActiveMatches } from '../MatchRecovery';
import { consultMatchRecoveryJournalHead } from '../MatchRecoveryJournalHead';
import {
  createMatchSessionProjector,
  foldMatchSession,
  matchAuthoritativePipeline,
} from '../MatchSessionProjector';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
} from '../matchUnitBootstrap';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';

jest.mock('../MatchSessionProjector', () => {
  const actual = jest.requireActual<typeof import('../MatchSessionProjector')>(
    '../MatchSessionProjector',
  );
  return { ...actual, foldMatchSession: jest.fn(actual.foldMatchSession) };
});

jest.mock('@/simulation/core/recoverBattleDice', () => {
  const actual = jest.requireActual<
    typeof import('@/simulation/core/recoverBattleDice')
  >('@/simulation/core/recoverBattleDice');
  return { recoverBattleDice: jest.fn(actual.recoverBattleDice) };
});

const MATCH_ID = 'phase5-hosted-recovery';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const AT = '2026-12-14T00:00:00.000Z';
const ATTACKER = 'player-1-atlas-as7-d';
const TARGET = 'opponent-1-marauder-mad-3r';
const FLAGS = ['terrain:clear', 'forest_fire'];
const RECORDED: RecordedHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 4,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
};

/**
 * The server-supplied dice callback: a fixed script indexed by draw.
 * Its values are chosen independently of any seed, so a roll that
 * matched the public seed's stream instead would show up as a diff.
 */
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
      optionalRules: [...FLAGS],
      houseRules: RECORDED,
      contractId: 'contract-p5',
      scenarioId: 'scenario-p5',
      encounterId: 'encounter-p5',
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

function comparable(events: readonly IGameEvent[]): unknown[] {
  return scrub(events) as unknown[];
}

/**
 * The legacy live path stamps rolls and the intent id on the stored and
 * broadcast copies only; a recovered session is folded from those copies.
 * The in-memory comparison ignores exactly those two stamps; the stored
 * log is compared byte-for-byte separately.
 */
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

function runtimeContextOf(
  host: ServerMatchHost,
): IInteractiveSessionRuntimeContext {
  return (
    host as unknown as {
      readonly session: {
        readonly runtimeContext: IInteractiveSessionRuntimeContext;
      };
    }
  ).session.runtimeContext;
}

/**
 * On the legacy authority only, the server stamps a command id on the
 * first persisted event of each batch. The live turn list keeps the
 * pre-publication event. The cold host folds the stored copy instead.
 * The v4 movement close is a one-event batch. Expect that exact persisted
 * marker on restart and leave every other field of the live reference alone.
 * See hostStampState.observability.test.ts for the cross-surface contract.
 */
function afterMovementReload<
  T extends { currentState: unknown; stored: unknown[] },
>(baseline: T, journalAuthority: boolean) {
  if (journalAuthority) return baseline;
  const state = baseline.currentState as IGameSession['currentState'];
  const marker = state.turnEvents.find(
    (event) =>
      event.type === GameEventType.PhaseChanged &&
      event.phase === GamePhase.WeaponAttack,
  );
  if (!marker) throw new Error('Missing live shooting opener');
  expect(marker.payload).not.toHaveProperty('intentId');
  const stored = (baseline.stored as IGameEvent[]).find(
    (event) => event.sequence === marker.sequence,
  );
  expect(stored).toEqual({
    ...marker,
    payload: { ...marker.payload, intentId: 'p-t1-movement-advance' },
  });
  return {
    ...baseline,
    currentState: {
      ...state,
      turnEvents: state.turnEvents.map((event) =>
        event === marker ? stored : event,
      ),
    },
  };
}

interface IOutcome {
  readonly config: IGameSession['config'];
  readonly currentState: unknown;
  readonly nextEvents: unknown[];
  readonly allEvents: unknown[];
  readonly stored: unknown[];
  readonly nextStored: unknown[];
  readonly drawsBefore: number;
  readonly drawsAfter: number;
}

describe('Phase 5 hosted recovery parity', () => {
  let dir: string;
  let store: DurableMatchStore;
  let dice: ScriptedServerDice;
  const hosts: ServerMatchHost[] = [];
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
    hosts.length = 0;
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
    hosts.push(host);
    return host;
  }

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'p5-host-recover-'));
    openJournal();
    store = openStore();
    dice = new ScriptedServerDice();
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
    hosts.length = 0;
    _setCombatJournalAuthorityModeForTests(null);
    jest.restoreAllMocks();
    global.fetch = realFetch;
    resetCanonicalUnitService();
    resetNodeCanonicalUnitService();
    store.close();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  async function openHostedMatch(
    journalAuthority: boolean,
  ): Promise<ServerMatchHost> {
    const meta = hostedMeta();
    await store.createMatch(meta);
    const bootstrap = await buildMatchHostBootstrapFromMeta(meta);
    const host = ServerMatchHost.create(MATCH_ID, store, {
      ...bootstrap,
      journalAuthority,
    });
    hosts.push(host);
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

  /** The next action: a declared attack and its resolution, with dice. */
  async function nextAction(host: ServerMatchHost): Promise<IOutcome> {
    const drawsBefore = dice.draws;
    const head = host.getSessionForTests().events.length;
    const headSequence = host.getSessionForTests().events.at(-1)!.sequence;
    // Two energy weapons: dice-bearing, but no ammo and no kill, so the
    // match stays live for the recovery checks that follow it.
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
    // The bound choices still drive the rules, not just the config record.
    expect(session.currentState.rangedRules).toEqual(RECORDED.values);
    return {
      config: session.config,
      currentState: scrub(session.currentState),
      nextEvents: unstamped(session.events.slice(head)),
      allEvents: unstamped(session.events),
      stored: comparable(await store.getEvents(MATCH_ID, 0)),
      nextStored: comparable(await store.getEvents(MATCH_ID, headSequence + 1)),
      drawsBefore,
      drawsAfter: dice.draws,
    };
  }

  /** What a recovery must reproduce at the weapon-attack crash point. */
  async function crashPoint(host: ServerMatchHost) {
    const session = host.getSessionForTests();
    return {
      config: session.config,
      currentState: scrub(session.currentState),
      events: unstamped(session.events),
      stored: comparable(await store.getEvents(MATCH_ID, 0)),
    };
  }

  async function uninterrupted(
    journalAuthority: boolean,
  ): Promise<
    IOutcome & { readonly atCrash: Awaited<ReturnType<typeof crashPoint>> }
  > {
    const host = await openHostedMatch(journalAuthority);
    await playToWeaponAttack(host, 'p');
    const atCrash = await crashPoint(host);
    return { ...(await nextAction(host)), atCrash };
  }

  /**
   * The action after the next one: advance phases until turn 2 opens its
   * movement phase. Crossing the turn boundary rolls initiative again, so
   * the follow-up draws server dice too.
   */
  async function followUpAction(host: ServerMatchHost): Promise<IOutcome> {
    const drawsBefore = dice.draws;
    const head = host.getSessionForTests().events.length;
    const headSequence = host.getSessionForTests().events.at(-1)!.sequence;
    await turns.driveTo(host, 'follow', GamePhase.Movement, 2);
    const session = host.getSessionForTests();
    expect(session.currentState.turn).toBe(2);
    expect(session.currentState.phase).toBe(GamePhase.Movement);
    expect(session.currentState.rangedRules).toEqual(RECORDED.values);
    return {
      config: session.config,
      currentState: scrub(session.currentState),
      nextEvents: unstamped(session.events.slice(head)),
      allEvents: unstamped(session.events),
      stored: comparable(await store.getEvents(MATCH_ID, 0)),
      nextStored: comparable(await store.getEvents(MATCH_ID, headSequence + 1)),
      drawsBefore,
      drawsAfter: dice.draws,
    };
  }

  async function uninterruptedThroughFollowUp(
    journalAuthority: boolean,
  ): Promise<{ readonly next: IOutcome; readonly followUp: IOutcome }> {
    const host = await openHostedMatch(journalAuthority);
    await playToWeaponAttack(host, 'p');
    const next = await nextAction(host);
    return { next, followUp: await followUpAction(host) };
  }

  /**
   * Boot after process death, recording where each read of the log began
   * and the revision of every checkpoint the cache offered (null: none).
   */
  async function coldRestartReading(): Promise<{
    readonly host: ServerMatchHost;
    readonly readFrom: readonly number[];
    readonly offered: readonly (number | null)[];
  }> {
    let reads: jest.SpyInstance | undefined;
    const offers = jest.spyOn(BranchCheckpointCache.prototype, 'offer');
    const host = await coldRestart((fresh) => {
      reads = jest.spyOn(fresh, 'getEvents');
    });
    const readFrom = reads!.mock.calls.map(
      ([, fromSeq]) => (fromSeq as number | undefined) ?? 0,
    );
    const offered = await Promise.all(
      offers.mock.results.map(async (result) => {
        const offer = (await result.value) as Awaited<
          ReturnType<BranchCheckpointCache['offer']>
        >;
        return offer === null ? null : offer.metadata.revision;
      }),
    );
    reads!.mockRestore();
    offers.mockRestore();
    return { host, readFrom, offered };
  }

  /** Fresh process state for a second run with the same match id. */
  async function resetWorld(): Promise<void> {
    hosts.length = 0;
    store.close();
    resetCanonicalUnitService();
    resetNodeCanonicalUnitService();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    dir = await mkdtemp(path.join(tmpdir(), 'p5-host-recover-'));
    openJournal();
    store = openStore();
    dice = new ScriptedServerDice();
  }

  function expectHostedSettings(config: IGameSession['config']): void {
    expect(config.houseRules).toEqual(RECORDED);
    expect(config.optionalRules).toEqual(FLAGS);
    expect(config.contractId).toBe('contract-p5');
    expect(config.scenarioId).toBe('scenario-p5');
    expect(config.encounterId).toBe('encounter-p5');
    expect(typeof config.seed).toBe('number');
  }

  /** The rolls of the next action are the script's, not the public seed stream. */
  function expectServerRolls(outcome: IOutcome): void {
    const consumed = outcome.drawsAfter - outcome.drawsBefore;
    expect(consumed).toBeGreaterThan(0);
    const scripted = dice.valuesFrom(outcome.drawsBefore, consumed);
    const publicStream = new SeededD6Roller(outcome.config.seed!);
    const fromSeed = Array.from({ length: consumed }, () =>
      publicStream.rollD6(),
    );
    expect(scripted).not.toEqual(fromSeed);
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

  describe.each([
    ['legacy authority', false],
    ['journal authority', true],
  ])('%s', (_label, journalAuthority) => {
    beforeEach(() => {
      // 'legacy authority' is a battle begun before the journal.
      _setCombatJournalAuthorityModeForTests(
        journalAuthority ? 'enabled' : 'off',
      );
    });

    it('cold restart over an earlier checkpoint reproduces the crash point without a roll', async () => {
      const baseline = await uninterrupted(journalAuthority);
      await resetWorld();

      const live = await openHostedMatch(journalAuthority);
      await turns.driveTo(live, 'p', GamePhase.Movement);
      // An earlier recovery pass records the checkpoint the next boot offers.
      const pass = await recoverActiveMatches(store, undefined, MATCH_ID);
      expect(pass.failed).toEqual([]);
      await playToWeaponAttack(live, 'p');

      const drawsAtCrash = dice.draws;
      let reads: jest.SpyInstance | undefined;
      const recovered = await coldRestart((fresh) => {
        reads = jest.spyOn(fresh, 'getEvents');
      });
      expect(reads!.mock.calls.some(([, fromSeq]) => (fromSeq ?? 0) > 0)).toBe(
        true,
      );
      expect(dice.draws).toBe(drawsAtCrash);
      expectHostedSettings(recovered.getSessionForTests().config);
      expect(await crashPoint(recovered)).toEqual(
        afterMovementReload(baseline.atCrash, journalAuthority),
      );
      const roller = runtimeContextOf(recovered).d6Roller!;
      expect([roller(), roller()]).toEqual(dice.valuesFrom(drawsAtCrash, 2));
    });

    it('reconnect keeps the hosted settings, next events, state and dice', async () => {
      const baseline = await uninterrupted(journalAuthority);
      await resetWorld();

      const host = await openHostedMatch(journalAuthority);
      // The guest is at the table too; a missing seat would pause the battle.
      expect(await host.admitSocket(makeSocket(), 'guest')).not.toBeNull();
      const socket = makeSocket();
      expect(await host.admitSocket(socket, 'host')).not.toBeNull();
      await host.handleSessionJoin(
        socket,
        'host',
        undefined,
        MATCH_ID,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      await playToWeaponAttack(host, 'p');
      host.detachSocket(socket);
      await waitFor(() => host.isPausedForReconnect());
      const drawsAtDrop = dice.draws;
      const lastSeq = host.getSessionForTests().events.at(-1)!.sequence;
      const again = makeSocket();
      expect(await host.admitSocket(again, 'host')).not.toBeNull();
      await host.handleSessionJoin(
        again,
        'host',
        lastSeq,
        MATCH_ID,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      await waitFor(() => !host.isPausedForReconnect());
      expect(dice.draws).toBe(drawsAtDrop);

      const { atCrash: _atCrash, ...expected } = baseline;
      const resumed = await nextAction(host);
      expectHostedSettings(resumed.config);
      expect(resumed).toEqual(expected);
      expectServerRolls(resumed);
      await host.closeMatch();
    });

    /**
     * Every boot hands the host a session the event-log owner produced, so
     * the first append after a restart folds only the new event: under legacy
     * authority (battles begun before the journal) that append goes through appendEvent,
     * whose unowned-append guard fails this file (it is not allow-listed).
     * Covers a full-replay boot, a checkpoint-and-tail boot, and a third boot
     * over the checkpoint the second one wrote. The legacy match's journal
     * head never started, so its boots take the `legacy` consult arm; the
     * journal match's take the `journal` arm.
     */
    it('cold restarts by full replay, then checkpoint and tail, play the next actions as uninterrupted play', async () => {
      const baseline = await uninterruptedThroughFollowUp(journalAuthority);
      await resetWorld();

      const first = await openHostedMatch(journalAuthority);
      await turns.driveTo(first, 'p', GamePhase.Movement);
      const drawsAtFirstCrash = dice.draws;
      const replayed = await coldRestartReading();
      // No checkpoint existed yet: the first boot replayed the whole log.
      expect(replayed.offered.length).toBeGreaterThan(0);
      expect(replayed.offered.every((revision) => revision === null)).toBe(
        true,
      );
      expect(dice.draws).toBe(drawsAtFirstCrash);
      expect(isOwnedGameSession(replayed.host.getSessionForTests())).toBe(true);
      expect(
        (await consultMatchRecoveryJournalHead(store, MATCH_ID)).kind,
      ).toBe(journalAuthority ? 'journal' : 'legacy');
      expectHostedSettings(replayed.host.getSessionForTests().config);
      await playToWeaponAttack(replayed.host, 'p');
      expect(isOwnedGameSession(replayed.host.getSessionForTests())).toBe(true);

      const drawsAtSecondCrash = dice.draws;
      const tailed = await coldRestartReading();
      // The second boot adopted the first boot's checkpoint and read only the tail.
      expect(tailed.offered.some((revision) => revision !== null)).toBe(true);
      expect(tailed.readFrom.some((fromSeq) => fromSeq > 0)).toBe(true);
      expect(dice.draws).toBe(drawsAtSecondCrash);
      expect(runtimeContextOf(tailed.host).d6Roller).toBeDefined();
      expect(isOwnedGameSession(tailed.host.getSessionForTests())).toBe(true);

      const resumed = await nextAction(tailed.host);
      expectHostedSettings(resumed.config);
      expect(resumed).toEqual(
        afterMovementReload(baseline.next, journalAuthority),
      );
      expectServerRolls(resumed);

      // Recurrence: the third boot reads the second boot's checkpoint plus
      // the events the recovered host appended, and plays on as before.
      const drawsAtThirdCrash = dice.draws;
      const again = await coldRestartReading();
      // A newer checkpoint than the one the second boot adopted.
      expect(Math.max(...again.offered.map((r) => r ?? -1))).toBeGreaterThan(
        Math.max(...tailed.offered.map((r) => r ?? -1)),
      );
      expect(again.readFrom.some((fromSeq) => fromSeq > 0)).toBe(true);
      expect(dice.draws).toBe(drawsAtThirdCrash);
      expect(isOwnedGameSession(again.host.getSessionForTests())).toBe(true);
      const followed = await followUpAction(again.host);
      expectHostedSettings(followed.config);
      expect(followed).toEqual(baseline.followUp);
      expectServerRolls(followed);
    });
  });

  it('replays a pre-device-note checkpoint once and continues with the same seed and private dice', async () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    const baseline = await uninterrupted(true);
    await resetWorld();
    const live = await openHostedMatch(true);
    await playToWeaponAttack(live, 'p');
    const stored = await store.getEvents(MATCH_ID);
    const previous = foldMatchSession(MATCH_ID, stored);
    // MatchSessionProjector at 765d37d138, before PlayerDeviceChanged.
    const oldFingerprint =
      '533adb99f748d3118523b5d560e327b357dcbd57f2c6be9dede8823e2fc7156d';
    const pipeline = matchAuthoritativePipeline(
      MATCH_ID,
      createMatchSessionProjector(MATCH_ID),
    );
    expect(pipeline.schemaPipelineFingerprint).not.toBe(oldFingerprint);
    const oldPipeline = {
      ...pipeline,
      schemaPipelineFingerprint: oldFingerprint,
    };
    const cache = new BranchCheckpointCache(getSQLiteService().getDatabase());
    const history = matchStoreHistoryReader(store, MATCH_ID);
    const digest = await history.chainDigestAt(stored.length);
    expect(
      cache.record(oldPipeline, stored.length, digest!, previous, AT).kind,
    ).toBe('recorded');
    expect(
      await cache.offer(oldPipeline, stored.length, history),
    ).not.toBeNull();
    const bytes = () => ({
      events: store
        .getDatabase()
        .prepare(
          'SELECT event_json, digest, state_digest, signature FROM mp_match_events ORDER BY sequence',
        )
        .all(),
      receipts: store
        .getDatabase()
        .prepare(
          'SELECT fingerprint, post_digest FROM mp_command_receipts ORDER BY first_revision',
        )
        .all(),
      journal: getSQLiteService()
        .getDatabase()
        .prepare(
          'SELECT payload_json, event_digest FROM event_journal_events ORDER BY commit_position',
        )
        .all(),
    });
    const original = bytes();
    expect(original.events[0]).toMatchObject({
      digest: expect.any(String),
      state_digest: expect.any(String),
      signature: expect.any(String),
    });
    expect(original.receipts.length).toBeGreaterThan(0);
    expect(original.journal.length).toBeGreaterThan(0);
    const draws = dice.draws;
    jest.mocked(foldMatchSession).mockClear();
    const restarted = await coldRestartReading();
    expect(restarted.offered).toEqual([null]);
    expect(foldMatchSession).toHaveBeenCalledTimes(1);
    expect(foldMatchSession).toHaveBeenCalledWith(MATCH_ID, stored);
    expect(restarted.host.getSessionForTests()).toEqual(previous);
    expect(bytes()).toStrictEqual(original);
    expect(dice.draws).toBe(draws);
    const { atCrash: _atCrash, ...expected } = baseline;
    const resumed = await nextAction(restarted.host);
    expect(resumed).toEqual(expected);
    expectServerRolls(resumed);
    const next = await coldRestartReading();
    expect(next.offered).toContain(stored.length);
  });

  it('rewind keeps the hosted settings and replays the next action as uninterrupted play', async () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    const baseline = await uninterrupted(true);
    await resetWorld();

    const meta = hostedMeta();
    const host = await openHostedMatch(true);
    await playToWeaponAttack(host, 'p');
    const drawsAtTarget = dice.draws;
    const targetRevision = revisionForMatchSequence(
      host.getSessionForTests().events.at(-1)!.sequence,
    );
    // A different first attempt: the rewind must discard it entirely.
    await turns.step(host, 'abandoned');
    await turns.step(host, 'abandoned');

    const db = getSQLiteService().getDatabase();
    const branches = new SQLiteEventHistoryBranchStore(db);
    const stream = matchStreamRef(MATCH_ID);
    const head = readEffectiveStreamHead(db, branches, stream);
    const effective = branches.readEffectiveHead(stream)!;
    const committed = await commitGmCombatRewind(
      buildGmCombatRewindCommitDeps({
        store,
        meta,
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
        reason: 'phase 5 hosted rewind parity',
      },
    );
    if (committed.kind !== 'committed') {
      throw new Error(`rewind refused: ${JSON.stringify(committed)}`);
    }
    const drawsBeforeRebuild = dice.draws;
    await host.rebuildFromActivatedBranch({
      branchId: committed.activatedBranchId,
      effectiveRevision: targetRevision,
      effectiveGeneration: committed.effectiveGeneration,
    });
    expect(dice.draws).toBe(drawsBeforeRebuild);
    expectHostedSettings(host.getSessionForTests().config);
    expect(host.getSessionForTests().currentState.phase).toBe(
      GamePhase.WeaponAttack,
    );

    // Same server callback values from the same point as uninterrupted play.
    dice.draws = drawsAtTarget;
    const rewound = await nextAction(host);
    expectHostedSettings(rewound.config);
    expect(rewound.config).toEqual(baseline.config);
    expect(rewound.currentState).toEqual(baseline.currentState);
    expect(rewound.nextEvents).toEqual(baseline.nextEvents);
    expect(rewound.allEvents).toEqual(baseline.allEvents);
    expect(rewound.nextStored).toEqual(baseline.nextStored);
    expectServerRolls(rewound);

    // A restart after the rewind serves the same path and settings.
    const restarted = await coldRestart();
    expect(unstamped(restarted.getSessionForTests().events)).toEqual(
      rewound.allEvents,
    );
    expect(restarted.getSessionForTests().config).toEqual(baseline.config);
  });

  it('hosted recovery never derives private rolls from the public seed', async () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    const replayedFromSeed = jest.mocked(recoverBattleDice);
    replayedFromSeed.mockClear();
    const host = await openHostedMatch(true);
    await playToWeaponAttack(host, 'p');
    const opening = host
      .getSessionForTests()
      .events.find((event) => event.type === GameEventType.GameCreated)!;
    const publicSeed = (opening.payload as { config: { seed?: number } }).config
      .seed;
    expect(typeof publicSeed).toBe('number');

    const recovered = await coldRestart();
    const roller = runtimeContextOf(recovered).d6Roller!;
    const before = dice.draws;
    const rolled = [roller(), roller(), roller(), roller()];
    expect(dice.draws - before).toBe(4);
    expect(rolled).toEqual(dice.valuesFrom(before, 4));
    expect(replayedFromSeed).not.toHaveBeenCalled();
  });
});

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('condition not reached');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function makeSocket(): IMatchSocket {
  return {
    send() {},
    close() {},
    readyState: 1,
  } as unknown as IMatchSocket;
}
