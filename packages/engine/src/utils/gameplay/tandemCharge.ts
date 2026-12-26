/**
 * Tandem-charge SRMs, followed by the bin that holds them (MegaMek
 * 48fcb2f64a1b SRMTandemChargeHandler.java). Hardened and ferro-lamellor armor
 * take their full damage (`damage/specialArmor.ts`), and a hit that stays in
 * the armor of a 'Mech or vehicle still rolls for a critical at -2
 * (`armorPiercing.ts`). Unlike armor-piercing shells they are no harder to hit
 * with.
 */
import type { IAmmoSlotState } from '@/types/gameplay';

export function isTandemChargeBin(
  bin: Pick<IAmmoSlotState, 'munition'> | undefined | null,
): boolean {
  return bin?.munition === 'tandem-charge';
}

export const TANDEM_CHARGE_CRITICAL_MODIFIER = -2;

/** On 10 or more a missile kills the trooper it strikes, whatever his armor. */
export const TANDEM_CHARGE_KILL_ROLL = 10;
