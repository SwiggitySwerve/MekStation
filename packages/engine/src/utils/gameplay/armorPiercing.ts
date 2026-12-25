/**
 * Armor-piercing autocannon rounds, followed by the bin that holds them
 * (MegaMek 48fcb2f64a1b). They are one harder to hit with
 * (TWRulesAmmo.java:77-88), and a hit that stays in the armor still rolls for
 * a critical (ACAPHandler.java:176, TWDamageManager.java:714-721,3163-3186).
 * Hardened and Ferro-Lamellor armor take their full damage (`specialArmor.ts`).
 * Aircraft get the +1 but no critical: MegaMek's aircraft damage never deals
 * one (`damageAero`, TWDamageManager.java:1364-1660). Tandem-charge missiles
 * share the critical roll (`tandemCharge.ts`).
 */
import type { IAmmoSlotState, ILocationDamage } from '@/types/gameplay';

import type { ArmorTypeByLocation } from './damage/specialArmor';

import { findAvailableAmmoBin } from './ammoTracking/state';
import {
  isTandemChargeBin,
  TANDEM_CHARGE_CRITICAL_MODIFIER,
} from './tandemCharge';

/** What one hit did to the location it struck. */
type IStruckLocation = Pick<ILocationDamage, 'armorDamage'> &
  Partial<
    Pick<ILocationDamage, 'structureDamage' | 'transferredDamage' | 'destroyed'>
  > & { readonly location: string };

export function isArmorPiercingBin(
  bin: Pick<IAmmoSlotState, 'munition'> | undefined | null,
): boolean {
  return bin?.munition === 'armor-piercing';
}

/**
 * Whether the bin this weapon would draw from now holds armor-piercing rounds:
 * one owner for the to-hit of a battle and of the computer's estimate.
 */
export function firesArmorPiercing(
  ammoState: Readonly<Record<string, IAmmoSlotState>> | undefined,
  weapon: { readonly id: string; readonly name?: string },
): boolean {
  // The bin it draws from is one of these, so most units need no search.
  if (!ammoState || !Object.values(ammoState).some(isArmorPiercingBin))
    return false;
  return isArmorPiercingBin(
    findAvailableAmmoBin(ammoState, weapon.name ?? weapon.id, weapon.id),
  );
}

/** By the gun's calibre (TWRulesAmmo.java:50-67). */
const CALIBRE_MODIFIER: Readonly<Record<string, number>> = {
  '2': -4,
  '5': -3,
  '10': -2,
  '20': -1,
};

/**
 * The modifier of the critical roll these rounds add on the location `hit`, or
 * undefined when they add none: other rounds, a hit that reached the structure
 * or that armor reduced to nothing, and hardened, Ferro-Lamellor or reactive
 * armor (TWRulesArmor.java:66-71). Reflective armor adds 2 and impact
 * resistant armor 1 (TWDamageManager.java:3164-3171).
 */
export function armorPiercingCriticalModifier(
  bin: Pick<IAmmoSlotState, 'weaponType' | 'munition'> | undefined | null,
  hit: IStruckLocation | undefined,
  armorTypeByLocation: ArmorTypeByLocation | undefined,
): number | undefined {
  const tandem = isTandemChargeBin(bin);
  if (!bin || !(tandem || isArmorPiercingBin(bin))) return undefined;
  if (!hit || hit.destroyed || hit.armorDamage <= 0) return undefined;
  if (hit.structureDamage || hit.transferredDamage) return undefined;
  const armor = (armorTypeByLocation?.[hit.location] ?? '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (/hardened|ferrolamellor|reactive/.test(armor)) return undefined;
  const modifier = tandem
    ? TANDEM_CHARGE_CRITICAL_MODIFIER
    : (CALIBRE_MODIFIER[/\d+/.exec(bin.weaponType)?.[0] ?? ''] ?? 0);
  if (armor.includes('reflective')) return modifier + 2;
  return armor.includes('impactresistant') ? modifier + 1 : modifier;
}
