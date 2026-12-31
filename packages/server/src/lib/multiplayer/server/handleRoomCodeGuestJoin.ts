/**
 * Room-code guest join via the grant channel.
 *
 * After the host has admitted the principal (valid room code), the
 * source resolves-or-issues a campaign-scope grant and composes the
 * guest's baseline from the host log (seeded from its genesis so a
 * restricted grant does not start empty). First join and rejoin are the
 * same read; nothing about the guest's state is stored. The client's
 * CampaignSnapshot / CampaignEvent kinds are kept so the existing
 * intent, veto, and arbitration frames stay on the same socket.
 */

import type { IProjectCampaignStreamDeps } from '@/lib/campaign/delivery/projectCampaignStreamForGrant';
import type { ICampaignGrantSigner } from '@/lib/campaign/grants/ICampaignGrantStore';
import type { IDeliveryEpochStore } from '@/lib/multiplayer/server/delivery/IDeliveryEpochStore';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type {
  ICampaignClientMessage,
  IErrorCode,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { resolveOrIssueRoomCodeGuestGrant } from '@/lib/campaign/coop/resolveOrIssueRoomCodeGuestGrant';
import {
  composeRoomCodeGuestState,
  roomCodeGuestClientSnapshotEvent,
} from '@/lib/campaign/coop/roomCodeGuestHydration';
import { buildScopedCampaignSnapshot } from '@/lib/campaign/delivery/buildScopedCampaignSnapshot';
import { isCampaignGrantActive } from '@/lib/campaign/delivery/CampaignGrantMembershipSource';
import { campaignGrantPageView } from '@/lib/campaign/delivery/projectCampaignStreamForGrant';
import { grantAllowsScope } from '@/lib/campaign/grants/campaignGrantGuards';
import { createHostCampaignEventJournal } from '@/lib/campaign/sync/hostCampaignEventJournal';
import { mintVerifiedPrincipal } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { campaignEventWireFrame } from '@/lib/multiplayer/server/campaignEventWireFrame';
import { selectCampaignMissionLaunches } from '@/lib/multiplayer/server/campaignMissionLaunchReplay';
import { normalizeRoomCode } from '@/lib/p2p/roomCodes';
import { generateKeyPair, toBase64 } from '@/services/vault/IdentityService';

import type { ICampaignSessionMembershipPort } from './bindCampaignSyncConnection';
import type { ICampaignHostRegistryEntry } from './CampaignHostRegistry';
import type { ICampaignGrantChannelDeps } from './handleCampaignGrantJoin';

export type RoomCodeGuestJoinOutcome = 'served' | 'fallback' | 'rejected';

export interface IHandleRoomCodeGuestJoinDeps {
  readonly envelope: Extract<ICampaignClientMessage, { kind: 'CampaignJoin' }>;
  readonly entry: ICampaignHostRegistryEntry;
  readonly matchId: string;
  readonly verifiedPlayerId: string;
  readonly cleanupFns: Set<() => void>;
  readonly grantChannel: ICampaignGrantChannelDeps | null;
  readonly send: (message: IServerMessage) => void;
  /** Recheck this same grant before retrying a view already admitted to the wire. */
  readonly protectDelivery?: (active: () => boolean) => void;
  readonly closeTyped: (code: IErrorCode, reason: string) => void;
  readonly issuer?: ICampaignGrantSigner;
  readonly membership?: ICampaignSessionMembershipPort | null;
}

let cachedRoomCodeGuestIssuer: ICampaignGrantSigner | null = null;

/**
 * Process-local issuer for auto-issued room-code grants. Tokens are
 * not minted on this path; the public key is pinned on the grant row
 * so a later share-UI token cannot be verified against a missing key.
 */
async function resolveRoomCodeGuestIssuer(
  injected?: ICampaignGrantSigner,
): Promise<ICampaignGrantSigner> {
  if (injected) return injected;
  if (cachedRoomCodeGuestIssuer) return cachedRoomCodeGuestIssuer;
  const keyPair = await generateKeyPair();
  cachedRoomCodeGuestIssuer = {
    publicKey: toBase64(keyPair.publicKey),
    privateKey: toBase64(keyPair.privateKey),
  };
  return cachedRoomCodeGuestIssuer;
}

/**
 * True when the join's room code matches the registered campaign.
 * A mismatch is "not admitted"; resolve-or-issue must not run.
 */
export function roomCodeAdmitsGuest(
  entry: Pick<ICampaignHostRegistryEntry, 'syncSession'>,
  roomCode: string | undefined,
): boolean {
  // Only the live invite admits, never `entry.roomCode`: that is the code the
  // entry opened with and it outlives expiry. `null` means expired, and
  // expired must mean refused.
  const expected = entry.syncSession.getRoomCode();
  if (!roomCode || expected === null || expected.length === 0) return false;
  return normalizeRoomCode(roomCode) === normalizeRoomCode(expected);
}

/**
 * Serves a room-code guest through its grant. Returns fallback when the
 * grant deps are missing so existing in-memory tests keep the joinGuest
 * path. rejected means the room code was wrong.
 */
export async function handleRoomCodeGuestJoin(
  deps: IHandleRoomCodeGuestJoinDeps,
): Promise<RoomCodeGuestJoinOutcome> {
  if (deps.grantChannel == null) {
    return 'fallback';
  }
  if (!roomCodeAdmitsGuest(deps.entry, deps.envelope.roomCode)) {
    deps.send({
      kind: 'Error',
      matchId: deps.matchId,
      ts: deps.grantChannel.nowIso(),
      code: 'UNKNOWN_MATCH',
      reason: 'unknown-room-code',
    });
    return 'rejected';
  }

  // Seat before grant/snapshot/live attach. A refused guest must not
  // receive any campaign frame through the grant channel on the way to
  // learning that tactical seats are full. `already-bound` is admitted:
  // the durable store returns it for an idempotent player-seat rejoin.
  const seat = deps.membership?.bind({
    campaignId: deps.entry.campaignId,
    sessionId: deps.matchId,
    participantId: deps.verifiedPlayerId,
    seat: 'player',
  });
  if (seat?.kind === 'tactical-seats-full') {
    deps.closeTyped('AUTH_REJECTED', 'campaign-tactical-seats-full');
    return 'rejected';
  }

  const channel = deps.grantChannel;
  const nowIso = channel.nowIso();
  const issuer = await resolveRoomCodeGuestIssuer(deps.issuer);
  let resolved;
  try {
    resolved = resolveOrIssueRoomCodeGuestGrant({
      grantStore: channel.projectDeps.grantStore,
      campaignId: deps.entry.campaignId,
      participantId: deps.verifiedPlayerId,
      issuer,
      issuedAt: nowIso,
      nowIso,
    });
  } catch {
    deps.closeTyped('INTERNAL_ERROR', 'grant-store-unavailable');
    return 'rejected';
  }

  const grant = resolved.grant;
  const grantActive = () => grantStillActive(deps, channel, grant.grantId);
  deps.protectDelivery?.(grantActive);

  const projectDeps = projectDepsOverHostLog(channel.projectDeps, deps.entry);
  const principal = mintVerifiedPrincipal(grant.participantId);

  const pendingLive: IServerMessage[] = [];
  const replayedLaunches = new Set<number>();
  const sendOnce = (message: IServerMessage): void => {
    if (
      message.kind === 'CampaignEvent' &&
      message.event.type === 'CampaignMissionLaunched'
    ) {
      const sequence = message.event.sequence;
      if (replayedLaunches.has(sequence)) return;
      replayedLaunches.add(sequence);
    }
    deps.send(message);
  };
  let snapshotReleased = false;
  /**
   * Holds live frames until the client baseline is published, so applyEvent
   * cannot run against an empty mirror.
   */
  const sendAfterSnapshot = function (message: IServerMessage): void {
    if (!snapshotReleased) {
      pendingLive.push(message);
      return;
    }
    sendOnce(message);
  };
  // Retain the participant, attach, then read. Attaching before the reads
  // means no commit can fall between them; the gate above holds live frames
  // until the first state is out, and applying one the snapshot already holds
  // is safe because campaign payloads are absolute. Retention comes first so
  // the attach records its delivered watermark on a participant the session
  // knows.
  const joinHead = Math.max(
    0,
    (await deps.entry.host.getEventLog().nextSequence()) - 1,
  );
  deps.entry.syncSession.retainHydratedParticipant(
    deps.verifiedPlayerId,
    joinHead,
    deps.envelope.guestViews,
  );
  const detachLive = deps.entry.syncSession.attachLiveParticipant(function (
    event,
  ) {
    if (!grantActive()) return;
    sendAfterSnapshot(
      campaignEventWireFrame(deps.matchId, event, channel.nowIso()),
    );
  }, deps.verifiedPlayerId);
  deps.cleanupFns.add(detachLive);
  // Read AFTER attaching: joinHead predates the subscription.
  const history = await deps.entry.host.getEventLog().getCampaignEvents(0);
  const launches = selectCampaignMissionLaunches(
    history,
    history.at(-1)?.sequence ?? -1,
    (scope) => grantAllowsScope(grant, scope),
  );
  const releaseSnapshot = (): void => {
    for (const event of launches) {
      sendOnce(campaignEventWireFrame(deps.matchId, event, channel.nowIso()));
    }
    snapshotReleased = true;
    for (const message of pendingLive) sendOnce(message);
  };

  const state = await composeGuestBaseline({
    deps,
    grantId: grant.grantId,
    projectDeps,
    principal,
    nowIso,
    history,
  });
  if (state === null) return 'rejected';
  sendGuestSnapshot(deps, grant.campaignId, state, joinHead, nowIso);
  releaseSnapshot();
  return 'served';
}

/**
 * False once the game master withdrew the guest's grant, or it cannot be
 * read; the socket is then closed with the refusal the page does not retry.
 */
function grantStillActive(
  deps: IHandleRoomCodeGuestJoinDeps,
  channel: ICampaignGrantChannelDeps,
  grantId: string,
): boolean {
  let grant;
  try {
    grant = channel.projectDeps.grantStore.getGrant(grantId);
  } catch {
    deps.closeTyped('INTERNAL_ERROR', 'grant-store-unavailable');
    return false;
  }
  if (grant !== null && isCampaignGrantActive(grant, channel.nowIso())) {
    return true;
  }
  deps.closeTyped('AUTH_REJECTED', 'no-active-membership');
  return false;
}

/**
 * Replaces the SQLite source journal with the host-log adapter so
 * projection sees live co-op commits while the flag-off host still
 * writes ICampaignEventStore. Each adapter read asks the host log for
 * the page's events only, not the whole log.
 *
 * The numbers this projection hands out are never stored. The guest gets a
 * state, not numbered items, and the stored numbering belongs to the devices
 * paired with the player's grants. This adapter names events differently from
 * the journal those devices read, so storing here would number every event a
 * second time and leave each device a gap it cannot pass.
 */
function projectDepsOverHostLog(
  base: IProjectCampaignStreamDeps,
  entry: ICampaignHostRegistryEntry,
): IProjectCampaignStreamDeps {
  return {
    ...base,
    journal: createHostCampaignEventJournal(
      entry.campaignId,
      function (fromSequence, limit) {
        return entry.host.getEventLog().getCampaignEvents(fromSequence, limit);
      },
    ),
    deliveryStore: UNSTORED_NUMBERING,
  };
}

/** For one projection read from the start: numbers its items 1, 2, 3. */
const UNSTORED_NUMBERING: IDeliveryEpochStore = {
  resolveEpoch: () => ({
    deliveryEpochId: 'room-code-join',
    effectiveGeneration: 1,
  }),
  assignSequences: (_epoch, identities) =>
    identities.map((projectedEventIdentity, index) => ({
      projectedEventIdentity,
      deliverySequence: index + 1,
      reused: false,
    })),
  validateCursor: refuseStoredNumbering,
  readMappings: refuseStoredNumbering,
  bumpGeneration: refuseStoredNumbering,
};

/** The join has no cursor and keeps no numbers, so nothing may ask for them. */
function refuseStoredNumbering(): never {
  throw new Error('A room-code join stores no delivery numbering');
}

/**
 * The guest's baseline state: the genesis the baseline law admits, the
 * grant's projected items folded over it, and the page's public committed
 * rules. Null means the socket was closed with a typed error.
 */
async function composeGuestBaseline(args: {
  readonly deps: IHandleRoomCodeGuestJoinDeps;
  readonly grantId: string;
  readonly projectDeps: IProjectCampaignStreamDeps;
  readonly principal: ReturnType<typeof mintVerifiedPrincipal>;
  readonly nowIso: string;
  readonly history: readonly ICampaignEvent[];
}): Promise<ICampaignAuthoritativeState | null> {
  const { deps, grantId, projectDeps, principal, nowIso, history } = args;
  let built;
  try {
    built = await buildScopedCampaignSnapshot(projectDeps, {
      principal,
      grantId,
      nowIso,
    });
  } catch {
    deps.closeTyped('INTERNAL_ERROR', 'grant-channel-internal');
    return null;
  }
  if (built.kind === 'refused') {
    deps.closeTyped('AUTH_REJECTED', 'no-active-membership');
    return null;
  }
  if (built.kind === 'stale-epoch' || built.kind === 'cut-rejected') {
    deps.closeTyped('INTERNAL_ERROR', 'grant-channel-internal');
    return null;
  }

  return campaignGrantPageView(
    built.page,
    composeRoomCodeGuestState(deps.entry.campaignId, history, built.page.items),
  );
}

/**
 * Emits the client-visible baseline. Grant-channel kinds stay off this
 * socket so existing CampaignSnapshot handlers keep working.
 */
function sendGuestSnapshot(
  deps: IHandleRoomCodeGuestJoinDeps,
  campaignId: string,
  state: ICampaignAuthoritativeState,
  revision: number,
  nowIso: string,
): void {
  deps.send({
    kind: 'CampaignSnapshot',
    matchId: deps.matchId,
    ts: nowIso,
    event: roomCodeGuestClientSnapshotEvent({
      campaignId,
      matchId: deps.matchId,
      state,
      ts: nowIso,
      authorPlayerId: deps.entry.hostPlayerId,
      revision,
    }),
  });
}

/**
 * Test reset for the cached issuer. Production never calls this.
 */
export function _resetRoomCodeGuestIssuerForTest(): void {
  cachedRoomCodeGuestIssuer = null;
}
