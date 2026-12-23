/**
 * The damage a gun does to its own unit when a critical destroys it, or 0 for
 * one that does not explode (MegaMek 48fcb2f64a1b GaussWeapon.java:59,
 * ISGaussRifle.java:89, ISHGaussRifle.java:93, ISImpHGaussRifle.java:90,
 * ISLGaussRifle.java:88, ISMagshotGaussRifle.java:77, CLAPGaussRifle.java:78,
 * CLHAG20.java:76, CLImprovedHeavyLaserLarge.java:79, Medium and Small beside
 * it, ISRISCHyperLaser.java:90, TSEMPWeapon.java:71, ISMekTaser.java:86).
 * Guns that explode only in some state, a jammed Rotary AC or a Hyper-Velocity
 * AC with rounds left (EquipmentType.java:470-501), are left out.
 */
export function weaponExplosionDamage(weaponName: string): number {
  const hag = /^HAG\/(\d+)/i.exec(weaponName);
  if (hag) return Number(hag[1]) / 2;
  if (/tsemp|risc hyper laser/i.test(weaponName)) return 10;
  if (/mech taser/i.test(weaponName)) return 6;
  if (/improved heavy .*laser/i.test(weaponName)) {
    if (/large/i.test(weaponName)) return 8;
    return /medium/i.test(weaponName) ? 5 : 3;
  }
  if (/magshot|^AP Gauss/i.test(weaponName)) return 3;
  if (!/gauss/i.test(weaponName)) return 0;
  if (/improved heavy/i.test(weaponName)) return 30;
  if (/heavy/i.test(weaponName)) return 25;
  return /light/i.test(weaponName) ? 16 : 20;
}
