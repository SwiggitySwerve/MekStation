import type {
  ISerializedEquipment,
  ISerializedUnit,
} from '@/types/unit/UnitSerialization';

import {
  sourceCriticalWeapons,
  sourceWeaponSummaryMatches,
} from '@/services/units/unitLoaderService/sourceWeaponMounts';
import { techRoute } from '@/utils/construction/equipmentBVCatalogData';

// The weapons list has display names. A normalized "LRT 15" may already
// point to the other variant. Trust a complete native group only when the
// two ids are the catalog's alternatives for that name (MtfFile.java:1052,
// 1210-1212 at 48fcb2f64, ISLRT15.java:56-71 and CLLRT15.java:55-69).
function isOtherTechVariant(
  names: readonly string[],
  listed: string,
  native: string,
): boolean {
  return (
    listed !== native &&
    names.some((name) => {
      const route = techRoute(name);
      return (
        (route?.INNER_SPHERE === native && route.CLAN === listed) ||
        (route?.CLAN === native && route.INNER_SPHERE === listed)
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
    const resolved = {
      ...(listed ?? {
        location: mount.location.toUpperCase().replaceAll(' ', '_'),
      }),
      id: mount.equipmentId,
      slots: [...mount.slots],
      ...(mount.isRearMounted ? { isRearMounted: true } : {}),
      ...(mount.isOmniPodMounted ? { isOmniPodMounted: true } : {}),
    };
    if (listed) equipment[index] = resolved;
    else equipment.push(resolved);
  }
  return equipment;
}
