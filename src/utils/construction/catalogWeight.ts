import type { EquipmentCatalogEntry } from './equipmentBV/types';

/** Older entries name a formula. Converted entries can carry only a marker. */
export function isVariableCatalogWeight(
  entry: Pick<EquipmentCatalogEntry, 'variableEquipmentId' | 'special'>,
): boolean {
  return (
    entry.variableEquipmentId !== undefined ||
    entry.special?.some(
      (marker) =>
        marker === 'Variable weight' ||
        marker.startsWith('Java variable weight:'),
    ) === true
  );
}
