/**
 * An HTTP command on a campaign a live co-op host holds. The host is the
 * single writer: the command commits under its lock, its state follows, and
 * everybody connected hears each verified event once. The command passes the
 * same admission as one sent over the socket. Real SQLite on a temp file, the
 * live command route and a host in the shared registry.
 */

import {
  setImmediate as microtasksDone,
  setTimeout as pause,
} from 'node:timers/promises';

import type { GmArbitrationMode } from '@/types/campaign/CoopCampaign';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { subscribeToCampaignSaves } from '@/lib/campaign/delivery/campaignSaveNotices';
import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { removeCampaignPlayer } from '@/lib/multiplayer/server/removeCampaignPlayer';
import {
  bindCampaignSessionParticipant,
  revokeCampaignSessionParticipant,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';

import {
  createJournalNative,
  eventTypes,
  fixtureOffer,
  intentOf,
  journal,
  ledgerOf,
  openCoopHost,
  postCommand,
  replayed,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import { type IHolder, mintHolder, repairsSpend } from './campaignRouteFixture';

const ID = 'campaign-command-live';
const MATCH = `match-${ID}`;
const OFFER = fixtureOffer('offer-live', 'Live Recruit');
const spend = repairsSpend(ID);
const day = (intentId: string) => intentOf(ID, intentId, 'AdvanceDay', {});
const hire = intentOf(ID, 'hire', 'HireOffer', { offerId: OFFER.id });

let gm: IHolder;
let guest: IHolder;

function seat(
  participantId: string,
  role: 'gm' | 'player',
  sessionId = MATCH,
): void {
  bindCampaignSessionParticipant({
    campaignId: ID,
    sessionId,
    participantId,
    seat: role,
    boundAt: '2026-12-31T00:00:00.000Z',
  });
}

const post = (
  commandId: string,
  intent: ReturnType<typeof spend>,
  caller = gm,
) => postCommand(ID, { intent, commandId }, caller.wire);

/** The stored campaign with both seats bound and nobody hosting it yet. */
async function stored() {
  const { record } = await createJournalNative(ID, {
    personnelMarket: [OFFER],
  });
  seat(gm.playerId, 'gm');
  seat(guest.playerId, 'player');
  const register = (arbitrationMode?: GmArbitrationMode) =>
    getCampaignHostRegistry().register(MATCH, {
      campaignId: ID,
      hostPlayerId: gm.playerId,
      roomCode: 'ABC234',
      state: authoritativeStateFromSerializedCampaign(record),
      arbitrationMode,
    });
  return { record, register };
}

/** A live host and the types of the events it published since. */
async function hosted(arbitrationMode?: GmArbitrationMode) {
  const entry = await (await stored()).register(arbitrationMode);
  const heard: string[] = [];
  entry.host.subscribe((event) => heard.push(event.type));
  return { entry, heard };
}

/** Gives the host's store this answer for recorded digests, or none at all. */
function proveWith(
  { host }: Awaited<ReturnType<typeof hosted>>['entry'],
  getRecordedStateDigest:
    | JournalCampaignEventStore['getRecordedStateDigest']
    | undefined,
): void {
  const { eventStore } = host as unknown as { eventStore: object };
  Object.assign(eventStore, { getRecordedStateDigest });
}

/** Waits until the command has asked for the host's lock. */
async function untilCalled(door: jest.SpyInstance): Promise<void> {
  for (let tries = 0; !door.mock.calls.length; tries += 1) {
    if (tries === 1_000) throw new Error('the command never asked the host');
    await pause(1);
  }
}

describe('an HTTP command on a live campaign', () => {
  useTempCampaignDatabase('commands-live-');

  beforeEach(async () => {
    gm = await mintHolder('live-gm');
    guest = await mintHolder('live-guest');
  });
  afterEach(() => _resetCampaignHostRegistry());

  it('moves the row, the live host and its subscribers together, once', async () => {
    const { entry, heard } = await hosted();
    const before = storedRow(ID);

    const answer = await post('cmd', spend(1_000, 'spend'));

    expect(answer.json.kind).toBe('committed');
    expect(storedRow(ID)).toMatchObject({
      version: (before.version ?? 0) + 1,
      balance: (before.balance ?? 0) - 1_000,
    });
    expect(ledgerOf(entry.host.getState())).toEqual(
      ledgerOf(await replayed(ID)),
    );
    expect(entry.host.getState()).toEqual(answer.json.state);
    expect(heard).toEqual(['FundsChanged']);

    // The answer was lost and the client asks again.
    const retry = await post('cmd', spend(1_000, 'spend'));
    expect(retry).toMatchObject({ status: 200, json: { kind: 'duplicate' } });
    expect(heard).toEqual(['FundsChanged']);

    // The host builds its own next command on the HTTP one.
    const own = await entry.host.applyHostIntent(spend(500, 'own'));
    expect(own.ok).toBe(true);
    expect(entry.host.getState().balance).toBe((before.balance ?? 0) - 1_500);
    expect(await replayed(ID)).toEqual(entry.host.getState());
  });

  it('wakes the open record readers for a commit and for nothing else', async () => {
    await hosted();
    const wake = jest.fn();
    const stop = subscribeToCampaignSaves(ID, wake);
    try {
      await post('refused', spend(900_000_000, 'refused'));
      expect(wake).not.toHaveBeenCalled();
      await post('cmd', spend(1_000, 'spend'));
      expect(wake).toHaveBeenCalledTimes(1);
      await post('cmd', spend(1_000, 'spend'));
      expect(wake).toHaveBeenCalledTimes(1);
    } finally {
      stop();
    }
  });

  it('publishes nothing for a command the campaign refuses', async () => {
    const { entry, heard } = await hosted();
    const state = entry.host.getState();
    const events = eventTypes(ID);
    expect((await post('cmd', spend(900_000_000, 'big'))).status).toBe(422);
    expect(entry.host.getState()).toBe(state);
    expect(eventTypes(ID)).toEqual(events);
    expect(heard).toEqual([]);
  });

  it('takes its turn between the commands of the host', async () => {
    const { entry, heard } = await hosted();
    const { balance } = entry.host.getState();
    const [own, http, later] = await Promise.all([
      entry.host.applyHostIntent(spend(1, 'own-1')),
      post('cmd', spend(10, 'http')),
      entry.host.applyHostIntent(spend(100, 'own-2')),
    ]);
    expect([own.ok, http.json.kind, later.ok]).toEqual([
      true,
      'committed',
      true,
    ]);
    expect(entry.host.getState().balance).toBe(balance - 111);
    expect(await replayed(ID)).toEqual(entry.host.getState());
    expect(heard).toHaveLength(3);
  });

  it('delivers the whole batch past a listener that throws', async () => {
    const { entry } = await hosted();
    entry.host.subscribe(() => {
      throw new Error('listener down');
    });
    const later: string[] = [];
    entry.host.subscribe((event) => later.push(event.type));

    const answer = await post('cmd', hire);

    expect(answer).toMatchObject({ status: 200, json: { kind: 'committed' } });
    expect(entry.host.getState()).toEqual(answer.json.state);
    expect(later).toEqual(['FundsChanged', 'PilotHired']);
    expect(await replayed(ID)).toEqual(entry.host.getState());
  });

  describe('when the commit does not verify', () => {
    /** Changes the first whole read of the log after it has grown. */
    function breakReadback(
      change: (rows: readonly unknown[]) => readonly unknown[],
      times = 1,
      includeHead = false,
    ): void {
      const journal = SQLiteEventJournal.prototype;
      const real = journal.readStream;
      const length = eventTypes(ID).length;
      let broken = 0;
      jest
        .spyOn(journal, 'readStream')
        .mockImplementation(
          async function (this: SQLiteEventJournal<unknown>, query) {
            const rows = await real.call(this, query);
            if (
              broken === times ||
              (!includeHead && query.afterRevision > 0) ||
              (rows.at(-1)?.streamRevision ?? 0) <= length
            )
              return rows;
            broken += 1;
            return change(rows) as typeof rows;
          },
        );
    }

    it('takes no order of the host until the log can be read again', async () => {
      const { entry, heard } = await hosted();
      proveWith(entry, undefined);
      const { balance } = entry.host.getState();
      breakReadback(() => {
        throw new Error('read failed');
      }, Infinity);
      expect((await post('cmd', spend(1_000, 'spend'))).status).toBe(500);
      const events = eventTypes(ID);
      await expect(entry.host.applyHostIntent(spend(1, 'own'))).rejects.toThrow(
        'read failed',
      );
      expect(eventTypes(ID)).toEqual(events);
      expect(heard).toEqual([]);

      jest.restoreAllMocks();
      expect((await entry.host.applyHostIntent(spend(1, 'own'))).ok).toBe(true);
      expect(entry.host.getState().balance).toBe(balance - 1_001);
      expect(await replayed(ID)).toEqual(entry.host.getState());
    });

    it.each([
      [
        'replays to another state',
        (rows: readonly unknown[]) => rows.slice(0, -1),
      ],
      [
        'cannot be read back',
        (): never => {
          throw new Error('read failed');
        },
      ],
    ])(
      'tells nobody without a recorded digest, and the host goes on from the log: it %s',
      async (_, change) => {
        const { entry, heard } = await hosted();
        proveWith(entry, undefined);
        const { balance } = entry.host.getState();
        breakReadback(change);
        const answer = await post('cmd', spend(1_000, 'spend'));
        jest.restoreAllMocks();
        expect(answer.status).toBe(500);
        expect(heard).toEqual([]);
        expect((await entry.host.applyHostIntent(spend(1, 'own'))).ok).toBe(
          true,
        );
        // Both spends count: the host did not build on the old balance.
        expect(entry.host.getState().balance).toBe(balance - 1_001);
        expect(await replayed(ID)).toEqual(entry.host.getState());
      },
    );

    const failRead = (): never => {
      throw new Error('read failed');
    };
    const dropLast = (rows: readonly unknown[]) => rows.slice(0, -1);
    const HIRED = ['FundsChanged', 'PilotHired'];

    /** A live host that can prove its commits, and a player connected to it. */
    async function joined() {
      const live = await hosted('auto-approve');
      jest.useFakeTimers({
        doNotFake: ['Date', 'queueMicrotask', 'nextTick', 'setImmediate'],
      });
      const got: string[] = [];
      const join = await live.entry.syncSession.joinGuest(
        'ABC234',
        (event) => got.push(event.type),
        guest.playerId,
      );
      expect(join.ok).toBe(true);
      got.length = 0;
      return { ...live, got };
    }

    afterEach(() => {
      jest.useRealTimers();
    });

    it.each([
      ['fails', failRead],
      ['is short', dropLast],
    ])(
      'tells everybody once when the log reads well after one read %s',
      async (_, change) => {
        const { entry, heard, got } = await joined();
        breakReadback(change);
        expect((await post('cmd', hire)).status).toBe(500);
        expect(heard).toEqual(HIRED);
        expect(got).toEqual(HIRED);
        expect((await post('cmd', hire)).json.kind).toBe('duplicate');
        expect(got).toEqual(HIRED);
        expect(Object.keys(entry.host.getState().pilots)).toHaveLength(1);
        expect(entry.host.getState()).toEqual(await replayed(ID));
        // The player can confirm the last event, so nothing waits for them.
        const head = (await entry.host.getEventLog().nextSequence()) - 1;
        entry.syncSession.noteParticipantAcknowledged(guest.playerId, head);
        expect((await entry.syncSession.evaluateScenarioLaunch()).ok).toBe(
          true,
        );
      },
    );

    it.each([
      ['fail', failRead],
      ['are short', dropLast],
    ])(
      'catches up without another order when the next reads %s too',
      async (_, change) => {
        const { entry, heard, got } = await joined();
        breakReadback(change, 3);
        expect((await post('cmd', hire)).status).toBe(500);
        expect(got).toEqual([]);
        await jest.advanceTimersByTimeAsync(750);
        expect(got).toEqual(HIRED);
        expect(heard).toEqual(HIRED);
        expect(entry.host.getState()).toEqual(await replayed(ID));
        await jest.advanceTimersByTimeAsync(300);
        expect(got).toEqual(HIRED);
      },
    );

    it('never installs half a hire even when the head and the log both stop early', async () => {
      const { entry, got } = await joined();
      const before = entry.host.getState();
      breakReadback(dropLast, 6, true);
      expect((await post('cmd', hire)).status).toBe(500);
      expect(entry.host.getState()).toEqual(before);
      expect(got).toEqual([]);
      await jest.advanceTimersByTimeAsync(4_000);
      expect(got).toEqual(HIRED);
      expect(entry.host.getState()).toEqual(await replayed(ID));
      expect((await post('cmd', hire)).json.kind).toBe('duplicate');
      expect(got).toEqual(HIRED);
    });

    it('tells the missed events before the ones of the next order', async () => {
      const { entry, got } = await joined();
      breakReadback(failRead, 2);
      expect((await post('cmd', hire)).status).toBe(500);
      expect((await entry.host.applyHostIntent(spend(1, 'own'))).ok).toBe(true);
      expect(got).toEqual([...HIRED, 'FundsChanged']);
      await jest.advanceTimersByTimeAsync(300);
      expect(got).toHaveLength(3);
    });

    it('delivers the missed events past a listener that throws, once', async () => {
      const { entry } = await joined();
      entry.host.subscribe(() => {
        throw new Error('listener down');
      });
      const later: string[] = [];
      entry.host.subscribe((event) => later.push(event.type));
      breakReadback(failRead, 2);
      expect((await post('cmd', hire)).status).toBe(500);
      // The listener's fault is not the fault of whoever orders next.
      expect(await entry.host.runBatchExclusive(async () => 'done')).toBe(
        'done',
      );
      expect(later).toEqual(HIRED);
      await jest.advanceTimersByTimeAsync(300);
      expect(later).toEqual(HIRED);
    });

    it('tells nobody and takes no order while the log contradicts its digest', async () => {
      const { entry, heard, got } = await joined();
      const before = entry.host.getState();
      const asked = jest.fn(async () => 'another digest');
      proveWith(entry, asked);
      breakReadback(failRead);
      expect((await post('cmd', hire)).status).toBe(500);
      const events = eventTypes(ID);
      // A retry is not told that all is well.
      expect((await post('cmd', hire)).status).toBe(500);
      await expect(entry.host.applyHostIntent(spend(1, 'own'))).rejects.toThrow(
        'does not match the committed expected digest',
      );
      expect(eventTypes(ID)).toEqual(events);
      expect(entry.host.getState()).toBe(before);
      expect([...heard, ...got]).toEqual([]);

      // It stops asking by itself, but believes the log once that agrees.
      await jest.advanceTimersByTimeAsync(1_000);
      const { length } = asked.mock.calls;
      await jest.advanceTimersByTimeAsync(1_500);
      expect(asked.mock.calls).toHaveLength(length);
      proveWith(
        entry,
        new JournalCampaignEventStore(journal()).getRecordedStateDigest,
      );
      expect((await post('cmd', hire)).json.kind).toBe('duplicate');
      expect(got).toEqual(HIRED);
    });

    it('does not retry in a hurry, and not at all once it is closed', async () => {
      const { entry, heard, got } = await joined();
      const before = entry.host.getState();
      breakReadback(failRead, Infinity);
      const read = jest.spyOn(entry.host.getEventLog(), 'getCampaignEvents');
      expect((await post('cmd', hire)).status).toBe(500);
      read.mockClear();
      await jest.advanceTimersByTimeAsync(900);
      expect(read.mock.calls.length).toBeGreaterThan(0);
      expect(read.mock.calls.length).toBeLessThan(4);

      entry.host.close();
      // A closed host says so, also while the log cannot be read.
      expect(await entry.host.applyHostIntent(spend(1, 'own'))).toMatchObject({
        reason: 'session-closed',
      });
      jest.restoreAllMocks();
      const after = jest.spyOn(entry.host.getEventLog(), 'getCampaignEvents');
      await jest.advanceTimersByTimeAsync(1_200);
      expect(after).not.toHaveBeenCalled();
      expect(entry.host.getState()).toBe(before);
      expect([...heard, ...got]).toEqual([]);
    });

    it('keeps a host closed during the second read as it was', async () => {
      const { entry, heard, got } = await joined();
      const before = entry.host.getState();
      proveWith(entry, async (...asked) => {
        entry.host.close();
        return new JournalCampaignEventStore(journal()).getRecordedStateDigest(
          ...asked,
        );
      });
      breakReadback(failRead);
      expect((await post('cmd', hire)).status).toBe(500);
      expect(entry.host.getState()).toBe(before);
      expect([...heard, ...got]).toEqual([]);
    });

    it.each([
      ['fails', failRead],
      ['misses the last event', dropLast],
    ])(
      'answers and tells a verified command when the host read %s',
      async (_, change) => {
        const { entry, got } = await joined();
        // The command verified, so this needs no recorded digest.
        proveWith(entry, undefined);
        const log = entry.host.getEventLog();
        const real = log.getCampaignEvents.bind(log);
        jest
          .spyOn(log, 'getCampaignEvents')
          .mockImplementationOnce(
            async (from) => change(await real(from)) as never,
          );
        const adopt = jest.spyOn(entry.host, 'adoptSavedCheckpoint');
        const answer = await post('cmd', hire);
        expect(answer.json.kind).toBe('committed');
        // The host itself answers; the route does not have to cover for it.
        await expect(adopt.mock.results[0]?.value).resolves.toMatchObject({
          kind: 'committed',
        });
        expect(got).toEqual(HIRED);
        expect(entry.host.getState()).toEqual(answer.json.state);
      },
    );
  });

  describe('admission', () => {
    /** The answer, and that it wrote and said nothing. */
    async function refused(
      heard: readonly string[],
      ...command: Parameters<typeof post>
    ) {
      const events = eventTypes(ID);
      const answer = await post(...command);
      expect(eventTypes(ID)).toEqual(events);
      expect(heard).toEqual([]);
      return answer;
    }

    it('refuses while the game master is away, but answers a retry', async () => {
      const { entry, heard } = await hosted('auto-approve');
      expect((await post('done', spend(1, 'done'))).status).toBe(200);
      heard.length = 0;
      entry.syncSession.pauseUntilGmReturns();
      for (const caller of [gm, guest])
        expect(await refused(heard, 'cmd', spend(1, 'spend'), caller)).toEqual({
          status: 409,
          json: { kind: 'blocked', reason: 'campaign-paused-gm-absent' },
        });
      expect((await post('done', spend(1, 'done'))).json.kind).toBe(
        'duplicate',
      );
    });

    it('leaves a player command to the review of the game master', async () => {
      const { heard } = await hosted('host-review');
      expect(await refused(heard, 'cmd', spend(1, 'spend'), guest)).toEqual({
        status: 409,
        json: { kind: 'blocked', reason: 'gm-review-required' },
      });
    });

    it('takes a player command where proposals are approved at once', async () => {
      const { heard } = await hosted('auto-approve');
      const answer = await post('cmd', spend(1, 'spend'), guest);
      expect(answer.json.kind).toBe('committed');
      expect(heard).toEqual(['FundsChanged']);
    });

    it('refuses a seat of another session', async () => {
      const { heard } = await hosted('auto-approve');
      const other = await mintHolder('live-other');
      seat(other.playerId, 'player', 'match-ended-before');
      expect(
        (await refused(heard, 'cmd', spend(1, 'spend'), other)).status,
      ).toBe(403);
    });

    it('refuses a seat revoked while the command waited its turn', async () => {
      const { entry, heard } = await hosted('auto-approve');
      let release = (): void => undefined;
      const held = entry.host.runBatchExclusive(
        () => new Promise<void>((resolve) => (release = resolve)),
      );
      const adopt = jest.spyOn(entry.host, 'adoptSavedCheckpoint');
      const events = eventTypes(ID);
      const waiting = post('cmd', spend(1, 'spend'), guest);
      await untilCalled(adopt);
      revokeCampaignSessionParticipant({
        campaignId: ID,
        sessionId: MATCH,
        participantId: guest.playerId,
        revokedAt: '2026-12-31T01:00:00.000Z',
      });
      release();
      await held;
      expect((await waiting).status).toBe(403);
      expect(eventTypes(ID)).toEqual(events);
      expect(heard).toEqual([]);
    });

    it('refuses a player removed just before the command got its turn', async () => {
      const { entry, heard } = await hosted('auto-approve');
      let release = (): void => undefined;
      const held = entry.host.runBatchExclusive(
        () => new Promise<void>((resolve) => (release = resolve)),
      );
      const remove = jest.spyOn(entry.host, 'runBatchExclusive');
      const adopt = jest.spyOn(entry.host, 'adoptSavedCheckpoint');
      const removing = removeCampaignPlayer(ID, guest.playerId);
      await untilCalled(remove);
      const waiting = post('cmd', spend(1, 'spend'), guest);
      await untilCalled(adopt);
      release();
      await held;
      expect(await removing).toBe('removed');
      expect((await waiting).status).toBe(403);
      expect(heard).toEqual(['ParticipantRemoved']);
    });

    it.each(['gm', 'guest'])(
      'holds the day of the %s for a player who is behind',
      async (who) => {
        const { entry, heard } = await hosted('auto-approve');
        const caller = who === 'gm' ? gm : guest;
        entry.syncSession.retainHydratedParticipant(guest.playerId, -1);
        expect(await refused(heard, 'day', day('day'), caller)).toMatchObject({
          status: 409,
          json: {
            kind: 'blocked',
            reason: expect.stringContaining(guest.playerId),
          },
        });
        // Only the day waits for players.
        expect((await post('cmd', spend(1, 'spend'), caller)).status).toBe(200);
        const head = (await entry.host.getEventLog().nextSequence()) - 1;
        entry.syncSession.retainHydratedParticipant(guest.playerId, head);
        const before = entry.host.getState().day;
        expect((await post('day', day('day'), caller)).status).toBe(200);
        expect(entry.host.getState().day).toBe(before + 1);
      },
    );

    it('waits for the acknowledgement a connected player still owes', async () => {
      const { entry } = await hosted();
      const joined = await entry.syncSession.joinGuest(
        'ABC234',
        () => undefined,
        guest.playerId,
      );
      expect(joined.ok).toBe(true);
      expect((await post('cmd', spend(1, 'spend'))).status).toBe(200);
      const head = (await entry.host.getEventLog().nextSequence()) - 1;
      const waiting = post('day', day('day'));
      await pause(20);
      entry.syncSession.noteParticipantAcknowledged(guest.playerId, head);
      expect((await waiting).json.kind).toBe('committed');
    });

    it('advances no day on a proof that went stale in the queue', async () => {
      const { entry, heard } = await hosted('auto-approve');
      const head = (await entry.host.getEventLog().nextSequence()) - 1;
      entry.syncSession.retainHydratedParticipant(guest.playerId, head);
      const { day: before } = entry.host.getState();
      let release = (): void => undefined;
      const held = entry.host.runBatchExclusive(async (doors) => {
        await new Promise<void>((resolve) => (release = resolve));
        return doors.applyHostIntent(spend(1, 'between'));
      });
      const adopt = jest.spyOn(entry.host, 'adoptSavedCheckpoint');
      const waiting = post('day', day('day'));
      await untilCalled(adopt);
      release();
      expect((await held).ok).toBe(true);

      expect(await waiting).toMatchObject({
        status: 409,
        json: { kind: 'blocked' },
      });
      expect(entry.host.getState().day).toBe(before);
      expect(heard).toEqual(['FundsChanged']);
    });

    it('answers the same day sent twice at once as one day', async () => {
      const { entry, heard } = await hosted();
      const head = (await entry.host.getEventLog().nextSequence()) - 1;
      entry.syncSession.retainHydratedParticipant(guest.playerId, head);
      const answers = await Promise.all([
        post('day', day('day')),
        post('day', day('day')),
      ]);
      // Either request can reach the host first.
      expect(answers.map(({ json }) => json.kind).sort()).toEqual([
        'committed',
        'duplicate',
      ]);
      expect(heard).toEqual(['CampaignDayAdvanced']);
    });

    it('answers an exact retry only to its author while seated', async () => {
      const { heard } = await hosted('auto-approve');
      const command = ['cmd', spend(1, 'spend')] as const;
      expect((await post(...command, guest)).status).toBe(200);
      heard.length = 0;
      expect((await post(...command, guest)).json.kind).toBe('duplicate');
      expect((await refused(heard, ...command, gm)).json).toEqual({
        kind: 'rejected',
        reason: 'command-id-reused',
      });
      revokeCampaignSessionParticipant({
        campaignId: ID,
        sessionId: MATCH,
        participantId: guest.playerId,
        revokedAt: '2026-12-31T01:00:00.000Z',
      });
      expect((await refused(heard, ...command, guest)).status).toBe(403);
    });
  });

  it('keeps the retired host frozen when its replacement writes during admission', async () => {
    const { record, register } = await stored();
    const entry = await register();
    const heard: string[] = [];
    entry.host.subscribe((event) => heard.push(event.type));
    const before = entry.host.getState();
    const log = entry.host.getEventLog();
    const read = log.nextSequence.bind(log);
    jest.spyOn(log, 'nextSequence').mockImplementationOnce(async () => {
      const next = await read();
      entry.host.close();
      getCampaignHostRegistry().dispose(MATCH);
      // Not through the registry: it lets this order finish first.
      const replacement = await openCoopHost(record);
      const applied = await replacement.applyHostIntent(spend(500, 'new'));
      expect(applied.ok).toBe(true);
      return next;
    });

    expect(await post('old', spend(1_000, 'old'))).toMatchObject({
      status: 409,
      json: { kind: 'blocked', reason: 'live-session-changed' },
    });
    expect(storedRow(ID).balance).toBe(before.balance - 500);
    expect(entry.host.getState()).toBe(before);
    expect(heard).toEqual([]);
  });

  it('knows whether a host still works, waiting orders included', async () => {
    const { host } = (await hosted()).entry;
    expect(host.isWorking()).toBe(false);
    let release = (): void => undefined;
    const order: string[] = [];
    const failing = host.runBatchExclusive(async () => {
      await new Promise<void>((resolve) => (release = resolve));
      throw new Error('order failed');
    });
    const queued = host.applyHostIntent(spend(1, 'own'));
    void queued
      .then(() => {
        order.push('first');
        return host.applyHostIntent(spend(1, 'own-2'));
      })
      .then(() => order.push('second'));
    const idle = host.whenIdle().then(() => order.push('idle'));
    expect(host.isWorking()).toBe(true);
    await microtasksDone();
    expect(order).toEqual([]);
    release();
    await expect(failing).rejects.toThrow('order failed');
    await idle;
    expect(order).toEqual(['first', 'second', 'idle']);
    expect(host.isWorking()).toBe(false);
  });

  describe('while the host that was let go of is on an order', () => {
    /** Stops the next write to the log until it is released, or fails it. */
    function holdWrite(failure?: Error) {
      const journal = SQLiteEventJournal.prototype;
      const real = journal.appendWithExtension;
      let release = (): void => undefined;
      const released = new Promise<void>((resolve) => (release = resolve));
      let arrive = (): void => undefined;
      const reached = new Promise<void>((resolve) => (arrive = resolve));
      jest
        .spyOn(journal, 'appendWithExtension')
        .mockImplementationOnce(async function (
          this: unknown,
          ...input: unknown[]
        ) {
          arrive();
          await released;
          if (failure) throw failure;
          return Reflect.apply(real, this, input);
        } as never);
      return { reached, release: () => release() };
    }

    /** A host stopped just before it writes a spend of 1,000. */
    async function writing(failure?: Error) {
      const { register } = await stored();
      const old = await register();
      const { balance } = old.host.getState();
      const held = holdWrite(failure);
      const own = old.host.applyHostIntent(spend(1_000, 'own'));
      await held.reached;
      return { register, old, balance, held, own };
    }

    const letGo = () => getCampaignHostRegistry().dispose(MATCH);

    it('waits for a released host before shutdown can close the database', async () => {
      const { balance, held, own } = await writing();
      letGo();
      const stopped = getCampaignHostRegistry().whenIdle();
      const early = await Promise.race([
        stopped.then(() => true),
        microtasksDone().then(() => false),
      ]).finally(held.release);
      await stopped;
      expect(early).toBe(false);
      expect((await own).ok).toBe(true);
      expect(storedRow(ID).balance).toBe(balance - 1_000);
    });

    it('only the replacement can take a late battle charge', async () => {
      const { register } = await stored();
      const old = await register();
      letGo();
      const next = await register();
      const start = next.host.getState().balance;
      const charge = {
        campaignId: ID,
        matchId: 'late-battle',
        fundsDelta: -500,
        fundsReason: 'repairs',
        salvageValue: 0,
        rosterChanges: [],
      };
      const events = eventTypes(ID);
      expect(await old.host.commitCombatOutcomeConsequences(charge)).toEqual({
        kind: 'rejected',
        reason: 'session-closed',
      });
      expect(eventTypes(ID)).toEqual(events);
      expect(
        (await next.host.commitCombatOutcomeConsequences(charge)).kind,
      ).toBe('committed');
      expect(
        (await next.host.commitCombatOutcomeConsequences(charge)).kind,
      ).toBe('duplicate');
      // A lost answer can reach the closed connection after the new host
      // committed. The receipt stays valid and must not incur a second debit.
      expect(await old.host.commitCombatOutcomeConsequences(charge)).toEqual({
        kind: 'duplicate',
        events: [],
      });
      expect((await next.host.applyHostIntent(spend(1, 'own'))).ok).toBe(true);
      expect((await replayed(ID)).balance).toBe(start - 501);
      expect(storedRow(ID).balance).toBe(start - 501);
    });

    it('opens the next host with that order, and refuses the ones behind it', async () => {
      const { register, old, balance, held, own } = await writing();
      const behind = old.host.applyHostIntent(spend(7, 'behind'));
      // This one needs the campaign's turn while it holds the old host's lock.
      const adopt = jest.spyOn(old.host, 'adoptSavedCheckpoint');
      const http = post('cmd', spend(70, 'http'));
      await untilCalled(adopt);
      letGo();
      const opening = register();
      const after = old.host.applyHostIntent(spend(700, 'after'));
      await microtasksDone();
      held.release();
      const next = await opening;

      expect((await own).ok).toBe(true);
      expect(await behind).toMatchObject({ reason: 'session-closed' });
      expect(await after).toMatchObject({ reason: 'session-closed' });
      expect((await http).json.reason).toBe('live-session-changed');
      expect(next.host.getState().balance).toBe(balance - 1_000);
      expect((await next.host.applyHostIntent(spend(1, 'next'))).ok).toBe(true);
      expect((await replayed(ID)).balance).toBe(balance - 1_001);
      expect(storedRow(ID).balance).toBe(balance - 1_001);
    });

    it('has an HTTP command wait for that order as well', async () => {
      const { balance, held, own } = await writing();
      letGo();
      const turn = jest.spyOn(getCampaignHostRegistry(), 'inTurnAfterHosts');
      const direct = post('cmd', spend(70, 'http'));
      await untilCalled(turn);
      await microtasksDone();
      held.release();
      expect((await own).ok).toBe(true);
      expect((await direct).json.kind).toBe('committed');
      expect((await replayed(ID)).balance).toBe(balance - 1_070);
      expect(storedRow(ID).balance).toBe(balance - 1_070);
    });

    it('sees a host let go of while the opening waited for its turn', async () => {
      const { balance, held, own, register } = await writing();
      let endTurn = (): void => undefined;
      const turn = getCampaignHostRegistry().inTurn(
        ID,
        () => new Promise<void>((resolve) => (endTurn = resolve)),
      );
      const opening = register();
      await microtasksDone();
      letGo();
      endTurn();
      await turn;
      await microtasksDone();
      held.release();
      await own;
      expect((await opening).host.getState().balance).toBe(balance - 1_000);
    });

    it('opens the next host also when that order fails', async () => {
      const { balance, held, own, register } = await writing(
        new Error('disk full'),
      );
      letGo();
      const opening = register();
      held.release();
      await expect(own).rejects.toThrow('disk full');
      expect((await opening).host.getState().balance).toBe(balance);
    });

    // A launch opens its battle under the host's lock, and the battle asks for
    // this session: let go of now, each would wait for the other for ever.
    it.each(['releaseUnattended', 'releaseIdle'] as const)(
      'keeps a session nobody is connected to until its order is done: %s',
      async (way) => {
        const { old, held, own } = await writing();
        const registry = getCampaignHostRegistry();
        const letGoOfIdle = async (): Promise<void> => {
          if (way === 'releaseUnattended') registry.releaseUnattended(MATCH);
          // What the idle timer calls.
          else await Reflect.get(registry, 'releaseIdle')(old);
        };
        await letGoOfIdle();
        expect(registry.get(MATCH)).toBe(old);
        held.release();
        expect((await own).ok).toBe(true);
        await old.host.whenIdle();
        await letGoOfIdle();
        expect(registry.get(MATCH)).toBeNull();
      },
    );
  });

  it('is read from the log by a host that opens afterwards', async () => {
    const { register } = await stored();
    const answer = await post('cmd', spend(1_000, 'spend'));
    expect(answer.status).toBe(200);
    const entry = await register();
    expect(entry.host.getState()).toEqual(answer.json.state);
  });

  it('is not lost by a host that opens meanwhile', async () => {
    const { register } = await stored();
    const [answer, entry] = await Promise.all([
      post('cmd', spend(1_000, 'spend')),
      register(),
    ]);
    expect(answer.status).toBe(200);
    expect(entry.host.getState()).toEqual(await replayed(ID));
  });
});
