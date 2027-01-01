/**
 * A friend's device that begins to keep the record of a match another device
 * leads, page by page, and what handing out a record costs.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { DoorRecordAnswer } from '@/lib/multiplayer/homeDoorGame';
import type {
  IMatchRecordEntry,
  IMatchRecordHeader,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type { IGameCreatedPayload } from '@/types/gameplay/GameSessionInterfaces';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { createGameEndedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents/movementDeclared';
import { createMinefieldChangedEvent } from '@/utils/gameplay/gameEvents/status';
import { createPhaseChangedEvent } from '@/utils/gameplay/gameEvents/turnPhase';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';
import { logger } from '@/utils/logger';

import { DurableMatchStore } from '../DurableMatchStore';
import { cutMatchRecord } from '../DurableMatchStore.record';
import { matchRecordHeaderDigest } from '../matchRecord';
import { recoverActiveMatches } from '../MatchRecovery';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';
import { signedChain, storedRecord } from './storedMatchRecord.test-helpers';
import {
  startRewindableDuel,
  warmReconnectMeta,
  WARM_RECONNECT_MATCH_ID as MATCH,
} from './warmReconnectMatch.test-helpers';

const KEPT_FROM = '192.168.1.20:3601';
const ATLAS = 'player-1-atlas-as7-d';

function pageOf(store: DurableMatchStore, from = 0) {
  const page = store.matchRecordPage(MATCH, from);
  if (page.kind !== 'copy') throw new Error(page.message);
  return page;
}

/** What a device says of a battle that runs, whatever happened in it. */
const NOT_OVER_YET =
  '{"kind":"refused","reason":"hidden-information","sequence":null,' +
  '"message":"The record of a battle is passed on once the battle is over."}';

const rowsOf = (store: DurableMatchStore): unknown[] =>
  store
    .getDatabase()
    .prepare(
      'SELECT * FROM mp_match_events WHERE match_id = ? ORDER BY sequence',
    )
    .all(MATCH);

const everythingIn = (store: DurableMatchStore) =>
  ['mp_matches', 'mp_match_records', 'mp_match_events'].map((table) =>
    store.getDatabase().prepare(`SELECT * FROM ${table}`).all(),
  );

/** `entries` signed again from the first one, by a key of its own. */
function resigned(
  header: IMatchRecordHeader,
  entries: readonly IMatchRecordEntry[],
): { signer: string; entries: IMatchRecordEntry[] } {
  const pair = crypto.generateKeyPairSync('ed25519');
  return {
    signer: pair.publicKey
      .export({ format: 'der', type: 'spki' })
      .toString('base64'),
    entries: signedChain(
      matchRecordHeaderDigest(header),
      null,
      entries,
      pair.privateKey,
    ),
  };
}

