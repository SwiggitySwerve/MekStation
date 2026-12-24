import type { CombatLocation } from '@/types/gameplay';

/** Damage from any source can break the spikes of the location it reaches. */
import { entryAt } from '@/utils/indexed';

import type {
  CriticalHitEvent,
  CriticalSlotManifest,
} from '../criticalHitResolution/types';
import type { D6Roller } from '../diceTypes';

import { workingSpikeSlots } from '../physicalAttacks/spikes';

export const SPIKES_BROKEN = 'Spikes broke';

/**
 * For each damaged location that has working spikes and survives, roll 2d6: on
 * 9 or more its spikes are destroyed (TWRulesPhysical.java:178-199). Rolls no
 * dice elsewhere, and returns nothing when nothing broke.
 */
export function breakSpikes(
  unitId: string,
  manifest: CriticalSlotManifest,
  damaged: readonly {
    readonly location: CombatLocation;
    readonly damage: number;
    readonly destroyed: boolean;
  }[],
  d6Roller: D6Roller,
):
  | { manifest: CriticalSlotManifest; events: readonly CriticalHitEvent[] }
  | undefined {
  let next = manifest;
  const events: CriticalHitEvent[] = [];
  for (const hit of damaged) {
    const location = hit.location.replace(/_rear$/, '');
    const slots = workingSpikeSlots(next, location);
    if (hit.damage <= 0 || hit.destroyed || slots.length === 0) continue;
    if (d6Roller() + d6Roller() < 9) continue;
    next = {
      ...next,
      [location]: entryAt(next, location).map((slot) =>
        slots.includes(slot) ? { ...slot, destroyed: true } : slot,
      ),
    };
    for (const slot of slots) {
      events.push({
        type: 'critical_hit_resolved',
        payload: {
          unitId,
          location,
          slotIndex: slot.slotIndex,
          componentType: slot.componentType,
          componentName: slot.componentName,
          effect: SPIKES_BROKEN,
          destroyed: true,
        },
      });
    }
  }
  return events.length > 0 ? { manifest: next, events } : undefined;
}
