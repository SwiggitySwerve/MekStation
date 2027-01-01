/**
 * CampaignGrantJoin handler.
 *
 * Verifies the grant token first, refuses campaign/grant/participant
 * mismatches without extra store reads, then starts the per-grant
 * delivery session. Lives beside handleCampaignJoin; it does not
 * replace the room-code guest path.
 */

import type { Database } from 'better-sqlite3';

import type { CampaignGrantNullCursorBackfill } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { ICampaignGrantLiveSource } from '@/lib/campaign/delivery/campaignGrantChannelSession';
import type { IProjectCampaignStreamDeps } from '@/lib/campaign/delivery/projectCampaignStreamForGrant';
import type {
  ICampaignClientMessage,
  IErrorCode,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import {
  grantCampaignMismatchFrame,
  grantChannelUnavailableFrame,
  grantIdMismatchFrame,
  grantParticipantMismatchFrame,
  grantTokenFailureFrame,
} from '@/lib/campaign/delivery/campaignGrantChannelAuth';
import { startCampaignGrantChannelSession } from '@/lib/campaign/delivery/campaignGrantChannelSession';
import { verifyCampaignGrantToken } from '@/lib/campaign/grants/campaignGrantToken';
import { mintVerifiedPrincipal } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

import type { ICampaignHostRegistryEntry } from './CampaignHostRegistry';
import type { IBoundGrantSession } from './handleCampaignGrantAck';

export interface ICampaignGrantChannelDeps {
  readonly projectDeps: IProjectCampaignStreamDeps;
  readonly nowMs: () => number;
  readonly nowIso: () => string;
  /**
   * Optional. Defaults to full-stream so existing joins keep the
   * task-3.3 backfill. Pass snapshot-plus-tail to opt a socket into
   * scoped snapshot hydration.
   */
  readonly nullCursorBackfill?: CampaignGrantNullCursorBackfill;
  /**
   * Where acknowledgements are stored. Optional so a test harness can
   * wire projection only; without it acknowledgements are dropped.
   */
  readonly database?: () => Database;
}

export interface IHandleCampaignGrantJoinDeps {
  readonly envelope: Extract<
    ICampaignClientMessage,
    { kind: 'CampaignGrantJoin' }
  >;
  readonly entry: ICampaignHostRegistryEntry;
  readonly matchId: string;
  readonly verifiedPlayerId: string;
  readonly cleanupFns: Set<() => void>;
  readonly grantChannel: ICampaignGrantChannelDeps | null | undefined;
  readonly liveSource: ICampaignGrantLiveSource;
  readonly send: (message: IServerMessage) => void;
  readonly closeTyped: (code: IErrorCode, reason: string) => void;
  /** A later join or a disconnect can supersede token verification. */
  readonly isCurrent?: () => boolean;
  readonly membershipRevoked?: () => boolean;
  /** Records what this socket proved, for later acknowledgements. */
  readonly onBound?: (grantId: string, session: IBoundGrantSession) => void;
}

/**
 * Authenticates a grant join and starts cursor-resumable delivery.
 * Token verification runs before any projection.
 */
export async function handleCampaignGrantJoin(
  deps: IHandleCampaignGrantJoinDeps,
): Promise<void> {
  const refuse = (frame: {
    readonly code: IErrorCode;
    readonly reason: string;
  }): void => deps.closeTyped(frame.code, frame.reason);
  if (deps.grantChannel == null) return refuse(grantChannelUnavailableFrame());

  const verified = await verifyCampaignGrantToken(
    deps.envelope.token,
    deps.grantChannel.projectDeps.grantStore,
    deps.grantChannel.nowMs(),
  );
  if (deps.isCurrent && !deps.isCurrent()) return;
  if (!verified.ok) return refuse(grantTokenFailureFrame(verified.reason));

  const grant = verified.grant;
  if (deps.envelope.campaignId !== grant.campaignId)
    return refuse(grantCampaignMismatchFrame());
  if (deps.envelope.grantId !== grant.grantId)
    return refuse(grantIdMismatchFrame());
  if (deps.envelope.campaignId !== deps.entry.campaignId)
    return refuse(grantCampaignMismatchFrame());
  if (deps.verifiedPlayerId !== grant.participantId)
    return refuse(grantParticipantMismatchFrame());

  await startCampaignGrantChannelSession(
    {
      socketSend: deps.send,
      closeTyped: deps.closeTyped,
      matchId: deps.matchId,
      campaignId: grant.campaignId,
      grantId: grant.grantId,
      principal: mintVerifiedPrincipal(grant.participantId),
      projectDeps: deps.grantChannel.projectDeps,
      liveSource: deps.liveSource,
      cleanupFns: deps.cleanupFns,
      nowIso: deps.grantChannel.nowIso,
      membershipRevoked: deps.membershipRevoked,
      onSession:
        deps.grantChannel.database && deps.onBound
          ? (delivery) =>
              deps.onBound?.(grant.grantId, {
                campaignId: grant.campaignId,
                participantId: grant.participantId,
                delivery,
              })
          : undefined,
      nullCursorBackfill: deps.grantChannel.nullCursorBackfill ?? 'full-stream',
    },
    // A null cursor says the replica holds nothing, whatever it once
    // acknowledged: it can only store a stream that starts at item 1.
    deps.envelope.cursor,
  );
}
