/**
 * The weapons, equipment and ammunition of a large or small craft, and the
 * firing arcs they stand in. Variable prices are MegaMek 48fcb2f64
 * common/equipment/MiscType.java:726-840 (tons) and 907-1018 (C-bills a ton).
 */
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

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

/** Tons of a part that grows with the craft or with its size. */
const nextTon = (tons: number): number =>
  Math.ceil(Math.round(tons * 1e6) / 1e6);

/**
 * A drone control system takes a share of the craft's weight, to the next
 * ton on a jump-capable hull and the next half ton on a DropShip.
 */
function controlTons(
  unit: ILargeCraftUnit,
  shares: { small: number; drop: number; war: number; station: number },
  improved: boolean,
): number {
  const kind = unit.unitType.toLowerCase().replace(/[^a-z]/g, '');
  const share =
    kind === 'dropship'
      ? shares.drop
      : kind === 'warship'
        ? shares.war
        : kind === 'spacestation'
          ? shares.station
          : shares.small;
  const extra = !improved ? 0 : share === shares.small ? 0.02 : 0.04;
  const tons = unit.tonnage * (share + extra);
  return kind === 'warship' || kind === 'spacestation' || kind === 'jumpship'
    ? nextTon(tons)
    : ceilToHalfTon(tons);
}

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
  if (key === 'isnc3') return unit.tonnage * 0.01 * 100_000;
  if (key.startsWith('autotacticalanalysiscomputer')) {
    const tons = Math.min(ceilToHalfTon(unit.tonnage * 0.02), 50_000);
    return (tons + size * 150) * 100_000;
  }
  if (key.startsWith('directtacticalanalysissystem'))
    return (ceilToHalfTon(unit.tonnage * 0.03) + size * 150) * 50_000;
  const improved = key.startsWith('improved');
  if (/^(improved)?caspardronecontrolsystem/.test(key)) {
    const shares = { small: 0.05, drop: 0.04, war: 0.06, station: 0.08 };
    return controlTons(unit, shares, improved) * 50_000 + 500_000;
  }
  if (/^(improved)?caspariidronecontrolsystem/.test(key)) {
    const shares = { small: 0.06, drop: 0.08, war: 0.12, station: 0.1 };
    return controlTons(unit, shares, improved) * 20_000 + 50_000;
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
