/**
 * The board action and composer both project the very next decision from the
 * same validated budgets. Only the composer can actually lock an order.
 */
import type {
  IBudgetOption,
  IMovementIntentState,
  IUnitGameState,
  MovementType,
} from '@/types/gameplay';

import { draftRefusal } from '@/lib/battle-session/planning/movementIntent';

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

/** Which drafted order cannot go with the drafted route, and the way out. */
export function draftRefusalText(
  intent: IMovementIntentState,
  unit: IUnitGameState | null | undefined,
): string | null {
  const refusal = draftRefusal(intent, unit ?? undefined);
  return refusal && `${refusal}. Remove the route or the order.`;
}

interface IMovementDecision extends IMovementBudgets {
  readonly effectivePendingMode: MovementType | null;
  readonly stationaryLockIn: boolean;
  readonly overEveryBudget: boolean;
  readonly nextStep: ComposerNextStep;
  /** Before selection, offer a review of the options. Then show the picked mode's risk. */
  readonly rollCount: number;
  /** Why the draft must be changed, when an order and the route clash. */
  readonly refusal: string | null;
}

export function movementDecision(
  itemCount: number,
  budgets: readonly IBudgetOption[],
  pending: MovementType | null | undefined,
  refusal: string | null = null,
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
    refusal: overEveryBudget ? refusal : null,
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
