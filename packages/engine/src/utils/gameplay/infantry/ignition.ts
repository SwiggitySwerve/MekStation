/**
 * What lights a fire of the arms of small units. MegaMek 48fcb2f64a1b flags
 * nearly all of them F_NO_FIRES, class by class under common/weapons/infantry
 * and common/weapons/battleArmor, so the list here is of those without it.
 * Numbers: WeaponType.java:898-917.
 */
import type { ISmallUnitWeaponFacts } from '@/types/gameplay/SmallUnitWeaponTypes';

const BEAMS = /^(er )?medium laser|^(small|medium) pulse laser|support ppc/i;
const SHELLS =
  /^mortar|^grenade launcher \((micro|heavy)\)|^machine gun \((light|heavy)\)|taser|pop-up mine/i;

/**
 * The 2d6 number, 0 for one that always lights, or undefined for none. A field
 * gun is an ordinary weapon and has no entry here.
 */
export function smallArmIgnition(
  facts: Pick<ISmallUnitWeaponFacts, 'damagePerTrooper'>,
  name: string,
): number | undefined {
  if (/incendiary|inferno|plasma/i.test(name)) return 0;
  if (/flamer/i.test(name)) return 4;
  if (/firedrake/i.test(name)) return 6;
  // Every other weapon of a trooper on foot starts no fires.
  if (facts.damagePerTrooper !== undefined) return undefined;
  if (BEAMS.test(name)) return 7;
  return SHELLS.test(name) ? 9 : undefined;
}
