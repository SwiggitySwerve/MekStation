/**
 * The one rule for a retractable blade breaking, read by the battle session and
 * the simulator.
 */
import type {
  CriticalHitEvent,
  CriticalSlotManifest,
} from '../criticalHitResolution/types';
import type { D6Roller } from '../diceTypes';

import {
  carriedWeaponLimb,
  slotKey,
  weaponLocationOfLimb,
} from './carriedWeapons';
import { type PhysicalAttackLimb, type PhysicalAttackType } from './types';

/**
 * After a blade blow lands, roll 2d6: on 10 or more the blade is destroyed
 * (TWRulesPhysical.java:121-123, TWGameManager.java:12605-12612). One slot is
 * marked, which disables the whole blade (Entity.java:14632-14651). Rolls no
 * dice for any other attack, a miss or a unit without the blade's slots.
 */
export function rollRetractableBladeBreak(options: {
  readonly attackType: PhysicalAttackType;
  readonly hit: boolean;
  readonly unitId: string;
  readonly manifest: CriticalSlotManifest | undefined;
  readonly limb: PhysicalAttackLimb | undefined;
  readonly d6Roller: D6Roller;
}): CriticalHitEvent | undefined {
  const { attackType, hit, manifest, d6Roller } = options;
  if (!hit || attackType !== 'retractable-blade') return undefined;
  const location = weaponLocationOfLimb(
    options.limb ?? carriedWeaponLimb(manifest, attackType),
  );
  const slot = manifest?.[location ?? '']?.find(
    (entry) =>
      !entry.destroyed && slotKey(entry.componentName) === 'retractableblade',
  );
  if (!location || !slot || d6Roller() + d6Roller() < 10) return undefined;
  return {
    type: 'critical_hit_resolved',
    payload: {
      unitId: options.unitId,
      location,
      slotIndex: slot.slotIndex,
      componentType: slot.componentType,
      componentName: slot.componentName,
      effect: 'Retractable blade broke',
      destroyed: true,
    },
  };
}
