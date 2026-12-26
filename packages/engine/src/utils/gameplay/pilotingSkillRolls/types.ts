/**
 * Piloting Skill Rolls (PSR) - Shared Types
 * Type definitions for PSR results, modifiers, and triggers.
 */

import type { IPendingPSR } from '@/types/gameplay/GameSessionInterfaces';

// PR E (`structure-psr-reason-as-discriminated-code`): the `PSRTrigger`
// enum was moved to `packages/engine/src/types/gameplay/PSRTriggerCodes.ts` so
// `GameSessionInterfaces.ts` can reference it for the new
// `IPSRTriggeredPayload.reasonCode` / `IPSRResolvedPayload.reasonCode` /
// `IUnitFellPayload.reasonCode` fields without forming a cycle. Re-exported
// here for backward-compat with existing callers (factories,
// `resolution.ts`, tests) that import from `./types`.
import { PSRTrigger } from '@/types/gameplay/PSRTriggerCodes';

export { PSRTrigger };

/**
 * Result of a single PSR resolution.
 */
export interface IPSRResult {
  /** The pending PSR that was resolved */
  readonly psr: IPendingPSR;
  /** Target number (piloting skill + all modifiers) */
  readonly targetNumber: number;
  /** The 2d6 roll result */
  readonly roll: number;
  /** Individual dice */
  readonly dice: readonly number[];
  /** Whether the PSR passed (roll >= targetNumber) */
  readonly passed: boolean;
  /** Breakdown of all modifiers applied */
  readonly modifiers: readonly IPSRModifier[];
}

/**
 * A single modifier applied to a PSR.
 */
export interface IPSRModifier {
  readonly name: string;
  readonly value: number;
  readonly source: string;
}

/**
 * Result of resolving all pending PSRs for a unit.
 */
export interface IPSRBatchResult {
  /** Individual PSR results (only those actually rolled) */
  readonly results: readonly IPSRResult[];
  /** Whether any PSR failed (unit falls) */
  readonly unitFell: boolean;
  /** Whether any PSR failed by making the unit stuck instead of fallen */
  readonly unitStuck?: boolean;
  /** First failed PSR result, when a failure stopped the batch */
  readonly failedResult?: IPSRResult;
  /** PSRs that were cleared without rolling (due to first-failure-clears rule) */
  readonly clearedPSRs: readonly IPendingPSR[];
}
