import {
  getAerospaceArcs,
  getAerospaceMountLabel,
  type IAerospaceArmorArc,
} from '@/types/construction/aerospaceArcLabels';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';

function mountOptions(smallCraft: boolean) {
  return Object.values(AerospaceLocation).map((value) => ({
    value,
    label: getAerospaceMountLabel(value, smallCraft),
  }));
}

export const AEROSPACE_ARC_OPTIONS = mountOptions(false);
export const SMALL_CRAFT_ARC_OPTIONS = mountOptions(true);

/**
 * Armor arcs in display order; persisted location values remain unchanged. The
 * labels come from the shared owner (`types/construction/aerospaceArcLabels.ts`),
 * which the record sheet also uses.
 * MegaMek 48fcb2f64 SmallCraft.java LOCATION_NAMES; keep the store's arc keys.
 */
export function getAerospaceArmorArcs(
  subType: AerospaceSubType,
): readonly IAerospaceArmorArc[] {
  return getAerospaceArcs(subType === AerospaceSubType.SMALL_CRAFT);
}
