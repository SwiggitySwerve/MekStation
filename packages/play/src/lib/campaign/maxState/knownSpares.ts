/**
 * What stores call a 'Mech's own gyro, cockpit, frames and armor. New limits carry the
 * names. Limits saved before that are not changed: each load reads the names
 * from the design again and keeps them here, in memory only. A unit whose names
 * are not known is repaired with points and parts as before.
 */
import type {
  IUnitMaxState,
  IUnitSpares,
} from '@/types/campaign/UnitCombatState';

const known = new Map<string, IUnitSpares>();

// By content, because a co-op refresh reads the same limits as new objects.
const keyOf = (limits: IUnitMaxState): string => JSON.stringify(limits);

/** Names were saved without that of the armor at first. */
const isWhole = (spares: IUnitSpares | undefined): boolean =>
  spares?.armor !== undefined;

/** The names these limits carry, or the last load read for them. */
export function sparesOf(limits: IUnitMaxState): IUnitSpares | undefined {
  const saved = limits.newPrice?.spares;
  return isWhole(saved) ? saved : (known.get(keyOf(limits)) ?? saved);
}

/** Whether a load has to read the names from the design. */
export const lacksSpares = (limits: IUnitMaxState): boolean =>
  !isWhole(limits.newPrice?.spares) && !known.has(keyOf(limits));

export function rememberSpares(
  limits: IUnitMaxState,
  spares: IUnitSpares | undefined,
): void {
  if (spares && !isWhole(limits.newPrice?.spares))
    known.set(keyOf(limits), spares);
}

/**
 * What a load writes over `saved`: `next`, whose names are only remembered
 * unless the save had them.
 */
export function withSparesAsSaved(
  saved: IUnitMaxState,
  next: IUnitMaxState,
): IUnitMaxState {
  const had = saved.newPrice?.spares;
  if (!next.newPrice?.spares || isWhole(had)) return next;
  const { spares, ...newPrice } = next.newPrice;
  const limits = {
    ...next,
    newPrice: { ...newPrice, ...(had && { spares: had }) },
  };
  rememberSpares(limits, spares);
  return limits;
}
