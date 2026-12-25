/**
 * The refusals and the result of a combat rewind, as the client reads
 * them. The server's preview and commit produce them.
 */

import type { IAffectedArtifact } from '@/lib/events/journal/EventHistoryArtifactTypes';
import type { IActiveBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';
import type { GamePhase } from '@/types/gameplay/GameSessionInterfaces';

/** One point a battle can go back to: the end of a whole order. */
export interface IGmRewindPoint {
  /** The last event the battle would keep. */
  readonly revision: number;
  /** Where the order that ends here began. */
  readonly orderFirstRevision: number;
  /** The turn and phase the battle resumes in. */
  readonly turn: number;
  readonly phase: GamePhase;
}

/**
 * Every way a preview can be refused. A closed set, so a caller can
 * branch on it and a surface can phrase each one for the GM.
 */
export type GmCombatRewindPreviewRefusal =
  /** The caller is not the owning GM (from the shared authority rule). */
  | 'gm-role-required'
  | 'actor-mismatch'
  | 'state-not-owned'
  /** The request carried replacement events; this rewind truncates only. */
  | 'replacement-events-unsupported'
  /** Another correction holds the lease; the history is moving. */
  | 'PROJECTION_REBUILDING'
  /** The campaign already took delivery, or the match is over. */
  | 'campaign-receipt-delivered'
  | 'match-completed'
  /** The branch machinery has no effective head for this match at all. */
  | 'no-authoritative-history'
  /**
   * The match runs with fog of war, whose projection depends on engine
   * state a preview caller does not hold. Emitted by the ROUTE, never by
   * this module - the module cannot see the match config. In the union
   * anyway so callers branch on ONE closed vocabulary, the same way
   * `actor-mismatch` is named here but unproducible by this caller.
   */
  | 'fog-preview-unsupported'
  /** The head the GM named is not the one the authority holds. */
  | 'STALE_BRANCH'
  | 'STALE_REVISION'
  | 'STALE_GENERATION'
  /** The target sits outside the branch it would truncate. */
  | 'rewind-target-above-head'
  | 'rewind-target-below-branch-base'
  /** The target would keep only part of an order. */
  | 'rewind-target-inside-order';

export type GmCombatRewindPreviewResult =
  | {
      readonly kind: 'preview';
      readonly matchId: string;
      readonly targetRevision: number;
      /** The head the truncation would replace. */
      readonly priorHead: IActiveBranchHead;
      readonly changedViewerIds: readonly string[];
      readonly entries: readonly IAffectedArtifact[];
    }
  | {
      readonly kind: 'refused';
      readonly reason: GmCombatRewindPreviewRefusal;
      readonly detail: string;
    };

export const GM_COMBAT_REWIND_COMMIT_REFUSALS = [
  'gm-role-required',
  'actor-mismatch',
  'state-not-owned',
  'replacement-events-unsupported',
  'PROJECTION_REBUILDING',
  'campaign-receipt-delivered',
  'match-completed',
  'no-authoritative-history',
  'fog-preview-unsupported',
  'STALE_BRANCH',
  'STALE_REVISION',
  'STALE_GENERATION',
  'rewind-target-above-head',
  'rewind-target-below-branch-base',
  'rewind-target-inside-order',
  'candidate-verification-failed',
  'generation-exhausted',
  'correction-lease-held',
] as const satisfies readonly (
  | GmCombatRewindPreviewRefusal
  | 'candidate-verification-failed'
  | 'generation-exhausted'
  | 'correction-lease-held'
)[];

export type GmCombatRewindCommitRefusal =
  (typeof GM_COMBAT_REWIND_COMMIT_REFUSALS)[number];

export type GmCombatRewindCommitResult =
  | {
      readonly kind: 'committed';
      readonly matchId: string;
      readonly activatedBranchId: string;
      readonly priorBranchId: string;
      readonly effectiveGeneration: number;
      readonly invalidations: readonly IAffectedArtifact[];
      /**
       * Set only by the commit route (M-H4): the rewind is committed, but
       * the live host still serves the superseded session. It retries on
       * its next command or join; a restart folds the branch on boot.
       */
      readonly rebuildPending?: true;
    }
  | {
      readonly kind: 'refused';
      readonly reason: GmCombatRewindCommitRefusal;
      readonly detail: string;
    };
