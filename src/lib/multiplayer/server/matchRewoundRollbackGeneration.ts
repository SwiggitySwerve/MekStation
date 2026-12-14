/**
 * The effective generation restart recovery may read for a rewound match
 * stream, re-derived from recorded evidence rather than taken from the
 * stored head (add-authoritative-history-branches, "Branch Rollback
 * Preserves the Effective Head and Generation").
 *
 * A committed GM rewind raises the stream's effective generation and moves
 * its head off the live path. Restart recovery folds that head from the
 * journal (`tryFoldActivatedRewindBranch`). This reader supports the
 * head's generation only when all of these hold, read from the campaign
 * handle the store binds:
 *
 * - the activated path resolves and verifies from the journal, and names
 *   the same effective branch and generation as the started head;
 * - the supersession facts account for every generation step from the live
 *   path's first generation to the head (`readMatchSupersessionChain`, the
 *   one owner of that chain rule);
 * - the recovered session's events and the match store's live log both
 *   equal that path, event for event.
 *
 * Otherwise the head's generation stays unsupported and selection blocks.
 * This decides the generation only: the head's revision and post-state
 * digest are still held to the command receipt by
 * `selectMatchRollbackReader`, unchanged. Reads only.
 *
 * @spec openspec/changes/add-authoritative-history-branches/specs/event-store/spec.md
 */

import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';

import type { ICapabilityDatabaseHandle } from './durableCapabilityPorts';
import type { IMatchStore } from './IMatchStore';

import { isLivePathBranchId } from './matchAuthorityBaseline';
import { readMatchSupersessionChain } from './matchSupersessionChain';
import { readActivatedRewindPath } from './ServerMatchHostRewindRebuild';

export type RewoundGenerationProof =
  | { readonly kind: 'proven'; readonly effectiveGeneration: number }
  | { readonly kind: 'unproven'; readonly reason: string };

const unproven = (reason: string): RewoundGenerationProof => ({
  kind: 'unproven',
  reason,
});

function hasCapabilityDatabase(
  store: IMatchStore,
): store is IMatchStore & ICapabilityDatabaseHandle {
  return (
    typeof (store as Partial<ICapabilityDatabaseHandle>).capabilityDatabase ===
    'function'
  );
}

/** As stored: a JSON round trip, then the journal's canonical form. */
const canonicalEvent = (event: IGameEvent): string =>
  canonicalizeJsonV1(JSON.parse(JSON.stringify(event)) as unknown);

function sameEvents(
  left: readonly IGameEvent[],
  right: readonly IGameEvent[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (event, at) => canonicalEvent(event) === canonicalEvent(right[at]),
    )
  );
}

/**
 * Proves the generation of a started head off the live path. `events` is
 * the recovered session's log. Never throws: an unreadable fact is a
 * reason, and the caller keeps the generation unsupported.
 */
export async function proveRewoundEffectiveGeneration(
  matchId: string,
  store: IMatchStore,
  head: { readonly branchId: string; readonly effectiveGeneration: number },
  events: readonly IGameEvent[],
): Promise<RewoundGenerationProof> {
  if (isLivePathBranchId(head.branchId))
    return unproven('the head is on the live path');
  if (!hasCapabilityDatabase(store))
    return unproven('the store binds no campaign journal');
  try {
    const db = store.capabilityDatabase();
    const path = await readActivatedRewindPath(db, matchId);
    if (path === null) return unproven('the journal holds no rewound head');
    if (
      path.branchId !== head.branchId ||
      path.effectiveGeneration !== head.effectiveGeneration
    )
      return unproven('the journal head is not the started head');
    const chain = readMatchSupersessionChain(
      new SQLiteEventHistoryBranchStore(db),
      matchId,
      path,
    );
    if (chain.kind === 'gap') return unproven(chain.reason);
    if (!sameEvents(events, path.events))
      return unproven('the recovered session is not the effective path');
    if (!sameEvents(await store.getEvents(matchId), path.events))
      return unproven('the match log is not the effective path');
    return { kind: 'proven', effectiveGeneration: path.effectiveGeneration };
  } catch (error) {
    return unproven(
      `a rewind fact is unreadable: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
