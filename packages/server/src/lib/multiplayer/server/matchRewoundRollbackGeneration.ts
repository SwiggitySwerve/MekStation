/**
 * After a GM rewind, recovery supports the head's generation only if the
 * journal, the chain of rewinds and the match log agree; otherwise selection
 * blocks. This proves the generation only: revision and post-state digest are
 * still held to the command receipt by `selectMatchRollbackReader`. Reads only.
 */

import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { isLivePathBranchId } from '@/lib/multiplayer/server/matchAuthorityBaseline';

import type { ICapabilityDatabaseHandle } from './durableCapabilityPorts';

import {
  readActivatedRewindPath,
  sameStoredEvents,
} from './history/activatedRewindPath';
import { readMatchSupersessionChain } from './matchSupersessionChain';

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
    if (!sameStoredEvents(events, path.events))
      return unproven('the recovered session is not the effective path');
    if (!sameStoredEvents(await store.getEvents(matchId), path.events))
      return unproven('the match log is not the effective path');
    return { kind: 'proven', effectiveGeneration: path.effectiveGeneration };
  } catch (error) {
    return unproven(
      `a rewind fact is unreadable: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
