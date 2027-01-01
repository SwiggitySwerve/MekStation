/**
 * The registered room-code campaign, its delivery harness and the guest
 * join calls shared by the room-code guest suites.
 */

import type { ICampaignSessionMembershipPort } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import {
  EVENT_TS,
  ISSUER_PUBLIC_KEY,
  closeCampaignDeliveryHarness,
  openCampaignDeliveryHarness,
} from '@/lib/campaign/delivery/__tests__/grantProjectionHarness';
import { appendCampaignEvent } from '@/lib/campaign/sync/__tests__/appendCampaignEvent.test-helpers';
import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/campaignStateDigest';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { CampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { selectCampaignEventStore } from '@/lib/multiplayer/server/getCampaignEventStore';
import { _resetRoomCodeGuestIssuerForTest } from '@/lib/multiplayer/server/handleRoomCodeGuestJoin';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import {
  MockWireSocket,
  drain,
  framesOf,
  harnessGrantChannel,
  quietLogger,
} from './campaignGrantChannel.test-helpers';

export const MATCH_ID = 'match-room-code-guest';
export const CAMPAIGN_ID = 'campaign-room-code-guest';
export const HOST_ID = 'pid_host';
export const GUEST_ID = 'pid_guest';
export const ROOM_CODE = 'ABC234';
export const GM_MARKER = 'WITHHELD-GM-ROOM-CODE';
export const VISIBLE_REASON = 'VISIBLE-PRE-JOIN-SPEND';
export const SAVE_SECRET_PILOT = 'pilot-withheld-save-secret';
export const COMMITTED_RULES: CampaignHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  revision: 4,
  overrides: { hullDownCover: 'stack' },
};
export const ISSUER = {
  publicKey: ISSUER_PUBLIC_KEY,
  privateKey: 'unused-room-code-issuer',
};

export let harness: Awaited<ReturnType<typeof openCampaignDeliveryHarness>>;
export let registry: CampaignHostRegistry;

/** Opens the delivery harness and registers the room-code campaign. */
export async function openRoomCodeGuestSession(): Promise<void> {
  harness = await openCampaignDeliveryHarness();
  registry = new CampaignHostRegistry();
  await registry.register(MATCH_ID, {
    campaignId: CAMPAIGN_ID,
    hostPlayerId: HOST_ID,
    roomCode: ROOM_CODE,
    arbitrationMode: 'auto-approve',
    state: {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      balance: 1_000_000,
      rosterUnits: {
        'unit-guest': {
          unitId: 'unit-guest',
          designation: 'Guest Mech',
          status: 'operational',
        },
      },
      forceUnits: { 'force-guest': ['unit-guest'] },
    },
  });
  quietLogger.error.mockClear();
  quietLogger.warn.mockClear();
}

/** Disposes the registered campaign, test issuer and harness. */
export async function closeRoomCodeGuestSession(): Promise<void> {
  registry.dispose(MATCH_ID);
  _resetRoomCodeGuestIssuerForTest();
  await closeCampaignDeliveryHarness(harness);
}

/** The registered campaign. */
export function entry() {
  const registered = registry.get(MATCH_ID);
  if (registered === null) throw new Error('expected a registered host');
  return registered;
}

/** Advances the campaign through the host. */
export async function advanceDay(intentId: string, days = 1): Promise<void> {
  const result = await entry().host.applyHostIntent({
    kind: 'AdvanceDay',
    campaignId: CAMPAIGN_ID,
    intentId,
    payload: { days },
  });
  expect(result.ok).toBe(true);
}

/** Binds a guest socket with grant channel and test issuer. */
export async function bindGuest(
  socket: MockWireSocket,
  playerId = GUEST_ID,
  membership?: ICampaignSessionMembershipPort,
): Promise<void> {
  await bindCampaignSyncConnection({
    socket,
    registry,
    matchId: MATCH_ID,
    verifiedPlayerId: playerId,
    logger: quietLogger,
    grantChannel: harnessGrantChannel(harness, 'snapshot-plus-tail'),
    roomCodeGrantIssuer: ISSUER,
    membership,
  });
}

