/**
 * A campaign branch segment, read from the branch the segment names.
 *
 * A candidate has its own events and its own head. Answering a candidate
 * segment with root rows would let `materializeBranchPath` accept a path whose
 * suffix never happened - or refuse a path that did, depending on
 * which root revisions happened to overlap the window.
 *
 * Choosing which segment to ask for is the resolver's job. This
 * reader only answers the branch it was pointed at.
 */

import type { IBranchSegmentReader } from '@/lib/events/journal/EventHistoryBranchResolver';
import type {
  IEventJournal,
  IStoredEvent,
} from '@/lib/events/journal/EventJournalContract';

import { EVENT_JOURNAL_MAX_PAGE_SIZE } from '@/lib/events/journal/EventJournalContract';

export function campaignBranchSegmentReader<TPayload>(
  journal: IEventJournal<TPayload>,
): IBranchSegmentReader<IStoredEvent<TPayload>> {
  return {
    read: async (stream, segment) => {
      const collected: IStoredEvent<TPayload>[] = [];
      let after = segment.fromRevision;
      while (after < segment.throughRevision) {
        const page = await journal.readStream({
          streamType: stream.streamType,
          streamId: stream.streamId,
          branchId: segment.branchId,
          afterRevision: after,
          limit: Math.min(
            EVENT_JOURNAL_MAX_PAGE_SIZE,
            segment.throughRevision - after,
          ),
        });
        const last = page[page.length - 1];
        if (!last) break;
        collected.push(...page);
        after = last.streamRevision;
      }
      return collected;
    },
  };
}
