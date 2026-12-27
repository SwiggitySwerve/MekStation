/**
 * The journal revision a committed batch must follow: from the effective
 * head in `enabled` mode, from the match store's log in `off` mode.
 *
 * It is read outside the append's transaction on purpose, so that a rewind in
 * between is refused there. The branch is chosen inside that transaction,
 * never carried out of this read.
 */

import type Database from 'better-sqlite3';

import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { getCombatJournalAuthorityMode } from '@/lib/multiplayer/server/matchJournalAuthority';

import { matchStreamRef } from './history/GmCombatRewindPreview';

/**
 * The revision a committed batch declares, and where it came from.
 *
 * The `kind` is not decoration: `store` means the number was derived
 * from the match log's next sequence, which stops describing a journal
 * revision the moment a rewind supersedes a tail — so a stream off the
 * live path may not be mirrored on it. `journal` means the head itself
 * answered, which is true of a rewound stream as much as any other.
 */
export type MatchCommitExpectedRevision =
  | { readonly kind: 'store'; readonly expectedRevision: number }
  | { readonly kind: 'journal'; readonly expectedRevision: number };

/**
 * The legacy answer: the match store's next sequence. It counts the live rows
 * and the journal head counts every revision ever committed, so the two are
 * the same number only while the stream has never been rewound;
 * `isLivePathBranchId` enforces that at the mirror boundary.
 */
export function storeExpectedRevision(
  nextMatchSequence: number,
): MatchCommitExpectedRevision {
  return {
    kind: 'store',
    expectedRevision: nextMatchSequence,
  };
}

/**
 * Resolve the revision a committed batch must be appended at.
 *
 * `nextMatchSequence` is required on both arms rather than only the
 * store one: at `off` it IS the answer, and a caller that
 * could not produce it has no business mirroring.
 */
export function resolveMatchCommitExpectedRevision(
  db: Database.Database,
  matchId: string,
  nextMatchSequence: number,
): MatchCommitExpectedRevision {
  if (getCombatJournalAuthorityMode() !== 'enabled') {
    return storeExpectedRevision(nextMatchSequence);
  }
  const head = readEffectiveStreamHead(
    db,
    new SQLiteEventHistoryBranchStore(db),
    matchStreamRef(matchId),
  );
  // The head's own revision, NOT a translation of the store's sequence:
  // on a rewound stream those two are the same number only while the
  // superseded tail and the candidate's base agree, and "only while"
  // is not an assumption this may make.
  return { kind: 'journal', expectedRevision: head.revision };
}
