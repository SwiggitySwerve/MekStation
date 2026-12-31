/**
 * The co-op host's day advance as one save: the PUT that carries a later date
 * commits the date and the day's effects together, so a guest holds either the
 * old day or the whole new one after every frame it is sent.
 *
 * Real SQLite on a temp file, the live item route through node-mocks-http and
 * a host in the shared registry, as in campaignPutLiveHost.test.ts.
 */

import { setTimeout as pause } from 'node:timers/promises';

import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { readSoloJournalState } from '@/lib/campaign/authority/soloJournal';
import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { PROGRESSION_ACK_WAIT_MS } from '@/lib/multiplayer/server/progressionAckWait';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots';
import { PilotType } from '@/types/pilot';

import {
  bearerOf,
  callId,
  createJournalNative,
  eventTypes,
  mintIdentity,
  replayed,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';

const COST = 1500;
const GUEST = 'guest-day';

let hostBearer: Awaited<ReturnType<typeof bearerOf>>;

const db = () => getSQLiteService().getDatabase();

/** Upkeep moves the clock. A supply purchase on the same date is separate. */
function afterExpense(
  record: SerializedCampaign,
  description: 'Upkeep' | 'Supplies',
  days = 1,
): SerializedCampaign {
  const { body } = record;
  return {
    ...record,
    version: record.version + 1,
    body: {
      ...body,
      currentDate:
        description === 'Upkeep'
          ? addCampaignDays(new Date(body.currentDate), days).toISOString()
          : body.currentDate,
      finances: {
        ...body.finances,
        balance: body.finances.balance - days * COST,
        transactions: [
          ...body.finances.transactions,
          {
            id: `${description.toLowerCase()}-${body.currentDate}`,
            type: 'expense',
            amount: days * COST,
            date: body.currentDate,
            description,
          },
        ],
      },
    },
  };
}

const dayOf = (record: SerializedCampaign, days = 1) =>
  afterExpense(record, 'Upkeep', days);

const put = (
  record: SerializedCampaign,
  envelope: SerializedCampaign,
  pilotRecords?: readonly object[],
) =>
  callId(
    'PUT',
    record.campaignId,
    { envelope, baseVersion: record.version, pilotRecords },
    hostBearer.wire,
  );

/** A hosted campaign with one guest, and what the guest holds after each frame. */
async function hosted(id: string) {
  const { record: created } = await createJournalNative(id);
  const matchId = `match-${id}`;
  const shared = await put(created, {
    ...created,
    version: created.version + 1,
    body: {
      ...created.body,
      coopSession: { mode: 'host', roomCode: 'ABC234', matchId },
    },
  });
  const record = shared.json as unknown as SerializedCampaign;
  const entry = await getCampaignHostRegistry().register(matchId, {
    campaignId: id,
    hostPlayerId: hostBearer.playerId,
    roomCode: 'ABC234',
    state: authoritativeStateFromSerializedCampaign(record),
  });
  let held = entry.host.getState();
  const seen: { day: number; balance: number }[] = [];
  const joined = await entry.syncSession.joinGuest(
    'ABC234',
    (event: ICampaignEvent) => {
      held = applyCampaignEvent(held, event);
      seen.push({ day: held.day, balance: held.balance });
    },
    GUEST,
  );
  expect(joined.ok).toBe(true);
  const catchUp = async () => {
    const head = (await entry.host.getEventLog().nextSequence()) - 1;
    entry.syncSession.noteParticipantAcknowledged(GUEST, Math.max(0, head));
  };
  await catchUp();
  seen.length = 0;
  return { record, entry, seen, catchUp, start: entry.host.getState() };
}

describe('a co-op day advance is one save', () => {
  useTempCampaignDatabase('put-day-advance-');

  beforeAll(async () => {
    hostBearer = await bearerOf(await mintIdentity('day-host'));
  });

  afterEach(() => {
    jest.useRealTimers();
    _resetCampaignHostRegistry();
  });

  it.each([1, 7])(
    'gives a guest the date and the effects of %i day(s) at once',
    async (days) => {
      const id = `day-whole-${days}`;
      const { record, entry, seen, start } = await hosted(id);
      const before = eventTypes(id);

      const saved = await put(record, dayOf(record, days));

      expect(saved.status).toBe(200);
      const whole = {
        day: start.day + days,
        balance: start.balance - days * COST,
      };
      expect(seen).not.toHaveLength(0);
      for (const held of seen) expect(held).toEqual(whole);
      expect(entry.host.getState()).toMatchObject(whole);
      expect(await replayed(id)).toMatchObject(whole);
      // The date stays an event of its own: a guest who may not see the whole
      // campaign reads the day from it.
      expect(eventTypes(id)).toEqual([
        ...before,
        'CampaignSnapshotPublished',
        'CampaignDayAdvanced',
      ]);
      // The log still passes the check a campaign goes through later.
      expect(
        readSoloJournalState(db(), id, eventTypes(id).length, undefined, {
          scope: 'shared',
        }).journalState,
      ).toMatchObject(whole);
    },
  );

  it('leaves the whole old day when the save stops half way', async () => {
    const id = 'day-stopped';
    const { record, entry, seen, start } = await hosted(id);
    const before = eventTypes(id);
    const row = storedRow(id);
    db().exec(`CREATE TRIGGER stop_day BEFORE INSERT ON event_journal_events
      WHEN NEW.event_type = 'CampaignDayAdvanced'
      BEGIN SELECT RAISE(ABORT, 'stopped'); END`);

    const failed = await put(record, dayOf(record));
    db().exec('DROP TRIGGER stop_day');

    expect(failed.status).toBe(500);
    expect(storedRow(id)).toEqual(row);
    expect(eventTypes(id)).toEqual(before);
    expect(entry.host.getState()).toEqual(start);
    expect(seen).toEqual([]);
    expect((await put(record, dayOf(record))).status).toBe(200);
  });

  it('does not run the day twice when the save is sent again', async () => {
    const id = 'day-again';
    const { record, entry, start } = await hosted(id);
    await put(record, dayOf(record));
    const after = eventTypes(id);

    // The guest has not confirmed the day yet; the answer is the saved record.
    const again = await put(record, dayOf(record));

    expect(again.status).toBe(409);
    expect(again.json.current).toMatchObject({
      body: { currentDate: dayOf(record).body.currentDate },
    });
    expect(eventTypes(id)).toEqual(after);
    expect(entry.host.getState().day).toBe(start.day + 1);
  });

  it('waits for a guest who has not caught up, and saves nothing', async () => {
    const id = 'day-behind';
    const { record, entry, catchUp } = await hosted(id);
    const first = await put(record, dayOf(record));
    const next = first.json as unknown as SerializedCampaign;
    const before = eventTypes(id);
    const row = storedRow(id);

    // Only this save runs on a controlled clock. Its timer waits for the guest.
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'],
    });
    let answered = false;
    const saving = put(next, dayOf(next)).finally(() => {
      answered = true;
    });
    const waitsOrAnswers = async () => {
      // Poll on the real clock so a busy worker has time to finish the save.
      // Bound the wait in case the handler never answers.
      for (let turn = 0; turn < 1000; turn++) {
        await pause(1);
        if (answered || jest.getTimerCount() > 0) return;
      }
      throw new Error('The save neither answered nor set a guest timer');
    };
    await waitsOrAnswers();
    jest.advanceTimersByTime(PROGRESSION_ACK_WAIT_MS - 1);
    await waitsOrAnswers();
    expect(answered).toBe(false);
    jest.advanceTimersByTime(1);
    await waitsOrAnswers();
    expect(answered).toBe(true);
    // Restoring the clock would discard a late write scheduled by the save.
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
    const refused = await saving;

    expect(refused.status).toBe(403);
    expect(refused.json).toMatchObject({
      kind: 'refused',
      code: 'CAMPAIGN_NOT_CONVERGED',
    });
    expect(eventTypes(id)).toEqual(before);
    expect(storedRow(id)).toEqual(row);
    // A save that moves no date is never held back.
    const edit = await put(next, afterExpense(next, 'Supplies'));
    expect(edit.status).toBe(200);
    await catchUp();
    const edited = edit.json as unknown as SerializedCampaign;
    const resumed = await put(edited, dayOf(edited));
    expect(resumed.status).toBe(200);
    const advanced = resumed.json as unknown as SerializedCampaign;
    expect(advanced.body.finances.transactions.slice(-2)).toMatchObject([
      { id: `supplies-${next.body.currentDate}`, amount: COST },
      { id: `upkeep-${next.body.currentDate}`, amount: COST },
    ]);
    expect(advanced.body.finances.balance).toBe(
      next.body.finances.balance - 2 * COST,
    );
    expect(entry.host.getState().day).toBe((await replayed(id)).day);
  });

  describe('that waited for the host', () => {
    type Entry = Awaited<ReturnType<typeof hosted>>['entry'];

    /** The answer to `send`, whose save waits for the lock while `first` runs. */
    async function behind<T>(
      { host }: Entry,
      send: () => Promise<T>,
      first: () => unknown,
    ): Promise<T> {
      let release = (): void => undefined;
      const held = host.runBatchExclusive(async () => {
        await new Promise<void>((resolve) => (release = resolve));
        await first();
      });
      const adopt = jest.spyOn(host, 'adoptSavedCheckpoint');
      const answer = send();
      for (let turn = 0; !adopt.mock.calls.length; turn++) {
        if (turn === 1000) throw new Error('The save never asked the host');
        await pause(1);
      }
      release();
      await held;
      return answer;
    }

    it('is refused when a player fell behind meanwhile', async () => {
      const id = 'day-late-behind';
      const { record, entry, seen, start } = await hosted(id);
      const before = eventTypes(id);
      const row = storedRow(id);

      const refused = await behind(
        entry,
        () => put(record, dayOf(record)),
        () => entry.syncSession.retainHydratedParticipant(GUEST, -1),
      );

      expect(refused).toMatchObject({
        status: 403,
        json: {
          kind: 'refused',
          code: 'CAMPAIGN_NOT_CONVERGED',
          reason: expect.stringContaining(GUEST),
        },
      });
      expect(eventTypes(id)).toEqual(before);
      expect(storedRow(id)).toEqual(row);
      expect(entry.host.getState()).toEqual(start);
      expect(seen).toEqual([]);

      const head = (await entry.host.getEventLog().nextSequence()) - 1;
      entry.syncSession.retainHydratedParticipant(GUEST, head);
      expect((await put(record, dayOf(record))).status).toBe(200);
      expect(entry.host.getState().day).toBe(start.day + 1);
    });

    it('is a stale save when another save landed meanwhile', async () => {
      const id = 'day-late-stale';
      const { record, entry, start } = await hosted(id);
      const { body } = dayOf(record);
      const edit = {
        ...dayOf(record),
        body: {
          ...body,
          currentDate: record.body.currentDate,
          finances: record.body.finances,
        },
      };
      let first: ReturnType<typeof put> | undefined;

      const late = await behind(
        entry,
        async () => {
          first = put(record, edit);
          await pause(50);
          return put(record, dayOf(record));
        },
        () => pause(100),
      );

      expect((await first)?.status).toBe(200);
      expect(late.status).toBe(409);
      expect(entry.host.getState().day).toBe(start.day);
    });

    it('holds back no save without a later date', async () => {
      const id = 'day-late-edit';
      const { record, entry } = await hosted(id);
      const saved = await behind(
        entry,
        () => put(record, afterExpense(record, 'Supplies')),
        () => entry.syncSession.retainHydratedParticipant(GUEST, -1),
      );

      expect(saved.status).toBe(200);
    });
  });

  describe('with the awards and battles of its pilots', () => {
    const award = (awardId: string) => ({
      awardId,
      earnedAt: '3025-07-04T00:00:00.000Z',
      context: {},
      timesEarned: 1,
    });
    const battle = (matchId: string) => ({ matchId, campaignId: 'c' });
    let pilotId = '';

    /** A day of a campaign whose roster holds Ace, who has 'old' already. */
    async function withPilot(id: string) {
      const world = await hosted(id);
      pilotId = getPilotRepository().create({
        type: PilotType.Persistent,
        identity: { name: 'Ace' },
        skills: { gunnery: 4, piloting: 5 },
      }).id!;
      getPilotRepository().update(pilotId, {
        awards: [award('old')],
        battleRecords: [battle('m-0')],
      } as never);
      const day = dayOf(world.record);
      const pilots = [{ pilotId }];
      const envelope = {
        ...day,
        body: {
          ...day.body,
          rosterProjection: { ...day.body.rosterProjection, pilots },
        },
      } as unknown as SerializedCampaign;
      const records = [
        {
          pilotId,
          awards: [award('new')],
          battleRecords: [battle('m-1')],
        },
      ];
      return { ...world, envelope, records };
    }
    const held = () => {
      const pilot = getPilotRepository().getById(pilotId);
      return [
        pilot?.awards?.map((one) => [one.awardId, one.timesEarned]),
        pilot?.battleRecords?.map((one) => one.matchId),
      ];
    };
    const OLD = [[['old', 1]], ['m-0']];
    const BOTH = [
      [
        ['old', 1],
        ['new', 1],
      ],
      ['m-0', 'm-1'],
    ];

    it('gives them once, however often the save is sent', async () => {
      const { record, envelope, records } = await withPilot('day-awards');

      expect((await put(record, envelope, records)).status).toBe(200);
      expect(held()).toEqual(BOTH);
      expect((await put(record, envelope, records)).status).toBe(409);
      expect(held()).toEqual(BOTH);
    });

    it('gives none with a day that is not saved', async () => {
      const { record, envelope, records } = await withPilot('day-awards-stop');
      db().exec(`CREATE TRIGGER stop_day BEFORE INSERT ON event_journal_events
        WHEN NEW.event_type = 'CampaignDayAdvanced'
        BEGIN SELECT RAISE(ABORT, 'stopped'); END`);

      expect((await put(record, envelope, records)).status).toBe(500);
      expect(held()).toEqual(OLD);
    });

    it('gives none to a pilot who is not on the roster', async () => {
      const { record, records } = await withPilot('day-awards-other');

      expect((await put(record, dayOf(record), records)).status).toBe(200);
      expect(held()).toEqual(OLD);
    });

    it('refuses records it cannot read, and saves nothing', async () => {
      const { record, envelope } = await withPilot('day-awards-bad');
      const row = storedRow('day-awards-bad');

      expect(
        (await put(record, envelope, [{ pilotId, awards: 'all' }])).status,
      ).toBe(400);
      expect(storedRow('day-awards-bad')).toEqual(row);
      expect(held()).toEqual(OLD);
    });
  });

  it('still tells guests the date of a campaign without a shared log', async () => {
    const id = 'day-no-log';
    const { record, entry, start } = await hosted(id);
    db()
      .prepare('DELETE FROM campaign_authority_migration WHERE campaign_id = ?')
      .run(id);

    const saved = await put(record, dayOf(record));

    expect(saved.status).toBe(200);
    expect(entry.host.getState().day).toBe(start.day + 1);
  });
});
