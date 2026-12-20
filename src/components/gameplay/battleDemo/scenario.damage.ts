/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import type { DemoLocation } from './scenario.cast';
import type { IDemoDamage } from './types';

/** Preserve first contact order and both layers. Never add the unused part of
 * a shot that destroyed the remaining center torso structure. */
export function damageByLocation(
  hits: readonly IDemoDamage[],
): readonly IDemoDamage[] {
  const totals = new Map<DemoLocation, IDemoDamage>();
  for (const hit of hits) {
    const previous = totals.get(hit.location);
    totals.set(
      hit.location,
      previous
        ? {
            location: hit.location,
            armor: previous.armor + hit.armor,
            internal: previous.internal + hit.internal,
          }
        : hit,
    );
  }
  return [...totals.values()];
}