describe('keeping the record of a match another device leads', () => {
  let root: string;
  let playedFile: string;
  let leader: DurableMatchStore;
  let friend: DurableMatchStore;

  const freshFile = (): string =>
    path.join(fs.mkdtempSync(path.join(root, 'case-')), 'm.db');

  beforeAll(async () => {
    jest.spyOn(logger, 'warn').mockImplementation(() => {});
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'match-adoption-'));
    playedFile = path.join(root, 'played.db');
    const store = new DurableMatchStore({ path: playedFile });
    // The record is the match log alone; the leader's journal is not in it.
    _setCombatJournalAuthorityModeForTests('off');
    await startRewindableDuel(store, false);
    const turns = createHostedTurnDriver(MATCH);
    const host = (await recoverActiveMatches(store)).hosts.get(MATCH)!;
    await turns.step(host, 'play');
    await turns.driveTo(host, 'play', GamePhase.Movement, 2);
    _setCombatJournalAuthorityModeForTests(null);
    store.close();
  });

  beforeEach(() => {
    jest.spyOn(logger, 'warn').mockImplementation(() => {});
    jest.spyOn(logger, 'error').mockImplementation(() => {});
    const own = freshFile();
    fs.copyFileSync(playedFile, own);
    leader = new DurableMatchStore({ path: own });
    friend = new DurableMatchStore({ path: freshFile() });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    leader.close();
    friend.close();
  });

  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  /** The leader's record as a friend would hand it to its store. */
  const offer = (entries?: readonly IMatchRecordEntry[]) => {
    const record = storedRecord(leader, MATCH);
    return {
      header: record.header,
      entries: entries ?? record.entries,
      expectedSigner: record.entries[0]!.signer!,
      keptFrom: KEPT_FROM,
      finished: true,
    };
  };

  const next = () => rowsOf(leader).length;
  const end = () =>
    leader.appendEvent(
      MATCH,
      createGameEndedEvent(
        MATCH,
        next(),
        2,
        GamePhase.Movement,
        GameSide.Player,
        'concede',
      ),
    );
  const movement = () =>
    createMovementDeclaredEvent({
      gameId: MATCH,
      sequence: next(),
      turn: 2,
      unitId: ATLAS,
      from: { q: 0, r: 0 },
      to: { q: 0, r: 0 },
      facing: Facing.North,
      movementType: MovementType.Stationary,
      mpUsed: 0,
      heatGenerated: 0,
    });
  const closePhase = () =>
    leader.appendEvent(
      MATCH,
      createPhaseChangedEvent(
        MATCH,
        next(),
        2,
        GamePhase.Movement,
        GamePhase.WeaponAttack,
      ),
    );

  it('starts from a first part and catches up to the same record', async () => {
    const all = offer().entries;
    expect(friend.adoptMatchRecord(offer(all.slice(0, 5)))).toEqual({
      kind: 'accepted',
      added: 5,
      stateDiffersAt: null,
    });
    expect(friend.keptFrom(MATCH)).toBe(KEPT_FROM);
    expect(leader.keptFrom(MATCH)).toBeNull();

    expect(friend.adoptMatchRecord(offer())).toEqual({
      kind: 'accepted',
      added: all.length - 5,
      stateDiffersAt: null,
    });
    expect(rowsOf(friend)).toEqual(rowsOf(leader));
    expect(friend.checkMatchRecord(MATCH)).toMatchObject({
      kind: 'intact',
      header: offer().header,
      stateDiffersAt: null,
    });

    const opening = all[0]!.event.payload as IGameCreatedPayload;
    const meta = await friend.getMatchMeta(MATCH);
    expect(meta).toMatchObject({
      matchId: MATCH,
      status: 'completed',
      hostPlayerId: warmReconnectMeta.hostPlayerId,
      sideAssignments: warmReconnectMeta.sideAssignments,
      config: {
        mapRadius: opening.config.mapRadius,
        turnLimit: opening.config.turnLimit,
      },
    });
    expect(meta.roomCode).toBeUndefined();
    expect(await friend.listActiveMatches()).toEqual([]);
    expect((await recoverActiveMatches(friend)).hosts.get(MATCH)).toBeFalsy();
    // A server start would save its replay again, without the names.
    expect(friend.replayMarks.listUnchecked()).toEqual([]);
  });

  it('keeps a battle of more than two sides', () => {
    const { header, entries, keptFrom } = offer();
    const third = {
      playerId: 'pid_third',
      displayName: 'Sam',
      side: GameSide.Third,
    };
    const threeSides = { ...header, players: [...header.players, third] };
    const { signer, entries: signed } = resigned(threeSides, entries);
    expect(
      friend.adoptMatchRecord({
        header: threeSides,
        entries: signed,
        expectedSigner: signer,
        keptFrom,
        finished: true,
      }),
    ).toMatchObject({ kind: 'accepted' });
  });

  it('refuses what it cannot prove and writes nothing', () => {
    const good = offer();
    const { header, entries } = good;
    const before = everythingIn(friend);
    const refuses = (
      input: Partial<typeof good>,
      expected: Record<string, unknown>,
    ) => {
      expect(friend.adoptMatchRecord({ ...good, ...input })).toMatchObject({
        kind: 'refused',
        ...expected,
      });
      expect(everythingIn(friend)).toEqual(before);
    };

    refuses(
      { expectedSigner: resigned(header, entries).signer },
      { reason: 'foreign-key', sequence: 0 },
    );
    refuses(
      {
        entries: entries.map((entry, at) =>
          at === 3 ? { ...entry, stateDigest: 'another state' } : entry,
        ),
      },
      { reason: 'signature', sequence: 3 },
    );
    refuses(
      { header: { ...header, gmPlayerId: 'somebody else' } },
      { reason: 'signature' },
    );
    refuses(
      { header: { ...header, extra: true } as IMatchRecordHeader },
      { reason: 'changed', sequence: null },
    );
    refuses(
      { header: { ...header, matchId: 'x'.repeat(10_000) } },
      { reason: 'changed', sequence: null },
    );
    refuses({ header: { ...header, matchId: 'another-match' } }, {});
    refuses({ entries: entries.slice(1) }, { reason: 'missing', sequence: 0 });
    refuses({ entries: [] }, { reason: 'missing', sequence: 0 });

    const headless = resigned(header, [
      {
        ...entries[1]!,
        sequence: 0,
        event: { ...entries[1]!.event, sequence: 0 },
      },
    ]);
    refuses(
      { entries: headless.entries, expectedSigner: headless.signer },
      { reason: 'changed', sequence: 0 },
    );

    refuses({ finished: false }, JSON.parse(NOT_OVER_YET));
  });

  it.each([
    ['long', { mapRadius: 19, mapHalfWidth: 11 }],
    ['wide', { mapRadius: 10, mapHalfWidth: 20 }],
    ['great long', { mapRadius: 23, mapHalfWidth: 16 }],
    ['great wide', { mapRadius: 12, mapHalfWidth: 30 }],
  ])('refuses the record of a battle on a %s map', (_shape, size) => {
    const { header, entries, keptFrom } = offer();
    const [first, ...rest] = entries;
    const payload = first!.event.payload as IGameCreatedPayload;
    const rectangle = {
      ...first!,
      event: {
        ...first!.event,
        payload: {
          ...payload,
          config: { ...payload.config, ...size },
        },
      } as IGameEvent,
    };
    const { signer, entries: signed } = resigned(header, [rectangle, ...rest]);
    const before = everythingIn(friend);
    expect(
      friend.adoptMatchRecord({
        header,
        entries: signed,
        expectedSigner: signer,
        keptFrom,
        finished: true,
      }),
    ).toEqual({
      kind: 'refused',
      reason: 'changed',
      sequence: 0,
      message: SANDBOX_ONLY,
    });
    expect(everythingIn(friend)).toEqual(before);
  });

  it.each([
    ['a null payload', { payload: null }],
    ['no payload', { payload: undefined }],
    ['no event', null],
  ])('refuses a record whose opening has %s', (_, broken) => {
    const { entries, ...rest } = offer();
    const [first, ...others] = entries;
    const event = broken && { ...first!.event, ...broken };
    const before = everythingIn(friend);
    expect(
      friend.adoptMatchRecord({
        ...rest,
        entries: [
          { ...first!, event: event as unknown as IGameEvent },
          ...others,
        ],
      }),
    ).toEqual({
      kind: 'refused',
      reason: 'changed',
      sequence: 0,
      message: 'Entry 0 holds an event this build cannot read.',
    });
    expect(everythingIn(friend)).toEqual(before);
  });

  it('puts a whole record in place of its copy, or leaves the copy as it was', async () => {
    friend.adoptMatchRecord(offer());
    const kept = everythingIn(friend);
    const good = offer();
    for (const entries of [
      [],
      good.entries.slice(1),
      good.entries.map((entry, at) =>
        at === 3 ? { ...entry, stateDigest: 'another state' } : entry,
      ),
    ]) {
      expect(friend.replaceKeptRecord({ ...good, entries })).toMatchObject({
        kind: 'refused',
      });
      expect(everythingIn(friend)).toEqual(kept);
    }

    const cut = next() - 2;
    expect(
      friend.replaceKeptRecord({
        ...good,
        entries: good.entries.slice(0, cut),
      }),
    ).toMatchObject({ kind: 'accepted', added: cut });
    expect(rowsOf(friend)).toEqual(rowsOf(leader).slice(0, cut));
    expect(friend.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });

    const own = everythingIn(leader);
    expect(leader.replaceKeptRecord(good)).toMatchObject({ kind: 'refused' });
    expect(everythingIn(leader)).toEqual(own);
  });

  it('leaves a match of its own with that id alone', async () => {
    await friend.createMatch(warmReconnectMeta);
    const before = everythingIn(friend);
    expect(friend.adoptMatchRecord(offer())).toMatchObject({
      kind: 'refused',
      reason: 'not-held',
    });
    expect(everythingIn(friend)).toEqual(before);

    const own = everythingIn(leader);
    expect(
      leader.adoptMatchRecord({
        ...offer(),
        expectedSigner: resigned(offer().header, offer().entries).signer,
      }),
    ).toMatchObject({ kind: 'refused', reason: 'foreign-key' });
    expect(leader.adoptMatchRecord(offer())).toMatchObject({
      kind: 'refused',
    });
    expect(everythingIn(leader)).toEqual(own);
  });

  it('is still intact after a restart and is never signed here', async () => {
    friend.adoptMatchRecord(offer());
    const file = friend.getDatabase().name;
    friend.close();
    friend = new DurableMatchStore({ path: file });
    expect(friend.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });
    expect(friend.keptFrom(MATCH)).toBe(KEPT_FROM);

    const kept = rowsOf(friend).length;
    await friend.appendEvent(
      MATCH,
      createPhaseChangedEvent(
        MATCH,
        kept,
        2,
        GamePhase.Movement,
        GamePhase.WeaponAttack,
      ),
    );
    await friend.updateMatchMeta(MATCH, {});
    expect(rowsOf(friend)[kept]).toMatchObject({
      digest: null,
      signer: null,
      signature: null,
    });
    expect(
      friend.getDatabase().prepare('SELECT * FROM mp_device_signing_key').all(),
    ).toEqual([]);
  });

  const fogTheMatch = () =>
    leader
      .getDatabase()
      .prepare(
        `UPDATE mp_matches
            SET meta_json = json_set(meta_json, '$.config.fogOfWar', json('true'))`,
      )
      .run();
  const layHiddenMines = () =>
    leader.appendEvent(
      MATCH,
      createMinefieldChangedEvent(MATCH, next(), 2, GamePhase.Movement, {
        operation: 'set',
        hex: { q: 0, r: 0 },
        reason: 'scenario_setup',
        minefield: { damagePerLeg: 6, hidden: true },
      }),
    );
  const giveSecretOrder = () =>
    leader.appendEvent(MATCH, {
      ...createEventBase(
        MATCH,
        next(),
        GameEventType.UnitOrderGiven,
        2,
        GamePhase.Movement,
        ATLAS,
      ),
      payload: { unitId: ATLAS, order: 'lay-charges' },
    } as IGameEvent);
  const tellsNothing = () => {
    for (const from of [0, 3, next() - 1, next(), next() + 40])
      expect(JSON.stringify(leader.matchRecordPage(MATCH, from))).toBe(
        NOT_OVER_YET,
      );
  };

  it.each<[string, () => unknown]>([
    ['nothing hidden', () => undefined],
    ['fog of war', fogTheMatch],
    ['hidden mines', layHiddenMines],
    ['a sealed move', () => leader.appendEvent(MATCH, movement())],
    ['a secret order', giveSecretOrder],
  ])('gives one answer for a running battle, here with %s', async (_, hide) => {
    tellsNothing();
    await hide();
    tellsNothing();
    await closePhase();
    tellsNothing();
  });

  it.each<[string, () => unknown]>([
    ['is played with hidden information', fogTheMatch],
    ['has hidden mines that never went off', layHiddenMines],
  ])(
    'hands out nothing of a battle that %s before its end, and all of it after',
    async (_, hide) => {
      await hide();
      tellsNothing();
      await end();
      // The last entry is written, but the match is not closed yet.
      tellsNothing();

      await leader.closeMatch(MATCH);
      const page = pageOf(leader);
      expect(page).toMatchObject({ more: false, finished: true });
      expect(
        friend.adoptMatchRecord({ ...offer(), finished: page.finished }),
      ).toMatchObject({ kind: 'accepted', added: next() });
      expect(rowsOf(friend)).toEqual(rowsOf(leader));
      expect(friend.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });
    },
  );

  it.each<[string, () => unknown]>([
    ['hides nothing', () => undefined],
    ['is played with hidden information', fogTheMatch],
    ['has hidden mines', layHiddenMines],
  ])(
    'keeps a battle that %s to itself when it was closed without an end',
    async (_, hide) => {
      await hide();
      await leader.closeMatch(MATCH);
      tellsNothing();
    },
  );

  it('names its last digest, also without new entries', async () => {
    await end();
    await leader.closeMatch(MATCH);
    const { digest } = offer().entries.at(-1)!;
    expect(pageOf(leader)).toMatchObject({ lastDigest: digest });
    expect(pageOf(leader, next())).toMatchObject({
      entries: [],
      more: false,
      lastSequence: next() - 1,
      lastDigest: digest,
    });
  });

  it('passes a copy without its end on to nobody', () => {
    friend.adoptMatchRecord(offer(offer().entries.slice(0, 5)));
    expect(JSON.stringify(friend.matchRecordPage(MATCH, 0))).toBe(NOT_OVER_YET);
  });

  it('hands a long finished record out whole, a secret order in its first page', async () => {
    const PAGE = 500;
    await giveSecretOrder();
    while (next() < PAGE + 20)
      await leader.appendEvent(
        MATCH,
        createMinefieldChangedEvent(MATCH, next(), 2, GamePhase.Movement, {
          operation: 'set',
          hex: { q: 0, r: 0 },
          reason: 'scenario_setup',
          minefield: { damagePerLeg: 6 },
        }),
      );
    await end();
    await leader.closeMatch(MATCH);
    const first = pageOf(leader);
    expect(first.entries).toHaveLength(PAGE);
    expect(first).toMatchObject({ more: true, finished: true });
    expect(friend.adoptMatchRecord(offer(first.entries))).toMatchObject({
      kind: 'accepted',
      added: PAGE,
    });

    const rest = pageOf(leader, PAGE);
    expect(rest).toMatchObject({ more: false, finished: true });
    expect(friend.adoptMatchRecord(offer(rest.entries))).toMatchObject({
      kind: 'accepted',
    });
    expect(rowsOf(friend)).toEqual(rowsOf(leader));
    expect(pageOf(friend, next())).toMatchObject({
      entries: [],
      more: false,
      finished: true,
    });
  });

  describe('what a request costs', () => {
    const setStatus = (status: string) =>
      leader
        .getDatabase()
        .prepare(
          `UPDATE mp_matches SET status = ?,
             meta_json = json_set(meta_json, '$.status', ?)`,
        )
        .run(status, status);
    /** Signatures checked while `ask` ran. */
    const verified = (ask: () => DoorRecordAnswer): number => {
      const spy = jest.spyOn(crypto, 'verify');
      spy.mockClear();
      expect(ask()).toMatchObject({ kind: 'copy' });
      return spy.mock.calls.length;
    };

    beforeEach(async () => {
      await end();
      await leader.closeMatch(MATCH);
    });

    it('checks each signature once', () => {
      expect(verified(() => leader.matchRecordPage(MATCH, 0))).toBe(next());
      expect(verified(() => leader.matchRecordPage(MATCH, next()))).toBe(0);
      expect(verified(() => leader.matchRecordPage(MATCH, 0))).toBe(0);
    });

    it('checks nothing while the battle runs', () => {
      setStatus('active');
      const spy = jest.spyOn(crypto, 'verify');
      tellsNothing();
      expect(spy).not.toHaveBeenCalled();
    });

    it('notices an earlier entry changed or removed after it was checked', async () => {
      pageOf(leader);
      const db = leader.getDatabase();
      db.prepare(
        `UPDATE mp_match_events
            SET event_json = json_set(event_json, '$.turn', 9)
          WHERE sequence = 3`,
      ).run();
      const damaged = { kind: 'refused', reason: 'own-copy', sequence: 3 };
      expect(leader.matchRecordPage(MATCH, 0)).toMatchObject(damaged);
      db.prepare('DELETE FROM mp_match_events WHERE sequence = 3').run();
      expect(leader.matchRecordPage(MATCH, 0)).toMatchObject(damaged);
    });

    it('checks again after the record was cut', async () => {
      const held = next();
      pageOf(leader);
      const db = leader.getDatabase();
      db.prepare('DELETE FROM mp_match_events WHERE sequence >= ?').run(
        held - 2,
      );
      cutMatchRecord(db, MATCH, held - 2);
      setStatus('active');
      await end();
      await leader.closeMatch(MATCH);
      expect(verified(() => leader.matchRecordPage(MATCH, 0))).toBe(held - 1);
    });

    it('still checks the whole record at a restart', () => {
      pageOf(leader);
      const spy = jest.spyOn(crypto, 'verify');
      expect(leader.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });
      expect(spy).toHaveBeenCalledTimes(next());
    });
  });
});
