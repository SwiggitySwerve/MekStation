/**
 * The weapons, equipment and ammunition of a large or small craft, and the
 * firing arcs they stand in. Variable prices are MegaMek 48fcb2f64
 * common/equipment/MiscType.java:726-840 (tons) and 907-1018 (C-bills a ton).
 */
import { resolveAerospaceVariableMass } from '@/utils/construction/aerospace/aerospaceVariableMass';
import { resolveAerospaceChassisFamily } from '@/utils/construction/aerospace/sourceFamily';

import type { ILargeCraftUnit } from './largeCraftUnit';
import type { EquipmentPriceLookup } from './priceLookup';

import {
  mountsCost,
  mountsOf,
  type IMountingUnit,
  type IUnitMount,
} from './mounts';

/**
 * A file may write the first weapon of each bay as "(B) name", a rear one as
 * "(R) name" and an ammunition bin as "name:shots"
 * (common/loaders/BLKFile.java:1005-1019). The bay mark is on a real weapon.
 */
function fileMounts(unit: ILargeCraftUnit) {
  const lines = (unit.equipment ?? []).map(({ name, location }) => {
    const marks = /^(?:\([A-Z]\)\s*)*/.exec(name)?.[0] ?? '';
    return {
      name: name.slice(marks.length).replace(/(?<!:SIZE):\d+$/i, ''),
      location,
      bay: marks.includes('(B)'),
      rear: marks.includes('(R)'),
    };
  });
  const mounts = mountsOf({
    techBase: unit.techBase as IMountingUnit['techBase'],
    equipment: lines,
  });
  return mounts.map((mount, index) => ({ ...mount, ...lines[index] }));
}

/**
 * Arcs with weapons, a rear mount being its own arc
 * (common/units/SmallCraft.java:756-780, Jumpship.java:1037-1049). A file
 * without bay marks names its weapons by their catalog category.
 */
export const arcsWithGuns = (unit: ILargeCraftUnit): number =>
  new Set(
    fileMounts(unit)
      .filter(({ bay, weapon }) => bay || weapon)
      .map(({ location, rear }) => `${location} ${rear}`),
  ).size;

/** Priced a ton of the mass the construction rules give it, then a fee. */
const PRICED_BY_MASS = [
  [/^is(nc3)$/, 100_000, 0],
  [/^(autotacticalanalysiscomputer)/, 100_000, 0],
  [/^(directtacticalanalysissystem)/, 50_000, 0],
  [/^((?:improved)?caspardronecontrolsystem)/, 50_000, 500_000],
  [/^((?:improved)?caspariidronecontrolsystem)/, 20_000, 50_000],
] as const;

/** What an item priced from the craft costs; undefined for any other item. */
function variablePrice(
  { key, token }: IUnitMount,
  unit: ILargeCraftUnit,
): number | undefined {
  const size = Number(/:SIZE:([\d.]+)/i.exec(token)?.[1] ?? 0);
  if (/^cargo/.test(key)) return 0;
  if (key.startsWith('communicationsequipment')) return size * 10_000;
  if (key.startsWith('mashequipment')) return (2.5 + size) * 10_000;
  if (/^(is|cl)dronecarriercontrolsystem/.test(key))
    return (2 + size * 0.5) * 10_000;
  for (const [pattern, perTon, fee] of PRICED_BY_MASS) {
    const id = pattern.exec(key)?.[1];
    if (!id) continue;
    const family = resolveAerospaceChassisFamily(unit.unitType) ?? 'smallCraft';
    const mass = resolveAerospaceVariableMass(
      { id },
      { family, tonnage: unit.tonnage, size },
    );
    return mass.kind === 'resolved' ? mass.weight * perTon + fee : undefined;
  }
  return undefined;
}

/**
 * Weapons, equipment and ammunition. A bin costs its type's price whatever its
 * shots (common/equipment/Mounted.java:755, EquipmentType.java:1192). Large
 * craft pay no implicit Clan CASE (Aero.java:1811).
 */
export function largeCraftEquipmentCost(
  unit: ILargeCraftUnit,
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
): number {
  return mountsCost(
    fileMounts(unit),
    (mount) => variablePrice(mount, unit),
    priceOf,
    unpriced,
  );
}
