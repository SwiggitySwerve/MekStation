/** A command reply follows the same audience rules as a live campaign. */
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';

import {
  createJournalNative,
  postCommand,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import { mintHolder, repairsSpend } from './campaignRouteFixture';

const id = 'private-journal';
const sessionId = 'first-room';
const spend = repairsSpend(id);

async function company() {
  const gm = await mintHolder('command-gm');
  const player = await mintHolder('command-player');
  const { record } = await createJournalNative(id);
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
      for (const [pilotId, scope] of [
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
            payload: { pilot: { pilotId, name: pilotId }, cost: 0 },
          },
        ]);
      }
      const answer = await post('mine');
      expect(answer).toMatchObject({
        status: 200,
        json: {
          kind: 'committed',
          events: [{ type: 'FundsChanged' }],
          state: { balance: before - 1, pilots: { mine: { pilotId: 'mine' } } },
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
          secret: { pilotId: 'secret' },
          theirs: { pilotId: 'theirs' },
          mine: { pilotId: 'mine' },
        },
      });
    },
  );
});
