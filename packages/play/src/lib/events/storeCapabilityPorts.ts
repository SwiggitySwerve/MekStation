/**
 * Optional store ports shared by match and campaign boundaries
 * (seam 2.2-PREFIX).
 *
 * Branch questions are keyed by IEventHistoryStreamRef so one port
 * covers both stream kinds. Participant and cursor keys are
 * campaign / session / grant — never matchId. Both store interfaces
 * carry these as a facade so callers can ask the same questions
 * without the durable/journal compose (that is the next seam).
 */

import type {
  EventHistoryBranchStatus,
  IEventHistoryBranch,
  IEventHistoryEffectiveHead,
  IEventHistoryStreamRef,
} from '@/lib/events/journal/EventHistoryBranchContract';
import type { IVerifiedPrincipal } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

/** Seats the program admits: one GM, two tactical players. */
export type CampaignSeat = 'gm' | 'player';

export interface ICampaignSessionMembership {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly participantId: string;
  readonly seat: CampaignSeat;
  readonly boundAt: string;
  readonly revokedAt: string | null;
}

export type BindParticipantResult =
  | { readonly kind: 'bound'; readonly membership: ICampaignSessionMembership }
  /** Same participant, same seat, already active. Not an error. */
  | {
      readonly kind: 'already-bound';
      readonly membership: ICampaignSessionMembership;
    }
  | { readonly kind: 'gm-seat-taken' }
  | { readonly kind: 'tactical-seats-full'; readonly limit: number }
  /** Bound before, then revoked. Rejoining is a decision, not a retry. */
  | { readonly kind: 'revoked' };

/** One participant's durable place in a grant's delivery stream. */
export interface IParticipantDeliveryCursor {
  readonly campaignId: string;
  readonly grantId: string;
  readonly participantId: string;
  readonly deliveryEpochId: string;
  readonly ackedSequence: number;
}

/**
 * The one refusal an unauthorized caller ever sees. Deliberately carries
 * no detail: any variation here would answer questions the caller is not
 * entitled to ask.
 */
export const PARTICIPANT_CURSOR_NOT_AUTHORIZED = 'not-authorized';

export type ParticipantAckResult =
  | { readonly kind: 'applied'; readonly cursor: IParticipantDeliveryCursor }
  | { readonly kind: 'stale'; readonly cursor: IParticipantDeliveryCursor }
  | { readonly kind: 'gap'; readonly highestAssigned: number }
  | { readonly kind: 'foreign-epoch'; readonly currentEpochId: string }
  | {
      readonly kind: 'not-authorized';
      readonly reason: typeof PARTICIPANT_CURSOR_NOT_AUTHORIZED;
    };

export interface IParticipantAckRequest {
  readonly principal: IVerifiedPrincipal;
  readonly grantId: string;
  readonly deliveryEpochId: string;
  readonly ackedSequence: number;
}

/** History-branch surface mirrored from SQLiteEventHistoryBranchStore. */
export interface IEventHistoryBranchPort {
  readBranch(
    stream: IEventHistoryStreamRef,
    branchId: string,
  ): IEventHistoryBranch | null;
  requireBranch(
    stream: IEventHistoryStreamRef,
    branchId: string,
  ): IEventHistoryBranch;
  readEffectiveHead(
    stream: IEventHistoryStreamRef,
  ): IEventHistoryEffectiveHead | null;
  requireEffectiveHead(
    stream: IEventHistoryStreamRef,
  ): IEventHistoryEffectiveHead;
  createBranch(branch: IEventHistoryBranch): void;
  transitionBranchStatus(
    stream: IEventHistoryStreamRef,
    branchId: string,
    to: EventHistoryBranchStatus,
  ): void;
}

/** Session membership surface mirrored from CampaignSessionParticipantStore. */
export interface ICampaignSessionParticipantPort {
  bindCampaignSessionParticipant(input: {
    readonly campaignId: string;
    readonly sessionId: string;
    readonly participantId: string;
    readonly seat: CampaignSeat;
    readonly boundAt: string;
  }): BindParticipantResult;
  activeCampaignSessionMembership(
    campaignId: string,
    sessionId: string,
    participantId: string,
  ): ICampaignSessionMembership | null;
  isActiveCampaignGm(campaignId: string, participantId: string): boolean;
  campaignHasAnyActiveSeat(campaignId: string): boolean;
  isActiveCampaignSeat(campaignId: string, participantId: string): boolean;
  listActiveCampaignSessionParticipants(
    campaignId: string,
    sessionId: string,
  ): readonly ICampaignSessionMembership[];
  revokeCampaignSessionParticipant(input: {
    readonly campaignId: string;
    readonly sessionId: string;
    readonly participantId: string;
    readonly revokedAt: string;
  }): boolean;
  /** Raw revoked_at IS NOT NULL check from campaignSessionMembershipPort. */
  isRevokedCampaignSessionParticipant(
    campaignId: string,
    sessionId: string,
    participantId: string,
  ): boolean;
}

