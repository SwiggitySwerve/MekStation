/**
 * The checkpoint-accelerated authority recovery port (umbrella task 15.3).
 * `AuthorityRecovery` holds the contract, the verdict and the reference path.
 *
 * `checkpointRecoveryPort` adds acceleration, and adds it WITHOUT a second
 * copy of the trust rules. It asks `BranchCheckpointCache.offer` (which
 * admits a row only through `selectRecoveryBase`, so the digest law and
 * the live-chain-digest binding both hold) and it checks the tail with the
 * shipped `evaluateReplayTailContinuity`. A row the live history cannot
 * attest is not an error - the offer simply is not made, an EARLIER
 * trusted base is offered instead, and failing that the reference path
 * runs. Only one thing blocks: a base that WAS admitted followed by a tail
 * that does not continue it. Folding that would project a history with a
 * hole in it.
 *
 * Two doors, one law: `ReplayEquivalenceHarness.recoverState` remains the
 * door for pipelines bound to a `ReplayProjector`, and this port is the
 * door for authorities whose reducer is not one yet - the campaign folds
 * with `applyCampaignEvent`, and no production projector binding exists
 * (`ReplayProjectorRegistry` says so in its own header). Both doors go
 * through the same two shipped kernels; a projector binding for the
 * campaign vocabulary is what would collapse them into one, and that
 * belongs to the campaign-journal work, not here. Concretely, the two
 * doors collapse when the campaign-journal cutover (task 5.7) registers a
 * `ReplayProjector` carrying the campaign authority's projector identity
 * and whose every decision applies `applyCampaignEvent` - at that point
 * this port's campaign binding is replaced by
 * `BranchCheckpointCache.recover`, and the fold seam below becomes dead
 * weight rather than a second path.
 *
 * @spec openspec/changes/harden-gm-two-player-campaign-sessions/specs/event-store/spec.md
 */

import type { AuthorityRecoveryPort } from '@/lib/events/checkpoints/AuthorityRecovery';

import {
  blockedRecovery,
  referenceRecoveryPort,
} from '@/lib/events/checkpoints/AuthorityRecovery';
import { evaluateReplayTailContinuity } from '@/lib/events/replay/ReplayCheckpointCompatibility';

import { BranchCheckpointCache } from './BranchCheckpointCache';

export type {
  IBranchCheckpointPipeline,
  IBranchHistoryReader,
} from './BranchCheckpointCache';
export { BranchCheckpointCache } from './BranchCheckpointCache';

import type {
  IBranchCheckpointPipeline,
  IBranchHistoryReader,
} from './BranchCheckpointCache';

/** What acceleration needs on top of the source. */
export interface IAuthorityRecoveryCacheBinding<TState> {
  readonly cache: BranchCheckpointCache;
  readonly pipeline: IBranchCheckpointPipeline;
  /** The authority head being rebuilt to. */
  readonly headRevision: number;
  readonly history: IBranchHistoryReader;
  /** The cached bytes, back into this authority's state. */
  parse(stateJson: string): TState;
}

/**
 * The accelerated path: resume from a cached prefix when one stands up.
 *
 * The offer decides admission (digest law, live chain digest, earlier
 * base); this only decides what to do with it. When there is no offer the
 * reference port runs - the SAME function, not a second copy of it - so
 * an authority with an empty, stale or corrupt cache behaves exactly as
 * an authority with no cache at all.
 */
export function checkpointRecoveryPort<TEvent, TState>(
  binding: IAuthorityRecoveryCacheBinding<TState>,
): AuthorityRecoveryPort<TEvent, TState> {
  const reference = referenceRecoveryPort<TEvent, TState>();
  return async (source) => {
    const offer = await binding.cache.offer(
      binding.pipeline,
      binding.headRevision,
      binding.history,
    );
    if (offer === null) return reference(source);

    const baseRevision = offer.metadata.revision;
    const tail = await source.read(baseRevision);
    const continuity = evaluateReplayTailContinuity(
      baseRevision,
      tail.map((event) => source.revisionOf(event)),
    );
    // A base that was ADMITTED and then handed a tail with a hole in it
    // is the one thing that must stop everything: folding it would
    // produce a state for a history that never happened. No fallback -
    // the reference path would hide a journal that is missing events.
    if (!continuity.contiguous) {
      return blockedRecovery('partial-history', [
        `revision ${continuity.expectedRevision} expected, found ${continuity.foundRevision}`,
      ]);
    }
    try {
      return Object.freeze({
        kind: 'recovered' as const,
        path: 'checkpoint-plus-tail' as const,
        state: source.fold(tail, binding.parse(offer.stateJson)),
        appliedRevisions: tail.length,
      });
    } catch (error) {
      return blockedRecovery('replay-failed', [
        error instanceof Error ? error.message : String(error),
      ]);
    }
  };
}
