/**
 * Identity and admission for human combat orders.
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import { createHash } from 'node:crypto';

import type { IMatchCommandReceipt } from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';

import type { IServerMatchHostIntentContext } from './ServerMatchHostIntent';

import { withoutUndefinedProperties } from './MatchStreamJournalMirror';

type IntentAdmission =
  | { readonly kind: 'fresh'; readonly intentFingerprint?: string }
  | { readonly kind: 'committed'; readonly receipt: IMatchCommandReceipt }
  | {
      readonly kind: 'refused';
      readonly code: 'STALE_BRANCH' | 'INVALID_INTENT' | 'DUPLICATE_INTENT';
      readonly diagnostic: string;
    };

/** Keep server-generated command names available for future operations.
 * Human retries with an existing receipt have already been checked. */
const serverCommandPrefix =
  /^(?:create|match-cmd|evt|legacy-import|campaign-intent|campaign-outcome|campaign-mission-launched):/;

/** Stable across retransmissions. The socket, timestamp and delivery
 * position can change. The actor, immutable history and work cannot. */
function requestFingerprint(
  host: IServerMatchHostIntentContext,
  envelope: IIntent,
): string {
  const material = withoutUndefinedProperties({
    matchId: host.matchId,
    branchId: host.servedBranchId,
    playerId: envelope.playerId,
    intentId: envelope.intentId,
    intent: envelope.intent,
  });
  return createHash('sha256')
    .update(canonicalizeJsonV1(material))
    .digest('hex');
}

/**
 * Check the generation before consulting a receipt. Check a receipt before
 * the revision or phase, since committing the order can advance both.
 * A stored event fingerprint proves what happened, not what was requested.
 */
export async function admitMatchIntent(
  host: IServerMatchHostIntentContext,
  envelope: IIntent,
): Promise<IntentAdmission> {
  const head = host.viewerHead;
  const expected = envelope.expectedHead;
  const stale = {
    kind: 'refused',
    code: 'STALE_BRANCH',
    diagnostic: 'stale-viewer-head',
  } as const;
  if (head?.streamGeneration !== expected?.streamGeneration) return stale;

  const id = envelope.intentId;
  if (id === undefined) {
    return head === undefined
      ? { kind: 'fresh' }
      : {
          kind: 'refused',
          code: 'INVALID_INTENT',
          diagnostic: 'missing-command-id',
        };
  }
  const intentFingerprint = requestFingerprint(host, envelope);
  const prior = await host.store.getCommandReceipt?.(host.matchId, id);
  if (prior != null) {
    if (
      prior.matchId !== host.matchId ||
      prior.commandId !== id ||
      prior.actorId !== envelope.playerId ||
      (prior.intentFingerprint !== undefined &&
        prior.intentFingerprint !== intentFingerprint)
    ) {
      return {
        kind: 'refused',
        code: 'INVALID_INTENT',
        diagnostic: 'intent-identity-conflict',
      };
    }
    if (!host.journalAuthority?.enabled) {
      return {
        kind: 'refused',
        code: 'DUPLICATE_INTENT',
        diagnostic: 'intent-id-already-accepted',
      };
    }
    return { kind: 'committed', receipt: prior };
  }
  if (
    head?.deliveryCursor !== expected?.deliveryCursor ||
    (await host.store.hasSupersededCommand?.(host.matchId, id))
  )
    return stale;
  if (
    host.journalAuthority?.enabled &&
    (serverCommandPrefix.test(id) ||
      host.store.journalCommandIdTaken?.(host.matchId, id))
  ) {
    return {
      kind: 'refused',
      code: 'INVALID_INTENT',
      diagnostic: 'intent-identity-conflict',
    };
  }
  return { kind: 'fresh', intentFingerprint };
}
