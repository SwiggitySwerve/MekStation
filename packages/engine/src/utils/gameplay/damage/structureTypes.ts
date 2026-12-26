/**
 * Internal structure that takes more or less than the damage that reaches it
 * (MegaMek 48fcb2f64 TWDamageManager.java:975-1100): composite loses twice the
 * damage, reinforced half of it, rounded up.
 */
export type AlteredStructure = 'composite' | 'reinforced';

/** The altered structure of each location; any other structure is left out. */
export type StructureTypeByLocation = Readonly<
  Partial<Record<string, AlteredStructure>>
>;

/** The points this damage takes from structure of the given type. */
export function structureLoss(
  type: AlteredStructure | undefined,
  damage: number,
): number {
  if (type === 'composite') return damage * 2;
  return type === 'reinforced' ? Math.ceil(damage / 2) : damage;
}

/** The damage a location of so many points can take before some goes on to the
 * next. MegaMek changes the rest back, which comes to the same (:1088-1096). */
export function structureReach(
  type: AlteredStructure | undefined,
  points: number,
): number {
  if (type === 'composite') return Math.ceil(points / 2);
  return type === 'reinforced' ? points * 2 : points;
}