/** Sends CampaignJoin and waits until a snapshot arrives. */
export async function joinGuest(
  playerId = GUEST_ID,
  membership?: ICampaignSessionMembershipPort,
): Promise<MockWireSocket> {
  const socket = new MockWireSocket();
  await bindGuest(socket, playerId, membership);
  socket.inbound(joinEnvelope(playerId));
  await drain(function () {
    return framesOf(socket, 'CampaignSnapshot').length > 0;
  });
  return socket;
}

/** Room-code CampaignJoin envelope for the guest under test. */
export function joinEnvelope(playerId = GUEST_ID) {
  return {
    kind: 'CampaignJoin' as const,
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId,
    role: 'guest' as const,
    roomCode: ROOM_CODE,
  };
}

/** Active grant minted for the guest on this campaign. */
export function activeGuestGrantId(): string {
  const grant = harness.grantStore.listGrants(CAMPAIGN_ID).find(function (row) {
    return row.participantId === GUEST_ID && row.revokedAt === null;
  });
  if (grant === undefined) {
    throw new Error('expected an active guest grant');
  }
  return grant.grantId;
}

/** Snapshot payload state from the first CampaignSnapshot frame. */
export function guestSnapshotState(
  socket: MockWireSocket,
): ICampaignAuthoritativeState {
  const frame = framesOf(socket, 'CampaignSnapshot')[0];
  if (frame === undefined) {
    throw new Error('expected a CampaignSnapshot');
  }
  const payload = frame.event.payload as {
    readonly state: ICampaignAuthoritativeState;
  };
  return payload.state;
}

/** Commits `event` as another writer of the log would, digest included. */
async function appendBesideHost(
  host: ICampaignHostRegistryEntry['host'],
  event: ICampaignEvent,
): Promise<void> {
  const events = await host.getEventLog().getCampaignEvents(0);
  await appendCampaignEvent(
    selectCampaignEventStore().store,
    CAMPAIGN_ID,
    event,
    computeCampaignStateDigest(
      replayCampaignEvents(CAMPAIGN_ID, [...events, event]),
    ),
  );
}

/**
 * Appends a campaign-scope SetHouseRules save. Its whole state carries a
 * GM-only pilot and balance, so only its committed rules may reach a guest;
 * `undefined` clears them.
 */
export async function appendWithheldRulesSave(
  host: ICampaignHostRegistryEntry['host'],
  houseRules: CampaignHouseRules | undefined,
): Promise<void> {
  const sequence = await host.getEventLog().nextSequence();
  await appendBesideHost(
    host,
    freezeCampaignEvent({
      type: 'CampaignSnapshotPublished',
      sequence,
      campaignId: CAMPAIGN_ID,
      ts: EVENT_TS,
      authorPlayerId: HOST_ID,
      scope: 'campaign',
      payload: {
        state: {
          ...createEmptyCampaignState(CAMPAIGN_ID),
          balance: 42,
          pilots: {
            [SAVE_SECRET_PILOT]: { pilotId: SAVE_SECRET_PILOT, name: 'Ghost' },
          },
          ...(houseRules === undefined ? {} : { houseRules }),
        },
        revision: sequence,
      },
    }),
  );
}

/** Appends a gm-scope funds marker that must never reach the guest. */
export async function appendGmFunds(
  host: ICampaignHostRegistryEntry['host'],
  reason: string,
  balance: number,
): Promise<void> {
  const sequence = await host.getEventLog().nextSequence();
  await appendBesideHost(
    host,
    freezeCampaignEvent({
      type: 'FundsChanged',
      sequence,
      campaignId: CAMPAIGN_ID,
      ts: EVENT_TS,
      authorPlayerId: HOST_ID,
      scope: 'gm',
      payload: { delta: 0, reason, balance },
    }),
  );
}
