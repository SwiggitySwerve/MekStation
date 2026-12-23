import type { IComponentDamageState } from '@/types/gameplay/GameSessionInterfaces';

import {
  type CombatLocation,
  getFrontCombatLocation,
  type ILocationDamage,
} from '@/types/gameplay';

import type {
  CriticalHitEvent,
  CriticalSlotManifest,
} from '../criticalHitResolution/types';
import type { ICriticalContext } from './types';

import { applyCriticalHitEffect } from '../criticalHitResolution/effects';

export interface ISideTorsoEngineLoss {
  readonly manifest: CriticalSlotManifest;
  readonly componentDamage: IComponentDamageState;
  /** One `critical_hit_resolved` per engine slot that went with the torso. */
  readonly events: readonly CriticalHitEvent[];
}

/**
 * The engine slots a unit loses with a side torso. MegaMek 48fcb2f64 marks
 * every critical slot of a destroyed location as hit (Entity.java:13892-13928)
 * and then counts the engine's hit slots over the three torsos
 * (TWDamageManager.java:1247-1264, Mek.java:6674-6678). A slot that a critical
 * hit already destroyed is counted there once, so it is skipped here. The
 * third lost slot destroys the unit (`resolveDamageDestruction`); one or two
 * add heat like any engine hit.
 *
 * Losing the slots queues no piloting check: MegaMek has none.
 */
export function loseSideTorsoEngineSlots(
  context: Pick<ICriticalContext, 'unitId' | 'manifest' | 'componentDamage'>,
  locationDamages: readonly ILocationDamage[],
): ISideTorsoEngineLoss {
  let { componentDamage, manifest } = context;
  const events: CriticalHitEvent[] = [];

  for (const damage of locationDamages) {
    // A hit that only passes through a torso lost earlier does no structure
    // damage there.
    if (!damage.destroyed || damage.structureDamage <= 0) continue;
    const location: CombatLocation = getFrontCombatLocation(damage.location);
    if (location !== 'left_torso' && location !== 'right_torso') continue;

    manifest = {
      ...manifest,
      [location]: (manifest[location] ?? []).map((slot) => {
        if (slot.componentType !== 'engine' || slot.destroyed) return slot;
        const hit = applyCriticalHitEffect(
          slot,
          context.unitId,
          location,
          componentDamage,
        );
        componentDamage = hit.updatedComponentDamage;
        events.push(
          ...hit.events.filter(({ type }) => type === 'critical_hit_resolved'),
        );
        return { ...slot, destroyed: true };
      }),
    };
  }

  return { componentDamage, events, manifest };
}
