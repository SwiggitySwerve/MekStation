/**
 * Batch Outcome & Result Types — Quick Resolve Monte Carlo
 *
 * Shapes consumed by:
 *   - `QuickResolveService.runBatch` (producer)
 *   - `aggregateBatchOutcomes` (reducer)
 *   - `useQuickResolve` hook + downstream UI (Sub-Branch B's
 *     `QuickSimResultPanel` etc.)
 *
 * @spec openspec/changes/add-quick-resolve-monte-carlo/specs/after-combat-report/spec.md
 */

import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

export type {
  IBatchResult,
  IBatchSideFrequency,
  IBatchTurnCount,
  IBatchWinProbability,
} from '@/types/simulation/QuickResolveResultTypes';

/**
 * Outcome of a single Monte Carlo run inside a batch.
 *
 * Either `report` or `error` is populated, never both. `durationMs`
 * captures how long that run took so callers can profile slow seeds.
 */
export interface IBatchOutcome {
  /** 0-based ordinal of this run within the batch. */
  readonly runIndex: number;
  /** Seed used for this specific run = `baseSeed + runIndex`. */
  readonly seed: number;
  /** Wall-clock duration in milliseconds. */
  readonly durationMs: number;
  /** Per-run post-battle report (omitted when the run errored). */
  readonly report?: IPostBattleReport;
  /** Error message captured if `runToCompletion` threw. */
  readonly error?: string;
}
