/**
 * Equipment that both technologies may use.
 *
 * The catalog writes `BOTH` for MegaMek's `TechBase.ALL`. A loaded item keeps one
 * `techBase`, Inner Sphere, because prices, names and mounts need one side; this
 * flag says that the item belongs to the other side as well.
 */
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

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

/** Ids of the items in one list whose name another item of it has on another technology. */
export function techTwinIds(
  items: readonly (IEquipmentTechSide & {
    readonly id: string;
    readonly name: string;
  })[],
): ReadonlySet<string> {
  const labels = new Map<string, Set<string>>();
  for (const item of items) {
    const seen = labels.get(item.name) ?? new Set<string>();
    labels.set(item.name, seen.add(equipmentTechLabel(item)));
  }
  return new Set(
    items
      .filter((item) => labels.get(item.name)!.size > 1)
      .map((item) => item.id),
  );
}

/** `Battle Armor` or `Infantry` for an item that no other unit type carries. */
export function troopLabel(item: {
  readonly allowedUnitTypes?: readonly string[];
}): string | undefined {
  const [type, another] = item.allowedUnitTypes ?? [];
  return another === undefined &&
    (type === UnitType.BATTLE_ARMOR || type === UnitType.INFANTRY)
    ? type
    : undefined;
}

/**
 * Troop labels, by id, of the items in one list whose name another item of it
 * has for other units: the battle armor SRM 2 (OS) beside the 'Mech one.
 */
export function troopTwinLabels(
  items: readonly (Parameters<typeof troopLabel>[0] & {
    readonly id: string;
    readonly name: string;
  })[],
): ReadonlyMap<string, string> {
  const labels = new Map<string, Set<string | undefined>>();
  for (const item of items) {
    const seen = labels.get(item.name) ?? new Set();
    labels.set(item.name, seen.add(troopLabel(item)));
  }
  return new Map(
    items.flatMap((item) => {
      const label = troopLabel(item);
      return label && labels.get(item.name)!.size > 1
        ? [[item.id, label] as const]
        : [];
    }),
  );
}

/**
 * A row's accessible name: the technology joins a name that two technologies
 * share, and the troop label one that other units' equipment has as well.
 */
export function equipmentRowName(
  name: string,
  twin: IEquipmentTechSide | undefined,
  troop?: string,
): string {
  return [name, twin && equipmentTechLabel(twin), troop]
    .filter(Boolean)
    .join(', ');
}
