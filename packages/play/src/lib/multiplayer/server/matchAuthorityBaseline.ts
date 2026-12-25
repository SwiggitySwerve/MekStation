/**
 * The match authority baseline and the retained-history digest
 * (adopt-combat-event-journal-authority task 1.3; design D4).
 *
 * The tuple D4 names — `(streamType, streamId, branchId, revision, digest,
 * effectiveGeneration)` — is what a rollback reader consults to decide
 * whether the legacy reader is still truthful for a match.
 *
 * A retained log that does not begin at the start of the stream is
 * recorded as a `legacy-baseline` with the first revision that survives.
 * The missing prefix is never filled in: that would put events into
 * history that nobody committed, and every later digest would agree with
 * a past that never happened.
 */

import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { sha256Sync } from '@/utils/events/hashUtils';

/** Where a baseline's history came from. */
export type MatchBaselineSource =
  /** The retained log begins at the start of the stream. */
  | 'retained-log'
  /** A prefix is missing; truth begins at `firstRetainedRevision`. */
  | 'legacy-baseline';

/** The immutable cutover fact for one match. */
export interface IMatchAuthorityBaseline {
  readonly streamType: 'match';
  readonly streamId: string;
  readonly branchId: string;
  readonly revision: number;
  readonly digest: string;
  readonly effectiveGeneration: number;
  readonly source: MatchBaselineSource;
  /** The lowest revision the retained log actually carries. */
  readonly firstRetainedRevision: number;
  readonly importedAt: string;
}

/**
 * The branch every imported match starts on. Named rather than inlined
 * so the sites that will one day carry a real branch id are findable.
 */
export const MATCH_BASELINE_BRANCH_ID = 'main';

/**
 * The generation an imported baseline starts at. It advances only when
 * a rewind supersedes history (sections 14-15 of the umbrella), which
 * does not exist yet — so every import is generation 1, and that is a
 * statement about today rather than a placeholder.
 */
export const MATCH_BASELINE_FIRST_GENERATION = 1;

/**
 * The two branch identities a match stream answers on while it has
 * never been rewound: the journal's genesis `root`, and the baseline
 * branch S1's mirror backfills a mirrored stream onto.
 *
 * Both name the SAME single line of history the match store holds —
 * `matchStoreBranchSegmentReader` reads that line under EITHER of these
 * two names, with the same events and the same digest chain, and refuses
 * every other branch id precisely because that store has only the one
 * line. So the set is the answer to "does this head mean a rewind
 * happened?", and it is declared here, beside the baseline id, so the
 * reader, the live admission consult and restart recovery cannot drift
 * on it.
 */
const LIVE_PATH_BRANCH_IDS: ReadonlySet<string> = new Set([
  MATCH_BASELINE_BRANCH_ID,
  ROOT_EVENT_BRANCH_ID,
]);

/** True when this branch id is an un-rewound stream's own identity. */
export function isLivePathBranchId(branchId: string): boolean {
  return LIVE_PATH_BRANCH_IDS.has(branchId);
}

/**
 * Digest of the retained facts.
 *
 * Over IDENTITY, not payload: revision plus event type. Two imports of
 * the same retained log must agree, and a payload whose serialisation
 * shifts between versions would otherwise make the same history digest
 * differently and look like tampering.
 */
export function digestRetainedMatchHistory(
  retained: readonly IGameEvent[],
): string {
  const material = retained.map((event) => ({
    sequence: sequenceOf(event),
    type: typeOf(event),
  }));
  return sha256Sync(canonicalizeJsonV1(material));
}

/**
 * An event's revision. Events carry `sequence`; anything without one
 * cannot be placed in the stream, and treating it as 0 would silently
 * claim it is the first event.
 */
function sequenceOf(event: IGameEvent): number {
  const sequence = (event as { sequence?: unknown }).sequence;
  if (typeof sequence !== 'number' || !Number.isInteger(sequence)) {
    throw new Error(
      'Cannot import a match baseline: a retained event has no integer sequence',
    );
  }
  return sequence;
}

function typeOf(event: IGameEvent): string {
  const type = (event as { type?: unknown }).type;
  return typeof type === 'string' ? type : '';
}
