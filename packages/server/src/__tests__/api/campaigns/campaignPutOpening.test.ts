/**
 * A whole-campaign save that moves the day while a host of the campaign
 * opens. The host reads the log before the save route can find it, so a save
 * written past it would be missing from its state, and its next day would be
 * the old one again. Real SQLite on a temp file, the live item route and the
 * shared registry.
 */

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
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
import {
  gate,
  hostOpensDuring,
  nextTurnAsked,
  openHost,
  WAITED,
  whileHostFinishes,
  whileHostOpens,
} from './campaignOpeningFixture';
import { type IHolder, mintHolder } from './campaignRouteFixture';

const ID = 'campaign-put-opening';
const MATCH = `match-${ID}`;

let gm: IHolder;

/** The stored campaign, a save of its next day, and a host to open on it. */
async function stored() {
  const { record } = await createJournalNative(ID);
  const { currentDate } = record.body;
  const dateAfter = (days: number): string =>
    addCampaignDays(new Date(currentDate), days).toISOString();
  return {
    day: (await replayed(ID)).day,
    dateAfter,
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
    const { day, dateAfter, saveNextDay } = await stored();
    const events = eventTypes(ID);
    const {
      entry: { host },
      answer,
    } = await whileHostOpens(ID, saveNextDay, gm.playerId);

    expect(answer).toMatchObject(SESSION_CHANGED);
    expect(eventTypes(ID)).toEqual(events);
    expect(storedRow(ID).currentDate).toBe(dateAfter(0));

    expect((await host.applyHostIntent(nextDay)).ok).toBe(true);
    expect((await replayed(ID)).day).toBe(day + 1);
    expect(storedRow(ID).currentDate).toBe(dateAfter(1));
  });

  it('is the day the host goes on from when the save came first', async () => {
    const { day, dateAfter, saveNextDay } = await stored();
    const {
      entry: { host },
      answer: saved,
    } = await hostOpensDuring(ID, saveNextDay, gm.playerId);

    expect(saved.status).toBe(200);
    expect(host.getState().day).toBe(day + 1);

    expect((await host.applyHostIntent(nextDay)).ok).toBe(true);
    expect((await replayed(ID)).day).toBe(day + 2);
    expect(storedRow(ID).currentDate).toBe(dateAfter(2));
  });

  it('waits for the same day of a host that was let go of, and is stale then', async () => {
    const { day, dateAfter, saveNextDay } = await stored();
    const events = eventTypes(ID);
    const { answer, ...order } = await whileHostFinishes(ID, saveNextDay);

    expect(order).toEqual(WAITED);
    expect(answer).toMatchObject({
      status: 409,
      json: { kind: 'conflict', currentVersion: 2 },
    });
    expect(eventTypes(ID)).toEqual([...events, 'CampaignDayAdvanced']);
    expect((await replayed(ID)).day).toBe(day + 1);
    expect(storedRow(ID).currentDate).toBe(dateAfter(1));
  });

  it('is refused when its game master lost the seat in the queue', async () => {
    const { dateAfter, saveNextDay } = await stored();
    const seat = { campaignId: ID, sessionId: MATCH } as const;
    bindCampaignSessionParticipant({
      ...seat,
      participantId: gm.playerId,
      seat: 'gm',
      boundAt: '2026-12-31T00:00:00.000Z',
    });
    const { host } = await openHost(ID, gm.playerId);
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
