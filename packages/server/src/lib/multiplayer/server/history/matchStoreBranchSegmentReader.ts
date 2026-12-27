/**
 * A match store's events (`mp_match_events`), read as a branch segment.
 *
 * Store sequences start at 0 and revision 0 means nothing has happened, so
 * `revision = sequence + 1`. Segments are `(fromRevision, throughRevision]`.
 * The digest chain is computed from the start of the stream and then sliced,
 * so a truncated read is a prefix of the full one.
 *
 * Both live-path branch ids (`LIVE_PATH_BRANCH_IDS`) give the same events,
 * stamped with the id the segment named, which `verifySegment` requires. Any
 * other branch id is refused: the store holds no events for it.
 */

import type { IBranchSegmentReader } from '@/lib/events/journal/EventHistoryBranchResolver';
import type { IProjectableBranchEvent } from '@/lib/events/journal/EventHistoryCandidateVerification';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { EventHistoryBranchError } from '@/lib/events/journal/EventHistoryBranchContract';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import {
  MATCH_BASELINE_BRANCH_ID,
  isLivePathBranchId,
} from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { sha256Sync } from '@/utils/events/hashUtils';

/** The revision a match event at this sequence occupies. */
export function revisionForMatchSequence(sequence: number): number {
  return sequence + 1;
}

/**
 * The sequence the next match event takes, given the highest LIVE
 * sequence the store holds (`null` when it holds none).
 *
 * The same off-by-one read from the other end. Every store calls this, so
 * the offset has one owner.
 */
export function nextMatchSequenceAfter(
  lastLiveSequence: number | null,
): number {
  return lastLiveSequence === null
    ? 0
    : revisionForMatchSequence(lastLiveSequence);
}

/** The narrow read this reader needs - `IMatchStore` satisfies it. */
export interface IMatchEventSource {
  getEvents(matchId: string, fromSeq?: number): Promise<readonly IGameEvent[]>;
}

/**
 * Digest one event against its predecessor.
 *
 * Chained rather than standalone so the digest carries POSITION as well
 * as content: two identical events at different points in a match are
 * different history, and a chain is what `verifySegment` checks. Field
 * order is `{ previous, event }` on purpose — a second helper that
 * hashed `{ event, previous }` would be a different chain, and every
 * checkpoint attested against this one would fail to verify.
 */
export function matchEventChainDigest(
  previous: string | null,
  event: IGameEvent,
): string {
  return sha256Sync(canonicalizeJsonV1({ previous, event }));
}

/**
 * Read match events as branch events.
 *
 * The whole stream is materialised and chained before the window is
 * applied, which is what makes a truncated read a prefix of the full one
 * rather than a re-derivation of it.
 */
export function matchStoreBranchSegmentReader(
  source: IMatchEventSource,
): IBranchSegmentReader<IProjectableBranchEvent> {
  return {
    read: async (stream, segment) => {
      if (!isLivePathBranchId(segment.branchId)) {
        // The match store keeps exactly one line of history, under its
        // two live-path names. Answering a candidate's name with that
        // line would be the same lie the journal reader refuses to tell.
        throw new EventHistoryBranchError(
          'unknown-branch',
          `A match store holds only the live path ('${ROOT_EVENT_BRANCH_ID}', '${MATCH_BASELINE_BRANCH_ID}'); '${segment.branchId}' has no events`,
        );
      }
      const events = [...(await source.getEvents(stream.streamId, 0))].sort(
        (left, right) => left.sequence - right.sequence,
      );
      const chained: IProjectableBranchEvent[] = [];
      let previous: string | null = null;
      for (const event of events) {
        const eventDigest = matchEventChainDigest(previous, event);
        chained.push({
          eventId: event.id,
          // Echoed, not canonicalised: `verifySegment` compares this
          // against the id the segment named.
          branchId: segment.branchId,
          streamRevision: revisionForMatchSequence(event.sequence),
          eventVersion: 1,
          previousStreamEventDigest: previous,
          eventDigest,
          entityRefs: [],
          eventType: String(event.type),
          // The whole game event rides as the payload: the viewer probe
          // fogs and field-projects the REAL event, not a summary of it.
          payload: event,
        });
        previous = eventDigest;
      }
      return chained.filter(
        (event) =>
          event.streamRevision > segment.fromRevision &&
          event.streamRevision <= segment.throughRevision,
      );
    },
  };
}
