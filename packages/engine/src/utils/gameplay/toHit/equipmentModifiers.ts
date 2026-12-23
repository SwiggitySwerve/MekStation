import { IToHitModifierDetail } from '@/types/gameplay';
import { isDirectFireBVWeapon } from '@/utils/construction/battleValueWeapons';

/**
 * Whether a targeting computer helps a shot (MegaMek 48fcb2f64a1b
 * ComputeAttackerToHitMods.java:341-346): a direct-fire weapon that is no
 * Taser, and not a Hyper-Assault Gauss rifle firing flak at a flyer. The
 * weapon is known by its name; "direct fire" is the catalog weapon's own flag,
 * the one the computer's mass is built from. A shot with no weapon gets
 * nothing. LB-X cluster, flak and Silver Bullet rounds, which Java also
 * excludes, have no ammunition mode in this game.
 */
export function targetingComputerAidsShot(
  weaponName: string | undefined,
  targetAirborne: boolean | undefined,
): boolean {
  if (!weaponName) return false;
  // Clan mounts are named after the weapon with a "(Clan)" suffix.
  const name = weaponName.replace(/ \(Clan\)$/i, '');
  if (targetAirborne === true && /^hag|hyper[- ]assault/i.test(name)) {
    return false;
  }
  return isDirectFireBVWeapon(name) && !/taser|arrow iv/i.test(name);
}

/** The -1 of a targeting computer that helps this shot. */
export function calculateTargetingComputerModifier(
  hasTargetingComputer: boolean,
): IToHitModifierDetail | null {
  if (!hasTargetingComputer) {
    return null;
  }

  return {
    name: 'Targeting Computer',
    value: -1,
    source: 'equipment',
    description: 'Targeting computer: -1',
  };
}
