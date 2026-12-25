import { isAMSMount } from '@/utils/gameplay/amsEligibility';
import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';

/**
 * Why nobody aims this weapon at a unit: an anti-missile system answers
 * missiles by itself, artillery is fired at a hex (`HexAttackDialog.tsx`).
 * `label` is for a badge.
 */
export function unaimedMount(
  weaponId: string,
  weaponName: string,
): { readonly reason: string; readonly label: string } | undefined {
  if (isAMSMount(weaponId, weaponName))
    return { reason: 'Fires automatically', label: 'Fires Automatically' };
  if (artilleryWeapon(weaponId, weaponName))
    return { reason: 'Shoots at a hex', label: 'Shoots at a Hex' };
  return undefined;
}
