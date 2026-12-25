/**
 * True when an equipment line of a BLK file is a bomb bay. MiscType.java:12413-12419
 * registers only "Bomb Bay" (EquipmentTypeLookup.java:371), and the lookup ignores
 * case (EquipmentType.java:880). "Bombast Laser" and bomb weapons are not bays.
 */
export function isBombBayName(name: string): boolean {
  return name.toLowerCase() === 'bomb bay';
}
