/**
 * The ranged half of Overhead Arms: a standing 'Mech's arm weapons judge the
 * terrain in a line of sight from one level higher. The quirk never gives a
 * line of sight that is not there from the normal height.
 * MegaMek 48fcb2f64 ComputeToHit.java:1040-1077.
 */
import type { IUnitGameState } from '@/types/gameplay';

import type { ILOSResult } from './lineOfSight.types';

const ARM_LOCATIONS: ReadonlySet<string> = new Set([
  'leftarm',
  'rightarm',
  'la',
  'ra',
]);

/** `sight` as the weapon in `location` sees it; `raised` traces a level up. */
export function overheadArmsSight(
  attacker: Pick<IUnitGameState, 'unitQuirks' | 'prone'> | undefined,
  location: string | undefined,
  sight: ILOSResult,
  raised: () => ILOSResult,
): ILOSResult {
  const arm = location?.toLowerCase().replace(/[^a-z]/g, '');
  if (
    !attacker?.unitQuirks?.includes('overhead_arms') ||
    attacker.prone === true ||
    !sight.hasLOS ||
    !ARM_LOCATIONS.has(arm ?? '')
  ) {
    return sight;
  }
  const higher = raised();
  return higher.hasLOS ? higher : sight;
}
