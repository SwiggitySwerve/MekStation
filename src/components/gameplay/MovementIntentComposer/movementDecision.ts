/**
 * The board action and composer both project the very next decision from the
 * same validated budgets. Only the composer can actually lock an order.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import type { IBudgetOption, MovementType } from '@/types/gameplay';
/** The next decision the compact row is waiting on. */
export type ComposerNextStep =
  | 'plot-or-stay'
  | 'choose-mode'
  | 'lock-in'
  | 'recompose';

interface IMovementBudgets {
  /** An explicit choice, or the only legal mode for preview purposes.
   * A forced preview is never consent to commit. */
  readonly preview: IBudgetOption | undefined;
  readonly affordableBudgets: readonly IBudgetOption[];
  readonly selected: IBudgetOption | undefined;
}

export function movementBudgets(
  budgets: readonly IBudgetOption[],
  pending: MovementType | null | undefined,
): IMovementBudgets {
  const affordableBudgets = budgets.filter((b) => b.affordable);
  const selected = affordableBudgets.find((b) => b.mode === pending);
  return {
    affordableBudgets,
    selected,
    preview:
      selected ??
      (affordableBudgets.length === 1 ? affordableBudgets[0] : undefined),
  };
}

interface IMovementDecision extends IMovementBudgets {
  readonly effectivePendingMode: MovementType | null;
  readonly stationaryLockIn: boolean;
  readonly overEveryBudget: boolean;
  readonly nextStep: ComposerNextStep;
  /** Before selection, offer a review of the options. Then show the picked mode's risk. */
  readonly rollCount: number;
}

export function movementDecision(
  itemCount: number,
  budgets: readonly IBudgetOption[],
  pending: MovementType | null | undefined,
): IMovementDecision {
  const projected = movementBudgets(budgets, pending);
  const { affordableBudgets, selected } = projected;
  const stationaryLockIn = itemCount === 0;
  const overEveryBudget = !stationaryLockIn && affordableBudgets.length === 0;
  const nextStep: ComposerNextStep = overEveryBudget
    ? 'recompose'
    : stationaryLockIn
      ? 'plot-or-stay'
      : selected
        ? 'lock-in'
        : 'choose-mode';
  return {
    ...projected,
    effectivePendingMode: selected?.mode ?? null,
    stationaryLockIn,
    overEveryBudget,
    nextStep,
    rollCount: stationaryLockIn
      ? 0
      : selected
        ? (selected.checks?.length ?? 0)
        : affordableBudgets.reduce(
            (sum, budget) => sum + (budget.checks?.length ?? 0),
            0,
          ),
  };
}
