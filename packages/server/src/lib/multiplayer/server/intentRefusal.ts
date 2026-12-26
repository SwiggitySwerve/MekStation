import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { ICommandRejectionAuditPort } from '@/lib/multiplayer/server/audit/CommandRejectionAudit';
import type { IAuthorizedViewer } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type { IIntent } from '@/types/multiplayer/Protocol';
/** Hosted intent refusal wording and server-only diagnostics.
 */
import type { IErrorCode, IServerMessage } from '@/types/multiplayer/Protocol';

import { REBUILD_RETRY_ACTION } from '@/lib/events/journal/EventHistoryCommandAdmission';
import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
import { isPrivateVote } from '@/lib/multiplayer/privateVote';
import { hidesInformation } from '@/lib/multiplayer/server/fogMatchAdmission';
import { nowIso, RETRY_COMMITTED_ORDER } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

export const INTENT_REFUSAL_REASONS = {
  BAD_ENVELOPE: 'Invalid message.',
  PROTOCOL_VIOLATION: 'Invalid protocol message.',
  INVALID_INTENT: 'That order is not possible now.',
  UNKNOWN_INTENT: 'Unsupported intent.',
  UNKNOWN_MATCH: 'Match is closed.',
  AUTH_REJECTED: 'Intent is not authorized.',
  STORE_FAILURE: 'Unable to save the command.',
  INTERNAL_ERROR: 'Unable to process the command.',
  MATCH_PAUSED: 'Match is paused.',
  RATE_LIMITED: 'Intent rate limit exceeded',
  DUPLICATE_INTENT: 'Intent id already accepted for this match',
  CAMPAIGN_NOT_CONVERGED: 'Campaign synchronization is pending.',
  PROJECTION_REBUILDING: REBUILD_RETRY_ACTION,
  CAMPAIGN_STALE_HEAD: EXPECTED_HEAD_RESYNC_ACTION,
  STALE_BRANCH: EXPECTED_HEAD_RESYNC_ACTION,
  GM_ONLY: 'gm-role-required',
  // Not a recovery action: a client refused over persisted history
  // corruption can take none until the authority repairs the tables.
  MATCH_QUARANTINED: 'history-integrity-blocked',
  MATCH_SETTLING: 'The computer is fighting this battle.',
  CAMPAIGN_SESSION_ENDED: 'The host ended this session.',
} as const satisfies Record<IErrorCode, string>;

/** Why nobody is let into a battle the server is settling. */
export const SETTLING_REFUSAL = {
  code: 'MATCH_SETTLING',
  reason: INTENT_REFUSAL_REASONS.MATCH_SETTLING,
} as const;

export type IntentRefusal = Extract<IServerMessage, { kind: 'Error' }>;

/**
 * A host can count even anonymous warnings. Pass the host context through
 * every command gate, including journal retries and publication. A bare id
 * is for transport errors and lobby callers that already checked the record.
 */
export interface IRefusalContext {
  readonly matchId: string;
  readonly session?: Pick<InteractiveSession, 'getSession'>;
}

function mayLog(source: IRefusalContext | string): boolean {
  return (
    typeof source === 'string' ||
    !hidesInformation(source.session?.getSession().config)
  );
}

/** The match already owns this command. Keep its receipt private and
 * distinguish pending publication from a request the store rejected. */
export function committedOrderPendingMessage(
  source: IRefusalContext,
  intentId: string,
  diagnostic: string,
  retryable: boolean,
  intent?: IIntent['intent'],
): IntentRefusal {
  const { matchId } = source;
  // On rejoin the host has a receipt without its original payload. It
  // cannot tell whether that command was a private vote.
  if (mayLog(source) && intent && !isPrivateVote(intent))
    logger.warn('[multiplayer] committed order awaiting publication', {
      matchId,
      intentId,
      diagnostic,
    });
  return {
    kind: 'Error',
    matchId,
    ts: nowIso(),
    code: 'STORE_FAILURE',
    intentId,
    ...(retryable
      ? {
          reason: 'Command saved. Waiting for the match to synchronize.',
          recoveryAction: RETRY_COMMITTED_ORDER,
        }
      : { reason: 'Command saved. Match history needs verification.' }),
  };
}

export const engineRefusal = (error: unknown): string =>
  error instanceof Error ? error.message : 'Engine rejected intent';

export function intentRefusalMessage(
  source: string | IRefusalContext,
  code: IErrorCode,
  diagnostic: string | undefined,
  command?: string | Partial<Pick<IIntent, 'intentId' | 'intent'>>,
): IntentRefusal {
  const matchId = typeof source === 'string' ? source : source.matchId;
  const intentId = typeof command === 'string' ? command : command?.intentId;
  if (
    diagnostic !== undefined &&
    mayLog(source) &&
    (typeof command !== 'object' ||
      (command.intent && !isPrivateVote(command.intent)))
  )
    logger.warn('[multiplayer] intent refused', {
      matchId,
      intentId,
      code,
      diagnostic,
    });
  return {
    kind: 'Error',
    matchId,
    ts: nowIso(),
    code,
    reason: INTENT_REFUSAL_REASONS[code],
    ...(code === 'STALE_BRANCH'
      ? { recoveryAction: EXPECTED_HEAD_RESYNC_ACTION }
      : {}),
    ...(intentId != null ? { intentId } : {}),
  };
}

/**
 * Terminal command refusal WITH its audit row, in that order.
 *
 * The row is appended before the Error frame is built or sent, so
 * a reader who can observe the refusal on the wire can already observe
 * the record of it - "append then reject" cannot quietly become
 * "reject then append". Recording is deliberately best-effort (see
 * `CommandRejectionAudit`'s NEVER FATAL law): the command is refused
 * either way, and a failed audit must not upgrade a clean refusal into
 * an internal error.
 */
export function rejectAuditedIntent(
  ctx: IRefusalContext & {
    readonly commandRejectionAudit?: ICommandRejectionAuditPort;
    readonly sendRefusal: (message: IServerMessage) => void;
  },
  envelope: IIntent,
  viewer: IAuthorizedViewer,
  code: Extract<IServerMessage, { kind: 'Error' }>['code'],
  reason: string,
  /** Words the sender may read in place of the general ones. */
  shown?: string,
): readonly IServerMessage[] {
  ctx.commandRejectionAudit?.recordCommandRejection({
    viewer,
    matchId: ctx.matchId,
    commandId: envelope.intentId ?? null,
    intent: envelope.intent,
    occurredAt: nowIso(),
  });
  const err = {
    ...intentRefusalMessage(ctx, code, reason, envelope),
    ...(shown === undefined ? {} : { reason: shown }),
  };
  ctx.sendRefusal(err);
  return [err];
}
