/**
 * Refusal, projection and proposal helpers of the connected co-op route
 * surface (P2CG1G1, m13), kept out of the component so it has room for
 * creator binding. None of them imports the surface.
 */

import type { GuestDelivery } from '@/lib/campaign/coop/campaignGuestViewReceiver';
import type { ICampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import type { GmConnectionGap } from '@/lib/campaign/lifecycle/campaignLifecycleState';
import type { IPendingProposal } from '@/lib/multiplayer/server/CampaignGmArbiter';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type {
  GuestProposalResult,
  IGuestProposal,
} from '@/types/campaign/CoopCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { campaignDaysBetween } from '@/lib/campaign/campaignCalendar';
import {
  getActiveCampaignSyncTransport,
  subscribeActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { INVALID_CAMPAIGN_INTENT } from '@/types/campaign/CampaignSync';

import type { CampaignCoopRouteSurfaceProps } from './CampaignCoopRouteSurface';

/** The last server refusal: its raw wire code and the recovery it names. */
export interface ICampaignSurfaceRefusal {
  readonly code: string;
  readonly action: string | null;
}

/**
 * Umbrella 19.2: the server's refusal is the ONLY authority on whether a
 * progression command will be taken, and it arrives on the frame stream
 * both roles subscribe to. Returns the refusal an Error frame sets, `null`
 * when a committed campaign event clears the standing one, and `undefined`
 * when the frame leaves it alone. Clearing is deliberately OPTIMISTIC: no
 * "you may command again" frame exists and the server re-refuses if the
 * condition still holds.
 */
export function refusalFromFrame(
  message: IServerMessage,
): ICampaignSurfaceRefusal | null | undefined {
  if (message.kind === 'Error') {
    return { code: message.code, action: message.recoveryAction ?? null };
  }
  return message.kind === 'CampaignEvent' ? null : undefined;
}

/**
 * The log revision a folded frame's state includes (2.3.61): a snapshot's
 * payload revision, else the event's sequence. `undefined` when the frame
 * names none (a framing snapshot without a revision).
 */
export function foldedRevisionOf(event: ICampaignEvent): number | undefined {
  const revision =
    event.type === 'CampaignSnapshotPublished'
      ? (event.payload.revision ?? event.sequence)
      : event.sequence;
  return revision >= 0 ? revision : undefined;
}

/**
 * Whether a baseline says the campaign's saved row is behind the state it
 * carries (2.3.61), so its fold is not server state the row already holds.
 * A baseline without `savedThrough` (an older server, a stored checkpoint)
 * reads as current, which is what every baseline did before.
 */
export function savedRowBehindBaseline(event: ICampaignEvent): boolean {
  if (event.type !== 'CampaignSnapshotPublished') return false;
  const { revision, savedThrough } = event.payload;
  return (
    revision !== undefined &&
    savedThrough !== undefined &&
    revision > savedThrough
  );
}

/**
 * Whether a committed event tells the host's page nothing it does not show: it
 * changes nothing of the shared state, or it is a day the page is on already.
 * The host's own day is on the page before its save is sent, and the event of
 * it follows the save. Projecting it would mark the saved campaign as changed,
 * and put the shared state from before the day over it where the campaign has
 * no shared log that sends the new one ahead.
 */
export function tellsHostNothingNew(
  event: ICampaignEvent,
  before: ICampaignAuthoritativeState | null,
  after: ICampaignAuthoritativeState | null,
  campaign: ICampaign | null,
): boolean {
  if (after === before) return true;
  if (event.type !== 'CampaignDayAdvanced' || !campaign?.campaignStartDate)
    return false;
  const { campaignStartDate, currentDate } = campaign;
  return (
    campaignDaysBetween(campaignStartDate, currentDate) >= event.payload.newDay
  );
}

/** Replaces any pending entry for the same proposal with `entry`. */
export function upsertPendingProposal(
  current: readonly IPendingProposal[],
  entry: IPendingProposal,
): readonly IPendingProposal[] {
  return [
    ...current.filter(
      (pending) => pending.proposal.proposalId !== entry.proposal.proposalId,
    ),
    entry,
  ];
}

/** Drops the pending entry a decision settled. */
export function removePendingProposal(
  current: readonly IPendingProposal[],
  proposalId: string,
): readonly IPendingProposal[] {
  return current.filter((entry) => entry.proposal.proposalId !== proposalId);
}

const DELIVERED = {
  waiting: 'behind',
  unconfirmed: 'unconfirmed',
  current: 'synced',
} as const satisfies Record<GuestDelivery, string>;

/** What the guest panel shows about its mirror. */
export function guestMirrorSummaryOf(input: {
  /** The host removed this player or withdrew their access. */
  readonly accessEnded: boolean;
  readonly mirrorCampaign: ICampaignAuthoritativeState | null;
  /** Why this window hears nothing from the server; undefined if it does. */
  readonly connectionGap?: GmConnectionGap;
  /** Whether what the connection was sent is installed; none, undefined. */
  readonly delivery?: GuestDelivery;
  /** The server said the game master is not connected. */
  readonly gmAway: boolean;
  readonly hasToken: boolean;
}): NonNullable<CampaignCoopRouteSurfaceProps['guestMirrorSummary']> {
  const { mirrorCampaign, connectionGap, hasToken } = input;
  return {
    // Without a connection of its own the guest cannot know about the GM.
    status: input.accessEnded
      ? 'access-ended'
      : connectionGap === 'signed-out'
        ? 'missing-token'
        : connectionGap
          ? connectionGap
          : input.gmAway
            ? 'paused'
            : mirrorCampaign
              ? DELIVERED[input.delivery ?? 'current']
              : hasToken
                ? 'connecting'
                : 'missing-token',
    balance: mirrorCampaign?.balance,
    salvagePool: mirrorCampaign?.salvagePool,
    // Every unit of the company, destroyed ones included.
    rosterUnitCount: mirrorCampaign
      ? Object.keys(mirrorCampaign.rosterUnits).length
      : 0,
    destroyedUnitCount: Object.values(mirrorCampaign?.rosterUnits ?? {}).filter(
      (unit) => unit.status === 'destroyed',
    ).length,
  };
}

/**
 * Hands the persistence store a committed-command acknowledgement for the
 * campaign the EVENT names (U35f; owner decision
 * OD-u35d-server-and-host-fix, host half), so the store ignores an event
 * for any campaign other than the one it holds. For its own campaign the
 * store cancels its armed auto-save and re-reads the record through its
 * load path, adopting the row version it read; a read that fails adopts
 * nothing and answers false.
 */
export function refreshSavedRecordAfterCommit({
  campaignId,
}: Pick<ICampaignEvent, 'campaignId'>): Promise<boolean> {
  return useCampaignPersistenceStore.getState().refreshAfterCommittedCommand({
    kind: 'committed',
    state: { campaignId },
  });
}

// Transport identity bounds ID ownership; reconnect starts a fresh lifetime.
const submittedProposalIds = new WeakMap<ICampaignSyncTransport, Set<string>>();

function rejectedProposal(
  proposalId: string,
  reason: 'malformed-intent' | 'session-closed',
): GuestProposalResult {
  return {
    status: 'mechanically-rejected',
    proposalId,
    code: INVALID_CAMPAIGN_INTENT,
    reason,
  };
}

/**
 * Sends a proposal and answers with the GM's decision. One the server turned
 * away because the GM is not connected is sent again when they are back, also
 * across a lost connection of this window: the server never took it, and it
 * says after every join whether the GM is there. One that was under way when
 * the connection dropped is sent again as well: the server answers a proposal
 * it knows with how it stands, and commits nothing twice. Rejects with what to
 * tell the player when the server refused it for any other reason. The rules:
 * "What ends the guest's wait" in `campaignProposalLifecycle.RULES.md`.
 */
export function submitGuestProposalOverTransport(
  transport: ICampaignSyncTransport,
  proposal: IGuestProposal,
): Promise<GuestProposalResult> {
  const ids = submittedProposalIds.get(transport) ?? new Set<string>();
  if (ids.has(proposal.proposalId)) {
    return Promise.resolve(
      rejectedProposal(proposal.proposalId, 'malformed-intent'),
    );
  }
  ids.add(proposal.proposalId);
  submittedProposalIds.set(transport, ids);
  return new Promise((resolve, reject) => {
    let settled = false;
    let sendsAgain = false;
    let offReconnecting = (): void => undefined;
    let offFrame = (): void => undefined;
    let offError = (): void => undefined;
    let offClose = (): void => undefined;
    let offActive = (): void => undefined;
    const stop = (settle: () => void): void => {
      if (settled) return;
      settled = true;
      offFrame();
      offError();
      offReconnecting();
      offClose();
      offActive();
      settle();
    };
    const finish = (result: GuestProposalResult): void =>
      stop(() => resolve(result));
    const disconnected = (): void => {
      finish(rejectedProposal(proposal.proposalId, 'session-closed'));
    };
    try {
      offFrame = transport.onFrame((message) => {
        if (message.kind === 'Error') {
          if (message.intentId !== proposal.proposalId) return;
          if (message.code === 'MATCH_PAUSED') sendsAgain = true;
          // A server that only refuses a used id cannot say what became of it.
          else if (message.code === 'INVALID_INTENT') disconnected();
          // It may be saved, and its decision still comes.
          else if (message.code !== 'STORE_FAILURE')
            stop(() => reject(new Error(refusalText(message.code))));
          return;
        }
        if (message.kind === 'MatchResumed' && sendsAgain) {
          sendsAgain = false;
          transport.sendProposal(proposal);
          return;
        }
        if (
          message.kind !== 'CampaignDecision' ||
          message.proposalId !== proposal.proposalId ||
          isPendingProposalResult(message.result)
        )
          return;
        finish(message.result as GuestProposalResult);
      });
      offReconnecting =
        transport.onReconnecting?.((retrying) => {
          if (retrying) sendsAgain = true;
        }) ?? offReconnecting;
      // The socket's own error event is no Error: whether the connection is
      // tried again is only said once it has closed.
      offError = transport.onError((error) => {
        if (!sendsAgain && error instanceof Error) disconnected();
      });
      offClose = transport.onClose?.(disconnected) ?? offClose;
      if (!settled) {
        offActive = subscribeActiveCampaignSyncTransport(
          transport.matchId,
          () => {
            if (getActiveCampaignSyncTransport(transport.matchId) !== transport)
              disconnected();
          },
        );
      }
      if (!settled) transport.sendProposal(proposal);
    } catch {
      disconnected();
    }
  });
}

/** What a guest reads about a proposal that the server did not take. */
function refusalText(code: string): string {
  switch (code) {
    case 'PROJECTION_REBUILDING':
      return 'the server is rebuilding the campaign. Propose it again in a moment.';
    // Said about days only. One sent again may have passed already.
    case 'CAMPAIGN_NOT_CONVERGED':
      return 'not every player has caught up with the campaign yet. Check the date, then propose it again in a moment.';
    case 'AUTH_REJECTED':
      return 'the server takes no proposals from you in this session. Ask the game master to let you in again.';
    default:
      return `the server refused it (${code}).`;
  }
}

function isPendingProposalResult(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { status?: unknown }).status === 'pending'
  );
}
