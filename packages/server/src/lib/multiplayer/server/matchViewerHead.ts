/**
 * Combat order preconditions in the requesting player's projection.
 */
import { createHash } from 'node:crypto';

import type { ViewerDeliveryCursors } from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import type { IIntent } from '@/types/multiplayer/Protocol';

import type { SentStream } from './fogStreamChanges';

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
  /**
   * Which stream of a match with hidden information the player gets. A tab
   * that was away while it changed must not go on from its old position.
   */
  stream?: SentStream,
): MatchViewerHead | undefined {
  const numbering = cursors.numberingMark();
  // Without a journal a stream needs a name only once all were numbered again.
  if (!journalEnabled && servedBranchId === null && numbering === undefined)
    return undefined;
  const streamGeneration = createHash('sha256')
    .update(
      JSON.stringify([
        'match-view-v1',
        matchId,
        playerId,
        servedBranchId,
        ...(stream === undefined ? [] : [stream]),
        ...(numbering === undefined ? [] : [numbering]),
      ]),
    )
    .digest('hex')
    .slice(0, 32);
  return { streamGeneration, deliveryCursor: cursors.issued(playerId) - 1 };
}
