import { InternalStructureType } from '@/types/construction/InternalStructureType';

/** Refused on any other 'Mech: TestMek.java:1095-1102 (MegaMek 48fcb2f64). */
const INDUSTRIAL_ONLY: ReadonlySet<string> = new Set([
  'environmental-sealing-mech',
]);

/** MegaMekLab's picker also offers it to no other 'Mech, but a design that
 * carries it is legal: MekUtil.java:1337 (MegaMekLab 62bf193). */
const OFFERED_TO_INDUSTRIAL_ONLY: ReadonlySet<string> = new Set([
  ...INDUSTRIAL_ONLY,
  'cargo-container-10-tons',
]);

/** Whether a 'Mech with this structure breaks the rules by carrying the item. */
export const needsIndustrialMech = (
  equipmentId: string,
  structureType: string | undefined,
): boolean =>
  INDUSTRIAL_ONLY.has(equipmentId) &&
  structureType !== InternalStructureType.INDUSTRIAL;

/** Whether the customizer may add the item to a 'Mech with this structure. */
export const mayAddToFrame = (
  equipmentId: string,
  structureType: string | undefined,
): boolean =>
  !OFFERED_TO_INDUSTRIAL_ONLY.has(equipmentId) ||
  structureType === InternalStructureType.INDUSTRIAL;