/**
 * Grant + viewer facts supplied ON the ack call.
 *
 * The port must not load a grant store or viewer resolver itself: a
 * revoked grant has to stop the cursor at this call, and the caller
 * already has those answers.
 */
export interface IParticipantAckAuthorization {
  readonly grant: {
    readonly grantId: string;
    readonly campaignId: string;
    readonly participantId: string;
    readonly active: boolean;
  } | null;
  readonly viewerAuthorized: boolean;
  readonly currentEpochId: string;
  readonly highestAssigned: number;
}

/** Per-grant delivery cursor mirrored from participantDeliveryCursor. */
export interface IParticipantDeliveryCursorPort {
  readParticipantDeliveryCursor(key: {
    readonly campaignId: string;
    readonly grantId: string;
    readonly participantId: string;
  }): IParticipantDeliveryCursor | null;
  recordParticipantAcknowledgement(
    request: IParticipantAckRequest,
    authorization: IParticipantAckAuthorization,
    nowIso: string,
  ): Promise<ParticipantAckResult>;
}

/**
 * Optional campaign-database probe bound by durable compose.
 *
 * DurableMatchStore always assigns the six branch methods, so
 * hasHistoryBranchStore is true even when the process never called
 * SQLiteService.initialize(). Callers that would open campaign tables
 * must ask this separately instead of treating method presence as
 * "the database is open."
 */
export interface IHistoryBranchStoreReadiness {
  isCapabilityDbAvailable(): boolean;
}

/**
 * Structural capability guard, matching hasPublicationOutbox: it checks
 * the methods EXIST and nothing else.
 */
export function hasHistoryBranchStore<T extends object>(
  store: T,
): store is T & IEventHistoryBranchPort {
  const candidate = store as Partial<IEventHistoryBranchPort>;
  return (
    typeof candidate.readBranch === 'function' &&
    typeof candidate.requireBranch === 'function' &&
    typeof candidate.readEffectiveHead === 'function' &&
    typeof candidate.requireEffectiveHead === 'function' &&
    typeof candidate.createBranch === 'function' &&
    typeof candidate.transitionBranchStatus === 'function'
  );
}

/**
 * True when the store exposes a branch port that can be used now.
 *
 * In-memory and journal stores have no probe: their tables already
 * live on the store. A durable compose that still needs the campaign
 * singleton answers false until that database is initialized (or the
 * caller supplied its own capabilityDb).
 */
export function isHistoryBranchStoreReady<T extends object>(store: T): boolean {
  const candidate = store as Partial<IEventHistoryBranchPort> &
    Partial<IHistoryBranchStoreReadiness>;
  if (typeof candidate.readBranch !== 'function') {
    return false;
  }
  if (typeof candidate.isCapabilityDbAvailable !== 'function') {
    return true;
  }
  return candidate.isCapabilityDbAvailable();
}

export function hasParticipantStore<T extends object>(
  store: T,
): store is T & ICampaignSessionParticipantPort {
  const candidate = store as Partial<ICampaignSessionParticipantPort>;
  return (
    typeof candidate.bindCampaignSessionParticipant === 'function' &&
    typeof candidate.activeCampaignSessionMembership === 'function' &&
    typeof candidate.isActiveCampaignGm === 'function' &&
    typeof candidate.campaignHasAnyActiveSeat === 'function' &&
    typeof candidate.isActiveCampaignSeat === 'function' &&
    typeof candidate.listActiveCampaignSessionParticipants === 'function' &&
    typeof candidate.revokeCampaignSessionParticipant === 'function' &&
    typeof candidate.isRevokedCampaignSessionParticipant === 'function'
  );
}

/**
 * True when the participant port can be queried now.
 * WHY: DurableMatchStore assigns the methods even before SQLiteService
 * is initialized; calling them then throws. No readiness probe means
 * the tables already live on the store (in-memory).
 */
export function isParticipantStoreReady<T extends object>(store: T): boolean {
  const candidate = store as Partial<ICampaignSessionParticipantPort> &
    Partial<IHistoryBranchStoreReadiness>;
  if (typeof candidate.activeCampaignSessionMembership !== 'function') {
    return false;
  }
  if (typeof candidate.isCapabilityDbAvailable !== 'function') {
    return true;
  }
  return candidate.isCapabilityDbAvailable();
}

export function hasDeliveryCursorStore<T extends object>(
  store: T,
): store is T & IParticipantDeliveryCursorPort {
  const candidate = store as Partial<IParticipantDeliveryCursorPort>;
  return (
    typeof candidate.readParticipantDeliveryCursor === 'function' &&
    typeof candidate.recordParticipantAcknowledgement === 'function'
  );
}
