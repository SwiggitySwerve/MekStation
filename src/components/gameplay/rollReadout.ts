/**
 * Attach a comparison only for a real, delivered roll and target. An event
 * redacted for the viewer may carry the outcome alone.
 */
export function rollMargin(roll: number, target: number): number | undefined {
  return Number.isFinite(roll) && roll > 0 && Number.isFinite(target)
    ? roll - target
    : undefined;
}

/** A compact roll on the map and in the matching shot line. */
export function shotRoll(roll: number, target?: number): string {
  if (target === undefined)
    return Number.isFinite(roll) && roll > 0 ? String(roll) : '';
  return rollMargin(roll, target) === undefined ? '' : `${roll} / ${target}+`;
}

/** Fog leaves the target out of a hidden attacker's shot: only the roll shows. */
export function rollComparison(roll: number, target?: number): string {
  if (target === undefined) {
    return Number.isFinite(roll) && roll > 0 ? ` (rolled ${roll})` : '';
  }
  return rollMargin(roll, target) !== undefined
    ? ` (rolled ${roll}, needed ${target}+)`
    : '';
}

/** The edge reading and map price describe the same projected shot.
 */
export function requiredRoll(target: number, open?: number): string {
  return open === undefined ? `${target}+` : `${open}+ → ${target}+`;
}
