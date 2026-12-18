/**
 * Attach a comparison only for a real, delivered roll and target. An event
 * redacted for the viewer may carry the outcome alone.
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 */
export function rollMargin(roll: number, target: number): number | undefined {
  return Number.isFinite(roll) && roll > 0 && Number.isFinite(target)
    ? roll - target
    : undefined;
}

export function rollComparison(roll: number, target: number): string {
  return rollMargin(roll, target) !== undefined
    ? ` (rolled ${roll}, needed ${target}+)`
    : '';
}

/** The edge reading and map price describe the same projected shot.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
export function requiredRoll(target: number, open?: number): string {
  return open === undefined ? `${target}+` : `${open}+ → ${target}+`;
}
