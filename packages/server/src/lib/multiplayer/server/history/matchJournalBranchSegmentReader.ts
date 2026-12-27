/**
 * A match's journal history, read as a branch segment (any branch).
 *
 * A rewind candidate is cut at the journal's own event, so it is verified
 * against the journal's stored events and digests, never rechained. Each
 * event's payload is the game event inside its `IMatchJournalEnvelope`; a
 * stored event without one is refused as `branch-integrity`.
 */

import type {
  IBranchEventView,
  IBranchSegmentReader,
} from '@/lib/events/journal/EventHistoryBranchResolver';
import type { IProjectableBranchEvent } from '@/lib/events/journal/EventHistoryCandidateVerification';
import type { IEventJournal } from '@/lib/events/journal/EventJournalContract';
import type { IMatchJournalEnvelope } from '@/lib/multiplayer/server/MatchStreamJournalMirror';

import { campaignBranchSegmentReader } from '@/lib/campaign/rebuild/campaignBranchSegmentReader';
import { EventHistoryBranchError } from '@/lib/events/journal/EventHistoryBranchContract';
import { isGameEvent } from '@/types/gameplay/GameSessionInterfaces';

/**
 * The fields of a journal event this reader carries across. Named
 * narrowly, not as the journal's row type: the history folder does not
 * expose stored journal rows (ViewerHistoryBoundary.test.ts).
 */
type JournalMatchEvent = IBranchEventView & {
  readonly eventType: string;
  readonly payload: IMatchJournalEnvelope;
};

/**
 * One stored journal event as a projectable branch event: identity,
 * revision and both digests exactly as stored, and the envelope's game
 * event as the payload. Throws `branch-integrity` when the envelope
 * carries no game event.
 */
function toProjectableMatchEvent(
  stored: JournalMatchEvent,
): IProjectableBranchEvent {
  const matchEvent: unknown = stored.payload?.matchEvent;
  if (!isGameEvent(matchEvent)) {
    throw new EventHistoryBranchError(
      'branch-integrity',
      `Journal event ${stored.eventId} carries no match event`,
    );
  }
  return {
    eventId: stored.eventId,
    branchId: stored.branchId,
    streamRevision: stored.streamRevision,
    eventVersion: stored.eventVersion,
    previousStreamEventDigest: stored.previousStreamEventDigest,
    eventDigest: stored.eventDigest,
    entityRefs: stored.entityRefs,
    eventType: stored.eventType,
    payload: matchEvent,
  };
}

/** A short branch answers fewer events; the resolver's count check refuses it. */
export function matchJournalBranchSegmentReader(
  journal: IEventJournal<IMatchJournalEnvelope>,
): IBranchSegmentReader<IProjectableBranchEvent> {
  const stored = campaignBranchSegmentReader(journal);
  return {
    read: async (stream, segment) =>
      (await stored.read(stream, segment)).map(toProjectableMatchEvent),
  };
}
