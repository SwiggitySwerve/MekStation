/**
 * Equipment that both technologies may use.
 *
 * The catalog writes `BOTH` for MegaMek's `TechBase.ALL`. A loaded item keeps one
 * `techBase`, Inner Sphere, because prices, names and mounts need one side; this
 * flag says that the item belongs to the other side as well.
 */
import { TechBase } from '@/types/enums/TechBase';

/** An item's technology as lists, filters and labels need it. */
export interface IEquipmentTechSide {
  readonly techBase: TechBase;
  /** Present when both the Inner Sphere and the Clans may use the item. */
  readonly sharedTechBase?: true;
}

/** The flag for a raw catalog `techBase`; empty for an item of one side. */
export function sharedTechFlag(
  rawTechBase: string,
): Pick<IEquipmentTechSide, 'sharedTechBase'> {
  return rawTechBase === 'BOTH' ? { sharedTechBase: true } : {};
}

/** Whether a unit of `techBase` may use the item as its own technology. */
export function isOfTechBase(
  item: IEquipmentTechSide,
  techBase: TechBase,
): boolean {
  return item.sharedTechBase === true || item.techBase === techBase;
}

/** The technology as a label. */
export function equipmentTechLabel(item: IEquipmentTechSide): string {
  return item.sharedTechBase
    ? `${TechBase.INNER_SPHERE} and ${TechBase.CLAN}`
    : item.techBase;
}
