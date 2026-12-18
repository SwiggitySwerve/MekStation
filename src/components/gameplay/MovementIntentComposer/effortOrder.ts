/**
 * Natural effort order for the compact effort stops: ground modes from least
 * to most effort, then Jump. Presentation order only; it never changes which
 * modes are legal or their figures.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import { MovementType } from '@/types/gameplay';

export const EFFORT_ORDER: readonly MovementType[] = [
  MovementType.Stationary,
  MovementType.Walk,
  MovementType.Run,
  MovementType.Evade,
  MovementType.Sprint,
  MovementType.Jump,
];

/** A sorted copy; the input array is left as the selector produced it. */
export function sortBudgetsByEffort<T extends { readonly mode: MovementType }>(
  budgets: readonly T[],
): T[] {
  return [...budgets].sort(
    (a, b) => EFFORT_ORDER.indexOf(a.mode) - EFFORT_ORDER.indexOf(b.mode),
  );
}
