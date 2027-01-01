/** A command reply follows the same audience rules as a live campaign. */
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';

import {
  createJournalNative,
  eventTypes,
  fixtureOffer,
  postCommand,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import { mintHolder, repairsSpend } from './campaignRouteFixture';

const id = 'private-journal';
const sessionId = 'first-room';
const spend = repairsSpend(id);

async function company() {
  const gm = await mintHolder('command-gm');
  const player = await mintHolder('command-player');
  const { record } = await createJournalNative(id, {
    personnelMarket: ['secret', 'theirs', 'mine'].map((offerId) =>
      fixtureOffer(offerId, offerId),
    ),
  });
  function seat(
    participantId: string,
    role: 'gm' | 'player',
    room = sessionId,
  ) {
    bindCampaignSessionParticipant({
      campaignId: id,
      sessionId: room,
      participantId,
      seat: role,
      boundAt: record.savedAt,
    });
  }
  seat(gm.playerId, 'gm');
  seat(player.playerId, 'player');
  const entry = await getCampaignHostRegistry().register(sessionId, {
    campaignId: id,
    hostPlayerId: gm.playerId,
    roomCode: 'ABC234',
    state: authoritativeStateFromSerializedCampaign(record),
    arbitrationMode: 'auto-approve',
  });
  const post = (commandId: string, caller = player) =>
    postCommand(id, { commandId, intent: spend(1, 'repair') }, caller.wire);
  return { gm, player, entry, post, seat };
}

describe('who receives the result of a campaign command', () => {
  useTempCampaignDatabase('command-view-');
  afterEach(() => _resetCampaignHostRegistry());

  it.each([false, true])(
    'withholds private effects even when the player previously hosted another room (%s)',
    async (formerHost) => {
      const { gm, player, entry, post, seat } = await company();
      if (formerHost) seat(player.playerId, 'gm', 'older-room');
      const before = entry.host.getState().balance;
      for (const [name, scope] of [
        ['secret', 'gm'],
        ['theirs', `player:${gm.playerId}`],
        ['mine', `player:${player.playerId}`],
      ] as const) {
        await entry.host._commitEventsForTests([
          {
            type: 'PilotHired',
            campaignId: id,
            authorPlayerId: gm.playerId,
            ts: '2026-12-31T00:00:00.000Z',
            scope,
            payload: { pilot: { pilotId: `hired-${name}`, name }, cost: 0 },
          },
        ]);
      }
      const answer = await post('mine');
      expect(answer).toMatchObject({
        status: 200,
        json: {
          kind: 'committed',
          events: [{ type: 'FundsChanged' }],
          state: {
            balance: before - 1,
            pilots: { 'hired-mine': { pilotId: 'hired-mine' } },
          },
        },
      });
      expect(JSON.stringify(answer.json)).not.toContain('secret');
      expect(JSON.stringify(answer.json)).not.toContain('theirs');
      expect((await post('mine')).json).toEqual({
        kind: 'duplicate',
        commandId: 'mine',
      });
      const host = await post('host', gm);
      expect(host.json.state).toEqual(entry.host.getState());
      expect(host.json.state).toMatchObject({
        balance: before - 2,
        pilots: {
          'hired-secret': { pilotId: 'hired-secret' },
          'hired-theirs': { pilotId: 'hired-theirs' },
          'hired-mine': { pilotId: 'hired-mine' },
        },
      });
    },
  );

  it('leaves future game command ids free for their owners', async () => {
    const { gm, entry, post } = await company();
    const before = storedRow(id);
    const next = await entry.host.getEventLog().nextSequence();
    for (const prefix of [
      'campaign-cmd',
      'campaign-checkpoint',
      'campaign-intent',
      'campaign-outcome',
      'campaign-mission-launched',
      'campaign-genesis',
      'campaign-baseline',
      'campaign-replica',
      'campaign-replica-rules',
      'pilot-purchase',
    ]) {
      const commandId = `${prefix}:${id}:${next + 1}`;
      expect(await post(commandId)).toMatchObject({
        status: 400,
        json: { reason: 'reserved-command-id' },
      });
    }
    expect(await post('campaign-cmd:other:2', gm)).toMatchObject({
      status: 400,
      json: { reason: 'reserved-command-id' },
    });
    expect(storedRow(id)).toEqual(before);
    expect(eventTypes(id)).toEqual(['CampaignSnapshotPublished']);
    expect((await post('campaign-cmd-repairs', gm)).json.kind).toBe(
      'committed',
    );
    const salvage = entry.host.getState().salvagePool;
    await entry.host.creditSalvagePool(5000);
    expect(entry.host.getState().salvagePool).toBe(salvage + 5000);
  });
});
