/**
 * Anti-armor (Acid, AX) SRM and MML SRM rounds, followed by the bin that holds
 * them (MegaMek 48fcb2f64a1b, SRMAXHandler.java:54-61). They roll 2 lower on
 * the cluster table (TWRulesAmmo.java:106-108), a missile does 3 to armor the
 * acid eats (`specialArmor.ts`) and half as much again to a platoon
 * (TWDamageManager.java:3313-3336). Nothing else changes: AX rounds take no
 * Artemis or Narc guidance, and there is no critical modifier.
 */
import type { IAmmoSlotState } from '@/types/gameplay';

export const ANTI_ARMOR_CLUSTER_MODIFIER = -2;

/** What a missile does to armor the acid eats, or all that is left of it. */
export const ANTI_ARMOR_MISSILE_DAMAGE = 3;

export function isAntiArmorBin(
  bin: Pick<IAmmoSlotState, 'munition'> | undefined | null,
): boolean {
  return bin?.munition === 'anti-armor';
}

/**
 * Whether armor of this type takes the raised damage: ferro-fibrous (light and
 * heavy too, not the prototype), ferro-lamellor, reactive and reflective, and
 * the BAR 5 commercial armor of a 'Mech (TWDamageManager.java:2956-2961,
 * 3314-3319; Mek.java:6339-6341).
 */
export function antiArmorRaisesDamage(
  armorType: string | undefined,
  isMek = true,
): boolean {
  const name = armorType?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
  return (
    /^(?:clan|is)?(?:light|heavy)?ferrofibrous(?:clan|is)?$/.test(name) ||
    /ferrolamellor|reactive|reflective/.test(name) ||
    (isMek && name.includes('commercial'))
  );
}

/**
 * The points a hit of these rounds does to a platoon, before open ground
 * (TWDamageManager.java:3330-3331).
 */
export function antiArmorPlatoonPoints(points: number): number {
  return Math.ceil(points * 1.5);
}
