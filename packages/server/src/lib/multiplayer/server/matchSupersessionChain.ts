/**
 * Whether a rewound match stream's supersession facts explain its effective
 * head, generation by generation (add-authoritative-history-branches,
 * "Branch Rollback Preserves the Effective Head and Generation"). The one
 * owner of that rule: restart recovery's generation proof
 * (`proveRewoundEffectiveGeneration`) and the copy inspection
 * (`proveHostedRewind`) both ask it.
 *
 * The chain holds when, sorted by prior generation:
 *
 * - the first fact replaces a live-path branch at the live path's first
 *   generation;
 * - each fact steps the generation by one and replaces the branch the
 *   previous fact installed;
 * - each replacement branch was created on the branch it replaced;
 * - the last fact installs the effective head's branch and generation, and
 *   that branch is effective.
 *
 * Reads only. A store read may throw; callers decide what that means.
 *
 * @spec openspec/changes/add-authoritative-history-branches/specs/event-store/spec.md
 */

import type { IEventHistorySupersession } from '@/lib/events/journal/EventHistoryBranchContract';
import type { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';

import {
  isLivePathBranchId,
  MATCH_BASELINE_FIRST_GENERATION,
} from '@/lib/multiplayer/server/matchAuthorityBaseline';

import { matchStreamRef } from './history/GmCombatRewindPreview';

export type MatchSupersessionChain =
  | {
      readonly kind: 'chained';
      /** The facts in generation order, the live root's first. */
      readonly facts: readonly IEventHistorySupersession[];
    }
  | { readonly kind: 'gap'; readonly reason: string };

const gap = (reason: string): MatchSupersessionChain => ({
  kind: 'gap',
  reason,
});

/** Reads the match stream's supersessions and checks them against `head`. */
export function readMatchSupersessionChain(
  branches: SQLiteEventHistoryBranchStore,
  matchId: string,
  head: { readonly branchId: string; readonly effectiveGeneration: number },
): MatchSupersessionChain {
  const stream = matchStreamRef(matchId);
  const facts = [...branches.readSupersessions(stream)].sort(
    (a, b) => a.priorGeneration - b.priorGeneration,
  );
  let generation = MATCH_BASELINE_FIRST_GENERATION;
  let branchId: string | null = null;
  for (const fact of facts) {
    if (
      fact.priorGeneration !== generation ||
      fact.replacementGeneration !== generation + 1
    )
      return gap(
        `supersession ${fact.priorGeneration}->${fact.replacementGeneration} does not follow generation ${generation}`,
      );
    if (
      branchId === null
        ? !isLivePathBranchId(fact.supersededBranchId)
        : fact.supersededBranchId !== branchId
    )
      return gap(
        `supersession to generation ${fact.replacementGeneration} replaces '${fact.supersededBranchId}', not the effective line`,
      );
    if (
      branches.readBranch(stream, fact.replacementBranchId)?.parentBranchId !==
      fact.supersededBranchId
    )
      return gap(
        `branch '${fact.replacementBranchId}' was not created on '${fact.supersededBranchId}'`,
      );
    generation = fact.replacementGeneration;
    branchId = fact.replacementBranchId;
  }
  if (branchId !== head.branchId || generation !== head.effectiveGeneration)
    return gap(
      `the supersessions end at '${branchId ?? 'none'}' generation ${generation}, not the effective head`,
    );
  if (branches.readBranch(stream, head.branchId)?.status !== 'effective')
    return gap(`branch '${head.branchId}' is not effective`);
  return { kind: 'chained', facts };
}
