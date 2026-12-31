/**
 * A campaign is deleted while a host of it opens. The host counts as open
 * from its first read of the log, before the delete route can find it. Real
 * SQLite on a temp file, the live item route and the shared registry.
 */
import { _resetCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';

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
  WAITED,
  whileHostFinishes,
  whileHostOpens,
} from './campaignOpeningFixture';
import { type IHolder, mintHolder } from './campaignRouteFixture';

const ID = 'delete-opening';
let gm: IHolder;

describe('a delete that arrives while a host opens', () => {
  useTempCampaignDatabase('delete-opening-');
  beforeEach(async () => {
    await createJournalNative(ID);
    gm = await mintHolder('delete-opening-gm');
    bindCampaignSessionParticipant({
      campaignId: ID,
      sessionId: `match-${ID}`,
      participantId: gm.playerId,
      seat: 'gm',
      boundAt: '2026-12-31T00:00:00.000Z',
    });
  });
  afterEach(() => _resetCampaignHostRegistry());

  it.each([
    { who: 'nobody known', signed: false, status: 401 },
    { who: 'the game master', signed: true, status: 403 },
  ])('is refused to $who, and keeps the campaign', async (row) => {
    const before = readCampaign(ID);
    const { entry, answer } = await whileHostOpens(
      ID,
      () => callId('DELETE', ID, undefined, row.signed ? gm.wire : undefined),
      gm.playerId,
    );

    expect(answer).toMatchObject({
      status: row.status,
      json: {
        kind: 'refused',
        error: 'end the live co-op session before deleting this campaign',
      },
    });
    expect(readCampaign(ID)).toEqual(before);
    const advanced = await entry.host.applyHostIntent(
      intentOf(ID, 'own-day', 'AdvanceDay', {}),
    );
    expect(advanced.ok).toBe(true);
    expect((await replayed(ID)).day).toBe(entry.host.getState().day);
    expect(storedRow(ID).version).toBe(2);
  });

  it('waits for the last day of a host that was let go of', async () => {
    const events = eventTypes(ID);
    const { answer, ...order } = await whileHostFinishes(ID, async () => ({
      ...(await callId('DELETE', ID)),
      events: eventTypes(ID),
    }));

    expect(order).toEqual(WAITED);
    expect(answer.status).toBe(204);
    expect(readCampaign(ID).kind).toBe('not_found');
    // Nothing reaches the log of a campaign that is already deleted.
    expect(answer.events).toEqual([...events, 'CampaignDayAdvanced']);
    expect(eventTypes(ID)).toEqual(answer.events);
  });
});
