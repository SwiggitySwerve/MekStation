/**
 * Has journal authority started for this match stream? Started means a stored
 * effective head in `event_history_effective_heads`, whatever the mode is now.
 */

import {
  hasHistoryBranchStore,
  isHistoryBranchStoreReady,
} from '@/lib/events/storeCapabilityPorts';

import { MATCH_STREAM_TYPE } from './MatchStreamJournalMirror';

/**
 * The head identity. `revision` and `digest` are absent: both recovery seeds
 * overwrite them from the command receipt and the refold.
 */
export interface IMatchJournalAuthorityStartedHead {
  readonly streamType: typeof MATCH_STREAM_TYPE;
  readonly streamId: string;
  readonly branchId: string;
  readonly effectiveGeneration: number;
}

export type MatchJournalAuthorityStartedOutcome =
  | {
      readonly kind: 'started';
      readonly head: IMatchJournalAuthorityStartedHead;
    }
  | { readonly kind: 'not-started' }
  | { readonly kind: 'unavailable' };

/**
 * A store with no branch port answers `not-started`: it has no journal. One
 * whose capability database is not open answers `unavailable`. A head naming a
 * non-effective branch is corruption and throws on purpose.
 */
export function deriveMatchJournalAuthorityStartedHead(
  store: object,
  matchId: string,
): MatchJournalAuthorityStartedOutcome {
  if (!hasHistoryBranchStore(store)) return { kind: 'not-started' };
  if (!isHistoryBranchStoreReady(store)) return { kind: 'unavailable' };
  const head = store.readEffectiveHead({
    streamType: MATCH_STREAM_TYPE,
    streamId: matchId,
  });
  if (head == null) return { kind: 'not-started' };
  return {
    kind: 'started',
    head: {
      streamType: MATCH_STREAM_TYPE,
      streamId: head.streamId,
      branchId: head.branchId,
      effectiveGeneration: head.effectiveGeneration,
    },
  };
}
