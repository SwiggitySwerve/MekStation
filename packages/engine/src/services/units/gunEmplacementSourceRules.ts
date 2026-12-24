/**
 * Source facts of a gun emplacement BLK file, shared by the importer and the
 * catalog converter (MegaMek 48fcb2f64 BLKGunEmplacementFile.java:46-70).
 */

/** The one equipment block; MegaMek ignores its case (BuildingBlock.java:148,773-779). */
export const GUN_EMPLACEMENT_EQUIPMENT_BLOCK = 'Guns Equipment';

/** The catalog location of every mount (GunEmplacement.java:81-87). */
export const GUN_EMPLACEMENT_LOCATION = 'GUNS' as const;

/**
 * A turret unless the file states a `turret` value other than 1
 * (BLKGunEmplacementFile.java:55-59).
 */
export function hasGunTurret(stated: number | undefined): boolean {
  return stated === undefined || stated === 1;
}

/**
 * The first equipment block MegaMek does not load for an emplacement. Its
 * contents would be lost, so both readers refuse the file.
 */
export function unreadGunEmplacementBlock(
  blockNames: Iterable<string>,
): string | undefined {
  const read = GUN_EMPLACEMENT_EQUIPMENT_BLOCK.toLowerCase();
  return Array.from(blockNames).find(
    (name) => / equipment$/i.test(name) && name.toLowerCase() !== read,
  );
}
