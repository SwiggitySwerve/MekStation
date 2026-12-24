import type { IVehicleMountedEquipment } from '@/types/unit/VehicleInterfaces';

export function getBooleanFromRawTags(
  rawTags: Record<string, string | string[]>,
  key: string,
): boolean {
  const normalizedKey = normalizeFeatureKey(key);
  const value =
    rawTags[key] ??
    Object.entries(rawTags).find(
      ([tagName]) => normalizeFeatureKey(tagName) === normalizedKey,
    )?.[1];
  if (Array.isArray(value)) {
    return value[0]?.toLowerCase() === 'true' || value[0] === '1';
  }
  return value?.toLowerCase() === 'true' || value === '1';
}

export function hasVehicleEquipmentFeature(
  equipment: readonly IVehicleMountedEquipment[],
  featureKey: string,
): boolean {
  const normalizedFeature = normalizeFeatureKey(featureKey);
  return equipment.some((item) =>
    normalizeFeatureKey(item.name).includes(normalizedFeature),
  );
}

/**
 * BLK `extra_seats`, combat vehicles (BLKTankFile.java:135-137, MegaMek
 * 48fcb2f64). BLKFile.java:1302-1304 writes it for a VTOL too and TestTank
 * charges it there, so VTOL files are read the same way, although BLKVTOLFile
 * skips it. A count that is no whole number is a source error.
 */
export function readExtraCrewSeats(
  rawTags: Record<string, string | string[]>,
  errors: string[],
): { extraCrewSeats?: number } {
  const value = rawTags.extra_seats;
  if (value === undefined) return {};
  const text = String(Array.isArray(value) ? value[0] : value).trim();
  if (!/^\d+$/.test(text)) {
    errors.push(`Invalid <extra_seats> block: ${text}`);
    return {};
  }
  return Number(text) > 0 ? { extraCrewSeats: Number(text) } : {};
}

function normalizeFeatureKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}
