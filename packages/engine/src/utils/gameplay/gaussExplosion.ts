/**
 * The damage a Gauss weapon does to its own unit when a critical destroys it,
 * or 0 for any other weapon (MegaMek 48fcb2f64a1b GaussWeapon.java:59,
 * ISGaussRifle.java:89, ISHGaussRifle.java:93, ISImpHGaussRifle.java:90,
 * ISLGaussRifle.java:88, ISMagshotGaussRifle.java:77, CLAPGaussRifle.java:78,
 * CLHAG20.java:76).
 */
export function gaussExplosionDamage(weaponName: string): number {
  const hag = /^HAG\/(\d+)/i.exec(weaponName);
  if (hag) return Number(hag[1]) / 2;
  if (/magshot|^AP Gauss/i.test(weaponName)) return 3;
  if (!/gauss/i.test(weaponName)) return 0;
  if (/improved heavy/i.test(weaponName)) return 30;
  if (/heavy/i.test(weaponName)) return 25;
  return /light/i.test(weaponName) ? 16 : 20;
}
