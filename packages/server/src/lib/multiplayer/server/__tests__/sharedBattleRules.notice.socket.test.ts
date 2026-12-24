/**
 * A committed change to the public battle rules reaches every admitted
 * campaign socket as a bare notice, even when the rules snapshot itself is
 * withheld from that player. The notice names only the match: no sequence,
 * revision, rules or other payload, and it never fires for a checkpoint that
 * leaves the public rules unchanged.
 */
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { sharedCampaignRules } from '@/lib/campaign/authority/sharedCampaignRules';
import { revokeCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { ServerMessageSchema } from '@/types/multiplayer/Protocol';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { getCampaignHostRegistry } from '../CampaignHostRegistry';
import { createCampaignSessionMembershipPort } from '../campaignSessionMembershipPort';
import { framesOf, quietLogger } from './campaignGrantChannel.test-helpers';
import {
  nextFrame,
  ObservedSocket,
  openAnnouncementFixture,
} from './coopMissionAnnouncement.harness';

type Fixture = Awaited<ReturnType<typeof openAnnouncementFixture>>;

const NOTICE = 'CampaignRulesChanged';
const SECRET = 'gm-only-rules-notice-secret';

const notices = (socket: ObservedSocket): Record<string, unknown>[] =>
  (socket.sent as unknown as Record<string, unknown>[]).filter(
    (frame) => frame.kind === NOTICE,
  );

async function seated(fixture: Fixture) {
  const gm = await fixture.join(undefined, fixture.host);
  const player = await fixture.join();
  // Bound and authenticated, but never admitted by a CampaignJoin.
  const idle = new ObservedSocket();
  await bindCampaignSyncConnection({
    socket: idle,
    registry: getCampaignHostRegistry(),
    matchId: fixture.entry.matchId,
    verifiedPlayerId: fixture.guest.playerId,
    logger: quietLogger,
    membership: createCampaignSessionMembershipPort(),
  });
  return { gm, player, idle };
}

/** A GM-only fact, so every later full-state snapshot is withheld from players. */
async function commitGmFact(fixture: Fixture, gm: ObservedSocket) {
  const { entry } = fixture;
  const arrived = nextFrame(gm, 'PilotHired');
  await entry.host._commitEventsForTests([
    {
      type: 'PilotHired',
      campaignId: entry.campaignId,
      ts: new Date().toISOString(),
      authorPlayerId: fixture.host.playerId,
      scope: 'gm',
      payload: { pilot: { pilotId: SECRET, name: SECRET }, cost: 0 },
    },
  ]);
  await arrived;
}

async function saveRules(
  fixture: Fixture,
  gm: ObservedSocket,
  overrides: Record<string, unknown>,
  intentId: string,
) {
  const { entry, host } = fixture;
  const { editHead } = await sharedCampaignRules(entry, host.playerId, {
    kind: 'ReviewHouseRules',
  });
  const saved = nextFrame(gm, 'CampaignSnapshot');
  gm.inbound({
    kind: 'CampaignHostIntent',
    matchId: entry.matchId,
    playerId: host.playerId,
    ts: new Date().toISOString(),
    intent: {
      kind: 'SetHouseRules',
      campaignId: entry.campaignId,
      intentId,
      payload: {
        expected: editHead,
        selection: { ...DEFAULT_HOUSE_RULES_DRAFT, overrides },
      },
    },
  });
  await saved;
}

async function commitCheckpoint(
  fixture: Fixture,
  gm: ObservedSocket,
  scope: ICampaignEvent['scope'],
  houseRules: unknown,
) {
  const { entry } = fixture;
  const arrived = nextFrame(gm, 'CampaignSnapshot');
  await entry.host._commitEventsForTests([
    {
      type: 'CampaignSnapshotPublished',
      campaignId: entry.campaignId,
      ts: new Date().toISOString(),
      authorPlayerId: fixture.host.playerId,
      scope,
      payload: { state: { ...entry.host.getState(), houseRules } as never },
    },
  ]);
  await arrived;
}

describe('shared battle rules change notice', () => {
  let fixture: Fixture;
  beforeEach(async () => {
    fixture = await openAnnouncementFixture();
  });
  afterEach(async () => {
    await fixture.close();
  });

  it('tells a player withheld from the rules snapshot that the public rules changed, and nothing more', async () => {
    const { gm, player, idle } = await seated(fixture);
    await commitGmFact(fixture, gm);
    const playerSnapshots = framesOf(player, 'CampaignSnapshot').length;
    expect(notices(player)).toEqual([]);

    await saveRules(fixture, gm, { hullDownCover: 'stack' }, 'rules-notice');

    // The rules snapshot carries the GM-only fact's effect, so the player
    // never receives it: the notice is the only thing that tells them.
    expect(framesOf(player, 'CampaignSnapshot')).toHaveLength(playerSnapshots);
    const [notice, ...extra] = notices(player);
    expect(extra).toEqual([]);
    expect(Object.keys(notice).sort()).toEqual(['kind', 'matchId', 'ts']);
    expect(notice).toMatchObject({
      kind: NOTICE,
      matchId: fixture.entry.matchId,
    });
    expect(ServerMessageSchema.safeParse(notice).success).toBe(true);
    expect(JSON.stringify({ ...notice, matchId: null })).not.toMatch(
      /hullDownCover|houseRules|sequence|revision|cut|receipt|editHead|offerId|rules-notice|gm-only/,
    );
    // Every admitted seat hears the same notice; a socket that never joined does not.
    expect(notices(gm)).toHaveLength(1);
    expect(notices(idle)).toEqual([]);
    expect(idle.sent).toEqual([]);
  });

  it('stays silent for a checkpoint that leaves the public rules unchanged', async () => {
    const { gm, player } = await seated(fixture);
    await commitGmFact(fixture, gm);
    await saveRules(fixture, gm, { hullDownCover: 'stack' }, 'rules-first');
    expect(notices(player)).toHaveLength(1);
    const committed = fixture.entry.host.getState().houseRules;

    // A whole-campaign checkpoint with the same rules, withheld from the
    // player: a notice here would reveal that a hidden checkpoint landed.
    await commitCheckpoint(fixture, gm, 'campaign', committed);
    // A GM-scoped snapshot never moves the public selection.
    await commitCheckpoint(fixture, gm, 'gm', {
      ...committed,
      overrides: { hullDownCover: 'none' },
    });
    await commitGmFact(fixture, gm);

    expect(notices(player)).toHaveLength(1);
    expect(notices(gm)).toHaveLength(1);
  });

  it('tells every member, the host included, that a player reviewed the rules', async () => {
    const { gm, player, idle } = await seated(fixture);
    await saveRules(fixture, gm, { hullDownCover: 'stack' }, 'rules-review');
    const { entry, host, guest } = fixture;
    const read = (playerId: string) =>
      sharedCampaignRules(entry, playerId, { kind: 'ReviewHouseRules' });
    const waiting = (await read(host.playerId)).awaitingCount;
    const { offerId, selection } = await read(guest.playerId);
    // Reading the rules changes nothing for anybody else.
    expect(notices(gm)).toHaveLength(1);

    await sharedCampaignRules(entry, guest.playerId, {
      kind: 'AcknowledgeHouseRules',
      offerId: offerId ?? '',
      digest: reviewHouseRules(selection).digest,
    });

    expect(notices(gm)).toHaveLength(2);
    expect(notices(player)).toHaveLength(2);
    expect(Object.keys(notices(gm)[1]).sort()).toEqual([
      'kind',
      'matchId',
      'ts',
    ]);
    expect(notices(idle)).toEqual([]);
    expect((await read(host.playerId)).awaitingCount).toBe(waiting - 1);
  });

  it('does not notify a participant whose seat was revoked', async () => {
    const { gm, player } = await seated(fixture);
    await commitGmFact(fixture, gm);
    revokeCampaignSessionParticipant({
      campaignId: fixture.entry.campaignId,
      sessionId: fixture.entry.matchId,
      participantId: fixture.guest.playerId,
      revokedAt: new Date().toISOString(),
    });

    await saveRules(fixture, gm, { hullDownCover: 'stack' }, 'rules-revoked');

    expect(notices(gm)).toHaveLength(1);
    expect(notices(player)).toEqual([]);
  });
});
