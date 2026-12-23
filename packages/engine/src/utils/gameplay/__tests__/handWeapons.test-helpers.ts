import type { CriticalSlotManifest } from '../criticalHitResolution';

/** Arm slots holding these weapons, one slot each, in both arms. */
export function handWeapons(...names: readonly string[]): CriticalSlotManifest {
  const slots = names.map((componentName, slotIndex) => ({
    slotIndex,
    componentName,
    componentType: 'equipment' as const,
    destroyed: false,
  }));
  return { right_arm: slots, left_arm: slots };
}
