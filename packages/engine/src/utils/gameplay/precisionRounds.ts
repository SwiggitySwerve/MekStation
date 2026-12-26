/**
 * Precision autocannon rounds, followed by the bin that holds them. They take
 * up to 2 off what the target's movement adds, jumping, skidding and sprinting
 * included, and are ordinary rounds otherwise (MegaMek 48fcb2f64a1b
 * ComputeTargetToHitMods.java:266-273).
 */
import type { IAmmoSlotState, IToHitModifierDetail } from '@/types/gameplay';

import { drawsMunition } from './ammoTracking/state';

const MOST_RELIEF = 2;

/**
 * Whether the bin this weapon would draw from now holds precision rounds: one
 * owner for the to-hit of a battle and of the computer's estimate.
 */
export function firesPrecision(
  ammoState: Readonly<Record<string, IAmmoSlotState>> | undefined,
  weapon: { readonly id: string; readonly name?: string },
): boolean {
  return drawsMunition(ammoState, weapon, 'precision');
}

/** What the round takes off the lines of the target's movement, if anything. */
export function precisionModifier(
  movement: readonly (Pick<IToHitModifierDetail, 'value'> | null)[],
): IToHitModifierDetail | null {
  const added = movement.reduce((sum, line) => sum + (line?.value ?? 0), 0);
  const relief = Math.min(MOST_RELIEF, added);
  if (relief <= 0) return null;
  return {
    name: 'Precision Ammunition',
    value: -relief,
    source: 'equipment',
    description: `Precision round against a moving target: -${relief}`,
  };
}
