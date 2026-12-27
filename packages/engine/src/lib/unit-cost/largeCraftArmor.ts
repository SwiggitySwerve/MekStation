/**
 * Armor of small craft, DropShips and capital craft: price a ton, and points a
 * ton where the construction tables have none, from
 * common/equipment/ArmorType.java:212-219 and its create...Armor methods
 * (48fcb2f64).
 */
import { aerospaceArmorProfile } from '@/utils/construction/aerospace/armor';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { ILargeCraftUnit } from './largeCraftUnit';

interface ILargeArmor {
  readonly cost: number;
  /** The armor's code in the construction tables. */
  readonly code: number;
  /** Inner Sphere then Clan points a ton for a craft those tables lack. */
  readonly flat?: readonly [number, number];
}

const ARMORS: Readonly<Record<string, ILargeArmor>> = {
  AEROSPACE: { code: 41, cost: 10_000 },
  PRIMITIVE_AERO: { code: 40, cost: 5_000 },
  FERRO_ALUMINUM: { code: 19, cost: 20_000, flat: [17.92, 19.2] },
  HEAVY_FERRO_ALUMINUM: { code: 20, cost: 25_000, flat: [19.84, 19.84] },
  IMPROVED_FERRO_ALUMINUM: { code: 13, cost: 50_000 },
  FERRO_CARBIDE: { code: 11, cost: 75_000 },
  LAMELLOR_FERRO_CARBIDE: { code: 12, cost: 100_000 },
};

/**
 * Tons of armor times its price. The file's points include the free ones for
 * structural integrity; primitive armor pays for the points before its 0.66
 * (common/units/SmallCraft.java:783-795, Jumpship.java:1067-1081).
 */
export function largeArmorCost(
  unit: ILargeCraftUnit,
  capital: boolean,
  unpriced: Set<string>,
): number {
  const type = unit.armor?.type ?? 'unknown';
  const armor = ARMORS[type];
  const clan = (unit.componentTechBases?.armor ?? unit.techBase) === 'CLAN';
  // A capital craft is primitive by its drive core (Jumpship.java:1232), a
  // smaller one by its armor (SmallCraft.java:153).
  const primitive = capital
    ? unit.driveCoreType === 4
    : type === 'PRIMITIVE_AERO';
  const integrity = unit.structuralIntegrity ?? 0;
  const perTon =
    (armor &&
      aerospaceArmorProfile({
        armorCode: armor.code,
        clan,
        structuralIntegrity: integrity,
        spheroid: /spheroid/i.test(unit.motionType ?? ''),
        large: !capital,
        advanced: capital,
        tonnage: unit.tonnage,
      })?.pointsPerTon) ??
    armor?.flat?.[clan ? 1 : 0];
  const arcs = unit.armor?.byArc;
  if (!armor || !perTon || !arcs) {
    unpriced.add(`armor ${type}`);
    return 0;
  }
  const total = Object.values(arcs).reduce((sum, points) => sum + points, 0);
  const raw = primitive ? Math.ceil(total / 0.66) : total;
  // TestSmallCraft.java:126-128, TestAdvancedAerospace.java:121-135.
  const free = capital ? 6 * Math.round(integrity / 10) : 4 * integrity;
  return ceilToHalfTon((raw - free) / perTon) * armor.cost;
}
