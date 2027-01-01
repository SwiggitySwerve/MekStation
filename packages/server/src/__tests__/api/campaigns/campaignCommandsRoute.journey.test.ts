/** A journey commits its days and the obligation to finish the same trip. */
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { createDefaultStanding } from '@/lib/campaign/factionStanding/standingService';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';

import {
  createJournalNative,
  eventTypes,
  intentOf,
  postCommand,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import { mintHolder } from './campaignRouteFixture';

const id = 'journey-by-command';
const matchId = 'journey-room';

async function journey(hosted: boolean, travelToSystemId?: string) {
  const gm = await mintHolder('departing');
  const { record } = await createJournalNative(id, {
    currentSystemId: 'terra',
    factionStandings: {
      Kurita: { ...createDefaultStanding('Kurita'), regard: -50 },
    },
  });
  bindCampaignSessionParticipant({
    campaignId: id,
    sessionId: matchId,
    participantId: gm.playerId,
    seat: 'gm',
    boundAt: record.savedAt,
  });
  if (hosted) {
    await getCampaignHostRegistry().register(matchId, {
      campaignId: id,
      hostPlayerId: gm.playerId,
      roomCode: 'ABC234',
      state: authoritativeStateFromSerializedCampaign(record),
    });
  }
  const intent = intentOf(id, 'jump', 'AdvanceDay', {
    days: 3,
    ...(travelToSystemId && { travelToSystemId }),
  });
  return () => postCommand(id, { commandId: 'order', intent }, gm.wire);
}

describe.each([true, false])('journey with live host = %s', (hosted) => {
  useTempCampaignDatabase('journey-by-command-');
  afterEach(() => _resetCampaignHostRegistry());

  it('keeps the trip with its days after a lost reply and one retry', async () => {
    const send = await journey(hosted, 'new-avalon');
    const before = storedRow(id);
    expect((await send()).json.kind).toBe('committed');
    expect((await send()).json.kind).toBe('duplicate');
    const saved = readCampaign(id);
    expect(saved.kind).toBe('ok');
    if (saved.kind !== 'ok') return;
    expect(saved.record.version).toBe((before.version ?? 0) + 1);
    expect(saved.record.body.owedJourney).toEqual({
      systemId: 'new-avalon',
      departs: before.currentDate,
      days: 3,
    });
    expect(eventTypes(id)).toEqual([
      'CampaignSnapshotPublished',
      'CampaignDayAdvanced',
    ]);
  });

  it('rejects a closed destination before the date or record moves', async () => {
    const send = await journey(hosted, 'luthien');
    const before = storedRow(id);
    const answer = await send();
    expect(answer).toMatchObject({
      status: hosted ? 409 : 422,
      json: { reason: 'system-closed' },
    });
    expect(storedRow(id)).toEqual(before);
    expect(eventTypes(id)).toEqual(['CampaignSnapshotPublished']);
  });

  it('keeps an ordinary day advance free of travel obligations', async () => {
    const send = await journey(hosted);
    expect((await send()).json.kind).toBe('committed');
    const saved = readCampaign(id);
    expect(saved.kind).toBe('ok');
    if (saved.kind === 'ok')
      expect(saved.record.body.owedJourney).toBeUndefined();
  });
});
