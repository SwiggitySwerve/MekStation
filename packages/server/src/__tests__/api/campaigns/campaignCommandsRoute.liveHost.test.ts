/**
 * An HTTP command on a campaign a live co-op host holds. The host is the
 * single writer: the command commits under its lock, its state follows, and
 * everybody connected hears each verified event once. The command passes the
 * same admission as one sent over the socket. Real SQLite on a temp file, the
 * live command route and a host in the shared registry.
 */

import { setTimeout as pause } from 'node:timers/promises';

import type { GmArbitrationMode } from '@/types/campaign/CoopCampaign';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { subscribeToCampaignSaves } from '@/lib/campaign/delivery/campaignSaveNotices';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  bindCampaignSessionParticipant,
  revokeCampaignSessionParticipant,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';

import {
  createJournalNative,
  eventTypes,
  fixtureOffer,
  intentOf,
  ledgerOf,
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
              query.afterRevision > 0 ||
              rows.length <= length
            )
              return rows;
            broken += 1;
            return change(rows) as typeof rows;
          },
        );
    }

    it('takes no order of the host until the log can be read again', async () => {
      const { entry, heard } = await hosted();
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
      'tells nobody, and the host goes on from the log: it %s',
      async (_, change) => {
        const { entry, heard } = await hosted();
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
    const { entry, heard } = await hosted();
    const before = entry.host.getState();
    const log = entry.host.getEventLog();
    const read = log.nextSequence.bind(log);
    jest.spyOn(log, 'nextSequence').mockImplementationOnce(async () => {
      const next = await read();
      entry.host.close();
      getCampaignHostRegistry().dispose(MATCH);
      const replacement = await getCampaignHostRegistry().register(MATCH, {
        campaignId: ID,
        hostPlayerId: gm.playerId,
        roomCode: 'ABC234',
        state: before,
      });
      const applied = await replacement.host.applyHostIntent(spend(500, 'new'));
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
