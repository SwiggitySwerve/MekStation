/** Construction leak scanners for delivered match data. Not a test file. */

/** Every `customUnitDefinition.id` anywhere in a delivered structure. */
export function snapshotIds(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(snapshotIds);
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  const snapshot = record.customUnitDefinition as { id?: string } | undefined;
  return [
    ...(snapshot?.id ? [snapshot.id] : []),
    ...Object.entries(record)
      .filter(([key]) => key !== 'customUnitDefinition')
      .flatMap(([, child]) => snapshotIds(child)),
  ];
}

/** Ids of the units in a delivered structure that carry `field`. */
export function unitFieldIds(
  value: unknown,
  field: 'weaponLocationById' | 'ammoConstruction' | 'criticalSlotManifest',
): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => unitFieldIds(item, field));
  }
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  const unitId = typeof record.id === 'string' ? record.id : undefined;
  const present =
    unitId !== undefined && record[field] !== undefined ? [unitId] : [];
  // A view names an own unit twice: in its roster and in its state.
  return [
    ...new Set([
      ...present,
      ...Object.entries(record)
        .filter(
          ([key]) =>
            key !== 'customUnitDefinition' &&
            key !== 'weaponLocationById' &&
            key !== 'ammoConstruction' &&
            key !== 'criticalSlotManifest',
        )
        .flatMap(([, child]) => unitFieldIds(child, field)),
    ]),
  ];
}
