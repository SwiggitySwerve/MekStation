import { isAMSMount } from '@/utils/gameplay/amsEligibility';
import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';
import { isMicroBombRack } from '@/utils/gameplay/battlearmor/microBombs';

/**
 * Why nobody aims this weapon at a unit: an anti-missile system answers
 * missiles by itself, artillery and the bombs of a squad go for a hex
 * (`HexAttackDialog.tsx`).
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
  if (isMicroBombRack(weaponId, weaponName))
    return {
      reason: 'Drops a bomb on its own hex',
      label: 'Drops on Its Own Hex',
    };
  return undefined;
}
