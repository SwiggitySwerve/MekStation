import { itemAt } from '@/utils/indexed';

/**
 * Drop the trailing `-<mountIndex>` a mount id adds to a catalog weapon id
 * (`lrm-20-2` becomes `lrm-20`).
 */
export function weaponTypeFromMountId(weaponId: string): string {
  const match = weaponId.match(/^(.+)-(\d+)$/);
  return match ? itemAt(match, 1) : weaponId;
}

/**
 * The text that says what kind of weapon a mount is: its catalog name. The one
 * owner for every check that asks "is this a Streak, an LB-X, an LRM 10?".
 *
 * A battle's mount id starts with the id of the unit, and a variant is often
 * named after a weapon, so a Medium Laser on a Hunter (LRM10) has `lrm10` in
 * its id. The id is read only for a mount that carries no name.
 */
export function weaponTypeText(
  weaponId: string,
  weaponName: string | undefined,
): string {
  return weaponName?.trim() ? weaponName : weaponTypeFromMountId(weaponId);
}
