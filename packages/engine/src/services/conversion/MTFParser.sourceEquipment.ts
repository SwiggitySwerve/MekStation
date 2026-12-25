import type {
  ISerializedEquipment,
  ISerializedUnit,
} from '@/types/unit/UnitSerialization';

import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import {
  sourceCriticalWeapons,
  sourceWeaponSummaryMatches,
} from '@/services/units/unitLoaderService/sourceWeaponMounts';
import { loadEquipmentCatalog } from '@/utils/construction/equipmentBV/catalogLoader';
import { techRoute } from '@/utils/construction/equipmentBVCatalogData';

// The weapons list has display names, and "LRT 15" does not say which side's
// launcher it is. Trust a complete native group only when the
// two ids are the catalog's alternatives for that name (MtfFile.java:1052,
// 1210-1212 at 48fcb2f64, ISLRT15.java:56-71 and CLLRT15.java:55-69), or when
// both items have one display name, as the one-shot SRM launchers do.
function isOtherTechVariant(
  names: readonly string[],
  listed: string,
  native: string,
): boolean {
  if (listed === native) return false;
  const catalog = loadEquipmentCatalog();
  const name = catalog.get(native)?.name;
  return (
    (name !== undefined && catalog.get(listed)?.name === name) ||
    names.some((alias) => {
      const route = techRoute(alias);
      if (!route) return false;
      const sides = [route.INNER_SPHERE, route.CLAN];
      return (
        sides.includes(native) && (sides.includes(listed) || alias === listed)
      );
    })
  );
}

/** Preserve summary metadata and append only unrepresented native mounts. */
export function appendSourceWeapons(
  unit: ISerializedUnit,
  warnings: string[],
): ISerializedEquipment[] {
  const equipment = [...unit.equipment];
  const available = new Set(equipment.map((_, index) => index));
  for (const mount of sourceCriticalWeapons(
    unit.criticalSlots,
    unit.tonnage,
    unit.techBase === 'CLAN',
    warnings,
  )) {
    const index = equipment.findIndex(
      (item, i) =>
        available.has(i) &&
        sourceWeaponSummaryMatches(mount, item.id, item.location, item.slots),
    );
    const listed = equipment[index];
    if (listed) {
      available.delete(index);
      if (!isOtherTechVariant(mount.summaryIds, listed.id, mount.equipmentId))
        continue;
    }
    // The list may name the other location of a split weapon.
    const part =
      [mount, mount.splitSlots, ...(mount.spreadSlots ?? [])].find(
        (p) => listed && p?.location === mapMechLocation(listed.location),
      ) ?? mount;
    const resolved = {
      ...(listed ?? {
        location: mount.location.toUpperCase().replaceAll(' ', '_'),
      }),
      id: mount.equipmentId,
      slots: [...part.slots],
      ...(mount.isRearMounted ? { isRearMounted: true } : {}),
      ...(mount.isOmniPodMounted ? { isOmniPodMounted: true } : {}),
    };
    if (listed) equipment[index] = resolved;
    else equipment.push(resolved);
  }
  return equipment;
}
