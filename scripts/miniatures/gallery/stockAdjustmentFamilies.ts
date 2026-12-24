/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IStockAdjustmentInput } from './stockAdjustment';
import type { IArtistStock } from './stockPieces';

interface IStockAdjustmentFamily {
  readonly reference: string;
  readonly ids: readonly string[];
  readonly resolve: (
    input: IStockAdjustmentInput,
  ) => IArtistStock['hardware'] | undefined;
}

// All current families use the game table. Keep replay validation for
// incoming gallery records, including stale claims of a hand fit.
export const families: readonly IStockAdjustmentFamily[] = [];
