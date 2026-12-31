/**
 * A whole-campaign save that moves the day while a host of the campaign
 * opens. The host reads the log before the save route can find it, so a save
 * written past it would be missing from its state, and its next day would be
 * the old one again. Real SQLite on a temp file, the live item route and the
 * shared registry.
 */

import { setImmediate as microtasksDone } from 'node:timers/promises';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { CampaignEventLog } from '@/lib/campaign/sync/campaignEventLog';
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
  callId,
  createJournalNative,
  eventTypes,
  intentOf,
  replayed,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import { type IHolder, mintHolder } from './campaignRouteFixture';

const ID = 'campaign-put-opening';
const MATCH = `match-${ID}`;

let gm: IHolder;

/** A gate: `open` lets everything behind `opened` go on. */
function gate() {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open: () => open() };
}

/** Stops the next call of `method` before its work until it is released. */
function holdNext(owner: object, method: string) {
  const real = Reflect.get(owner, method) as (
    ...input: unknown[]
  ) => Promise<unknown>;
  const reached = gate();
  const released = gate();
  const spy = jest.spyOn(owner as never, method as never) as jest.SpyInstance;
  spy.mockImplementationOnce(async function (
    this: unknown,
    ...input: unknown[]
  ) {
    reached.open();
    await released.opened;
    return real.apply(this, input);
  });
  return { reached: reached.opened, release: released.open };
}

/** Resolves when the next turn of a campaign is asked for. */
function nextTurnAsked(): Promise<void> {
  const registry = getCampaignHostRegistry();
  const real = registry.inTurn;
  const asked = gate();
  jest.spyOn(registry, 'inTurn').mockImplementationOnce((...input) => {
    asked.open();
    return real(...(input as Parameters<typeof real>)) as never;
  });
  return asked.opened;
}

/** The stored campaign, a save of its next day, and a host to open on it. */
async function stored() {
  const { record } = await createJournalNative(ID);
  const { currentDate } = record.body;
  const dateAfter = (days: number): string =>
    addCampaignDays(new Date(currentDate), days).toISOString();
  return {
    day: (await replayed(ID)).day,
    dateAfter,
    register: () =>
      getCampaignHostRegistry().register(MATCH, {
        campaignId: ID,
        hostPlayerId: gm.playerId,
        roomCode: 'ABC234',
        state: authoritativeStateFromSerializedCampaign(record),
      }),
    saveNextDay: (wire?: string) =>
      callId(
        'PUT',
        ID,
        {
          envelope: {
            ...record,
            version: record.version + 1,
            body: { ...record.body, currentDate: dateAfter(1) },
          },
          baseVersion: record.version,
        },
        wire,
      ),
  };
}

const nextDay = intentOf(ID, 'own-day', 'AdvanceDay', {});
const SESSION_CHANGED = {
  status: 403,
  json: { kind: 'refused', reason: 'live-session-changed' },
};

describe('a save of the next day while a host opens', () => {
  useTempCampaignDatabase('put-opening-');

  beforeEach(async () => {
    gm = await mintHolder('put-opening-gm');
  });
  afterEach(() => _resetCampaignHostRegistry());

  it('is refused when the host came first, and moves nothing', async () => {
    const { day, dateAfter, register, saveNextDay } = await stored();
    const events = eventTypes(ID);
    const held = holdNext(CampaignEventLog.prototype, 'getCampaignEvents');
    const opening = register();
    await held.reached;
    const asked = nextTurnAsked();
    const saving = saveNextDay();
    await Promise.race([asked, saving]);
    held.release();
    const { host } = await opening;

    expect(await saving).toMatchObject(SESSION_CHANGED);
    expect(eventTypes(ID)).toEqual(events);
    expect(storedRow(ID).currentDate).toBe(dateAfter(0));

    expect((await host.applyHostIntent(nextDay)).ok).toBe(true);
    expect((await replayed(ID)).day).toBe(day + 1);
    expect(storedRow(ID).currentDate).toBe(dateAfter(1));
  });

  it('is the day the host goes on from when the save came first', async () => {
    const { day, dateAfter, register, saveNextDay } = await stored();
    const held = holdNext(
      SQLiteEventJournal.prototype,
      'appendPreparedWithExtension',
    );
    const saving = saveNextDay();
    await held.reached;
    const opening = register();
    // Opening waits for nothing but microtasks, unless it waits for its turn.
    await microtasksDone();
    held.release();
    const [{ host }, saved] = await Promise.all([opening, saving]);

    expect(saved.status).toBe(200);
    expect(host.getState().day).toBe(day + 1);

    expect((await host.applyHostIntent(nextDay)).ok).toBe(true);
    expect((await replayed(ID)).day).toBe(day + 2);
    expect(storedRow(ID).currentDate).toBe(dateAfter(2));
  });

  it('is refused when its game master lost the seat in the queue', async () => {
    const { dateAfter, register, saveNextDay } = await stored();
    const seat = { campaignId: ID, sessionId: MATCH } as const;
    bindCampaignSessionParticipant({
      ...seat,
      participantId: gm.playerId,
      seat: 'gm',
      boundAt: '2026-12-31T00:00:00.000Z',
    });
    const { host } = await register();
    const before = host.getState();
    const events = eventTypes(ID);
    const turn = gate();
    const held = getCampaignHostRegistry().inTurn(ID, () => turn.opened);
    const asked = nextTurnAsked();
    const saving = saveNextDay(gm.wire);
    await Promise.race([asked, saving]);
    revokeCampaignSessionParticipant({
      ...seat,
      participantId: gm.playerId,
      revokedAt: '2026-12-31T01:00:00.000Z',
    });
    turn.open();
    await held;

    expect(await saving).toMatchObject(SESSION_CHANGED);
    expect(eventTypes(ID)).toEqual(events);
    expect(storedRow(ID).currentDate).toBe(dateAfter(0));
    expect(host.getState()).toBe(before);
  });
});
