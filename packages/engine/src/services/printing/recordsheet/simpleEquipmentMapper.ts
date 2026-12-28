import type { IRecordSheetEquipment } from '@/types/printing';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { isSavedAmmoBin } from '@/utils/construction/equipmentBV/catalogLoader';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import { smallUnitEquipmentName } from '@/utils/construction/smallUnitEquipmentName';

import { mapCombatEquipment } from './dataExtractors.equipment';
import { lookupAmmoShots, lookupWeapon } from './equipmentUtils';

export interface ISimpleEquipmentInput {
  readonly id?: string;
  readonly equipmentId?: string;
  readonly name: string;
  readonly quantity?: number;
  readonly location: string;
  readonly locationAbbr?: string;
  readonly heat?: number;
  readonly damage?: number | string;
  readonly ranges?: {
    readonly minimum: number;
    readonly short: number;
    readonly medium: number;
    readonly long: number;
  };
  readonly isWeapon?: boolean;
  readonly isAmmo?: boolean;
  readonly ammoCount?: number;
}

export function mapSimpleRecordSheetEquipment(
  equipment: readonly ISimpleEquipmentInput[] | undefined,
  inventory: 'standard' | 'small-unit' = 'standard',
): IRecordSheetEquipment[] {
  const lookup = getEquipmentLookupService();
  const allWeapons = lookup.getAllWeapons();
  const ammunition = lookup.getAllAmmunition();
  return (equipment ?? []).map((eq, index) => {
    const sourceId = eq.equipmentId ?? eq.id;
    const entry = sourceId ? getEquipmentEntry(sourceId) : undefined;
    const catalogId = entry?.id ?? sourceId;
    const bin =
      eq.isAmmo === true ||
      (sourceId !== undefined && isSavedAmmoBin(sourceId, eq.name));
    const weapon = bin
      ? undefined
      : lookupWeapon(allWeapons, eq.name, catalogId, false);
    const ammoCount = lookupAmmoShots(ammunition, eq.name, catalogId);
    const resolved =
      weapon || ammoCount !== undefined
        ? mapCombatEquipment(
            {
              ...eq,
              id: catalogId ?? String(index),
              isAmmo:
                eq.isAmmo ?? (bin || (!weapon && ammoCount !== undefined)),
            },
            weapon,
            ammunition,
          )
        : undefined;
    return {
      id: eq.id ?? String(index),
      name:
        inventory === 'small-unit'
          ? smallUnitEquipmentName(eq.name, eq.equipmentId)
          : eq.name,
      location: eq.location,
      locationAbbr:
        eq.locationAbbr ?? eq.location.substring(0, 3).toUpperCase(),
      heat: eq.heat ?? resolved?.heat ?? '-',
      damage: eq.damage ?? resolved?.damage ?? '-',
      damageCode: resolved?.damageCode,
      minimum: eq.ranges?.minimum ?? resolved?.minimum ?? '-',
      short: eq.ranges?.short ?? resolved?.short ?? '-',
      medium: eq.ranges?.medium ?? resolved?.medium ?? '-',
      long: eq.ranges?.long ?? resolved?.long ?? '-',
      quantity: eq.quantity ?? 1,
      isWeapon: eq.isWeapon ?? resolved?.isWeapon ?? false,
      isAmmo: eq.isAmmo ?? resolved?.isAmmo ?? false,
      // Small units carry explicit quantities. A whole-ton lookup is never a
      // substitute for an unknown or empty individual mount.
      ammoCount:
        eq.ammoCount ??
        (inventory === 'standard' ? resolved?.ammoCount : undefined),
    };
  });
}
