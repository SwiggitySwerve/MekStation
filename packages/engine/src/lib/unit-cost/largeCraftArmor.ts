/**
 * Armor of small craft, DropShips and capital craft: points a ton by weight
 * class and price a ton, from common/equipment/ArmorType.java:212-219 and its
 * create...Armor methods (48fcb2f64).
 */
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { ILargeCraftUnit } from './largeCraftUnit';

type Points = readonly number[];

interface ILargeArmor {
  readonly cost: number;
  /** Inner Sphere then Clan points a ton, lightest craft first. */
  readonly small?: readonly [Points, Points];
  readonly capital?: readonly [Points, Points];
  /** Points a ton for a craft the armor has no table for. */
  readonly flat?: readonly [number, number];
}

const STANDARD_SMALL: readonly [Points, Points] = [
  [16, 14, 12, 10, 8, 6],
  [20, 17, 14, 12, 10, 7],
];
const STANDARD_CAPITAL: readonly [Points, Points] = [
  [0.8, 0.6, 0.4],
  [1, 0.7, 0.5],
];

const ARMORS: Readonly<Record<string, ILargeArmor>> = {
  AEROSPACE: {
    cost: 10_000,
    small: STANDARD_SMALL,
    capital: STANDARD_CAPITAL,
  },
  PRIMITIVE_AERO: {
    cost: 5_000,
    small: [STANDARD_SMALL[0], STANDARD_SMALL[0]],
    capital: [STANDARD_CAPITAL[0], STANDARD_CAPITAL[0]],
  },
  FERRO_ALUMINUM: {
    cost: 20_000,
    small: [
      [17.92, 15.68, 13.44, 11.2, 8.96, 6.72],
      [24, 20.4, 16.8, 14.4, 12, 8.4],
    ],
    flat: [17.92, 19.2],
  },
  HEAVY_FERRO_ALUMINUM: {
    cost: 25_000,
    small: [
      [19.84, 17.36, 14.88, 12.4, 9.92, 7.44],
      [19.84, 17.36, 14.88, 12.4, 9.92, 7.44],
    ],
    flat: [19.84, 19.84],
  },
  IMPROVED_FERRO_ALUMINUM: {
    cost: 50_000,
    capital: [
      [1, 0.8, 0.6],
      [1.2, 0.9, 0.7],
    ],
  },
  FERRO_CARBIDE: {
    cost: 75_000,
    capital: [
      [1.2, 1, 0.8],
      [1.4, 1.1, 0.9],
    ],
  },
  LAMELLOR_FERRO_CARBIDE: {
    cost: 100_000,
    capital: [
      [1.4, 1.2, 1],
      [1.6, 1.3, 1.1],
    ],
  },
};

/** Weights from which the next points-a-ton column applies. */
const SPHEROID_SIZES = [12_500, 20_000, 35_000, 50_000, 65_000];
const AERODYNE_SIZES = [6_000, 9_500, 12_500, 17_500, 25_000];
const CAPITAL_SIZES = [150_000, 250_000];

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
  const sizes = capital
    ? CAPITAL_SIZES
    : /spheroid/i.test(unit.motionType ?? '')
      ? SPHEROID_SIZES
      : AERODYNE_SIZES;
  const column = sizes.filter((from) => unit.tonnage >= from).length;
  const side = clan ? 1 : 0;
  const perTon =
    (capital ? armor?.capital : armor?.small)?.[side][column] ??
    armor?.flat?.[side];
  const arcs = unit.armor?.byArc;
  if (!armor || !perTon || !arcs) {
    unpriced.add(`armor ${type}`);
    return 0;
  }
  const total = Object.values(arcs).reduce((sum, points) => sum + points, 0);
  const raw = primitive ? Math.ceil(total / 0.66) : total;
  const integrity = unit.structuralIntegrity ?? 0;
  // TestSmallCraft.java:126-128, TestAdvancedAerospace.java:121-135.
  const free = capital ? 6 * Math.round(integrity / 10) : 4 * integrity;
  return ceilToHalfTon((raw - free) / perTon) * armor.cost;
}
