/**
 * What stores call a 'Mech's own gyro, cockpit and frames. New limits carry the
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

/** The names these limits carry, or the last load read for them. */
export const sparesOf = (limits: IUnitMaxState): IUnitSpares | undefined =>
  limits.newPrice?.spares ?? known.get(keyOf(limits));

export function rememberSpares(
  limits: IUnitMaxState,
  spares: IUnitSpares | undefined,
): void {
  if (spares && !limits.newPrice?.spares) known.set(keyOf(limits), spares);
}

/**
 * What a load writes over `saved`: `next`, whose names are only remembered
 * unless the save had them.
 */
export function withSparesAsSaved(
  saved: IUnitMaxState,
  next: IUnitMaxState,
): IUnitMaxState {
  if (!next.newPrice?.spares || saved.newPrice?.spares) return next;
  const { spares, ...newPrice } = next.newPrice;
  const limits = { ...next, newPrice };
  rememberSpares(limits, spares);
  return limits;
}
