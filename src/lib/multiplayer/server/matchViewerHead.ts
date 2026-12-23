/**
 * Combat order preconditions in the requesting player's projection.
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import { createHash } from 'node:crypto';

import type { ViewerDeliveryCursors } from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import type { IIntent } from '@/types/multiplayer/Protocol';

export type MatchViewerHead = NonNullable<IIntent['expectedHead']>;

/**
 * The immutable branch id survives restart. Root has one identity whether
 * the store calls it main or root. Scope the marker to this match and seat
 * without disclosing a branch id, authority sequence or hidden event count.
 * This is a concurrency token. Membership is checked independently.
 */
export function matchViewerHead(
  matchId: string,
  playerId: string,
  servedBranchId: string | null,
  journalEnabled: boolean,
  cursors: ViewerDeliveryCursors,
): MatchViewerHead | undefined {
  if (!journalEnabled && servedBranchId === null) return undefined;
  const streamGeneration = createHash('sha256')
    .update(
      JSON.stringify(['match-view-v1', matchId, playerId, servedBranchId]),
    )
    .digest('hex')
    .slice(0, 32);
  return { streamGeneration, deliveryCursor: cursors.issued(playerId) - 1 };
}
