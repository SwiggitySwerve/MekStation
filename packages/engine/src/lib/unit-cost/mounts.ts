/**
 * What a unit file mounts, and what the mounts cost: the part of MegaMek's
 * common/cost/CostCalculator.java:117-191 (48fcb2f64) that every unit kind but
 * the 'Mech shares. A 'Mech reads its critical slots instead
 * (`mechEquipmentCost.ts`).
 */
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { resolveRoboticControlWeight } from '@/utils/construction/roboticControl';
import { countsTowardTargetingComputer } from '@/utils/construction/targetingComputerMass';
import { isPowerAmplifierEnergyWeapon } from '@/utils/construction/vehicle/powerAmplifier';
import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';

import type { IMechCostUnit } from './mechCostSlots';
import type { EquipmentPriceLookup } from './priceLookup';

import {
  AMMUNITION,
  ammunitionCost,
  catalogItem,
  EXPLOSIVE_ITEM,
  oneShotAmmoPrice,
} from './mechEquipmentCost';

/** The mounts of a canonical unit file. */
export interface IMountingUnit extends Pick<IMechCostUnit, 'techBase'> {
  readonly equipment?: readonly {
    readonly name: string;
    readonly location: string;
  }[];
}

/** One mounted weapon, item or ammunition bin of the file. */
export function mountsOf(unit: IMountingUnit) {
  return (unit.equipment ?? []).map(({ name, location }) => {
    const token = name.replace(/(?::OMNI|\(ST\))+$/i, '').trim();
    const key = token.toLowerCase().replace(/[^a-z0-9]/g, '');
    const entry = AMMUNITION.test(key) ? undefined : catalogItem(token, unit);
    return {
      token,
      key,
      location,
      entry,
      weapon: !!entry && isFireWeaponCategory(entry.category),
    };
  });
}

export type IUnitMount = ReturnType<typeof mountsOf>[number];

/** An energy mount that needs a power amplifier on a non-fusion engine. */
export const isAmplifiedEnergyMount = ({ entry }: IUnitMount): boolean =>
  entry?.category === 'Energy' &&
  isPowerAmplifierEnergyWeapon({
    ...entry,
    category: EquipmentCategory.ENERGY_WEAPON,
  });

/** A weight every one of these weapons must have; an unknown one is named. */
export function tonsOf(
  weapons: readonly IUnitMount[],
  unpriced: Set<string>,
): number {
  return weapons.reduce((sum, { entry, token }) => {
    if (entry?.weight === undefined) unpriced.add(`weight of ${token}`);
    return sum + (entry?.weight ?? 0);
  }, 0);
}

/**
 * What is explosive in a weapon or item mount, which Clan CASE covers: the
 * item itself, and the shot inside a one-shot launcher (AmmoType.java:2069).
 * Neither for an ammunition bin, which `ammunitionCost` judges.
 */
export function explosivesOf(mount: IUnitMount): {
  readonly item: boolean;
  readonly shot: boolean;
} {
  const bin = AMMUNITION.test(mount.key);
  return {
    item: !bin && EXPLOSIVE_ITEM.test(mount.key),
    shot: !bin && oneShotAmmoPrice(mount, () => undefined) !== 'not one-shot',
  };
}

/** MegaMek's weapon list: TAG, the C3 master, APDS, M- and B-pods are in it. */
export const inWeaponList = ({ weapon, entry, key }: IUnitMount): boolean =>
  weapon ||
  entry?.category === 'TAG' ||
  /^(is|cl)([mb]pod|apds)$|c3(boosted)?master|^(is|cl|clan)?(light)?tag$/.test(
    key,
  );

type IByWeight = readonly [
  perTon: number,
  plus: number,
  tons: (tonnage: number, size: number) => number,
];

/** A robotic control system's tons (MiscType.java:745-767). */
const robotic =
  (id: string) =>
  (tonnage: number): number =>
    resolveRoboticControlWeight(id, { tonnage }) ?? Number.NaN;

const smart = (id: string): IByWeight => [10_000, 5_000, robotic(id)];
const shielded = (id: string): IByWeight => [12_500, 6_250, robotic(id)];

/**
 * Items priced from their own weight (MiscType.java:908-909, :931-932,
 * :1008-1011; tons :726-731, :820-824), by mount name.
 */
const PRICED_BY_WEIGHT: Readonly<Record<string, IByWeight>> = {
  mashequipment: [10_000, 0, (_, size) => 2.5 + size],
  isdronecarriercontrolsystem: [10_000, 0, (_, size) => 2 + size * 0.5],
  isdroneoperatingsystem: [10_000, 5_000, (tonnage) => tonnage / 10 + 0.5],
  smartroboticcontrolsystem: smart('smartroboticcontrolsystem'),
  improvedsmartroboticcontrolsystem: smart('improvedsmartroboticcontrolsystem'),
  shieldedaerosrcs: shielded('shieldedaerosrcs'),
  improvedshieldedaerosrcs: shielded('improvedshieldedaerosrcs'),
  eliteshieldedaerosrcs: shielded('eliteshieldedaerosrcs'),
};

/**
 * What an item MegaMek prices from the unit costs on any vehicle or fighter, in
 * whole C-bills (CostCalculator.java:176); undefined for any other item.
 * `size` is the mount's ":SIZE:n", 0 without one.
 */
export function unitPricedItem(
  key: string,
  unit: {
    readonly tonnage: number;
    readonly size: number;
    readonly mounts: readonly IUnitMount[];
    readonly priceOf: EquipmentPriceLookup;
    readonly unpriced: Set<string>;
  },
): number | undefined {
  const { tonnage, size, mounts, priceOf, unpriced } = unit;
  // "X:OMNI:SIZE:6.0" leaves both marks on the key.
  const name = key.replace(/(omni)?size\d+$/, '');
  const byWeight = PRICED_BY_WEIGHT[name];
  if (byWeight) {
    const [perTon, plus, tons] = byWeight;
    return Math.floor(perTon * tons(tonnage, size) + plus);
  }
  // MiscType.java:1046-1047.
  if (name === 'communicationsequipment') return Math.floor(size * 10_000);
  // MiscType.java:1030-1043: 5% or 10% of the weapons' price.
  const control = /^(basic|advanced)firecontrol$/.exec(name)?.[1];
  if (control) {
    const total = mounts
      .filter(inWeaponList)
      .reduce((sum, { entry, token }) => {
        const price = entry && priceOf(entry.id, 'equipment');
        if (!price) unpriced.add(token);
        return sum + (price ?? 0);
      }, 0);
    return Math.floor(total * (control === 'basic' ? 0.05 : 0.1));
  }
  // MiscType.java:960-964.
  const computer = /^(is|cl)targetingcomputer$/.exec(name)?.[1];
  if (!computer) return undefined;
  const aimed = mounts.filter(
    ({ entry, weapon }) =>
      weapon &&
      entry &&
      countsTowardTargetingComputer(entry.id, EquipmentCategory.ENERGY_WEAPON),
  );
  return (
    10_000 * Math.ceil(tonsOf(aimed, unpriced) / (computer === 'is' ? 4 : 5))
  );
}

/**
 * Every mount, its ammunition included. `variablePrice` gives what an item
 * priced from the unit costs, and undefined for any other item. A location with
 * something explosive in it is added to `explosive`.
 */
export function mountsCost(
  mounts: readonly IUnitMount[],
  variablePrice: (mount: IUnitMount) => number | undefined,
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
  explosive = new Set<string>(),
): number {
  for (const mount of mounts) {
    const { item, shot } = explosivesOf(mount);
    if (item || shot) explosive.add(mount.location);
  }
  let cost = 0;
  for (const mount of mounts) {
    if (AMMUNITION.test(mount.key)) continue;
    const variable = variablePrice(mount);
    const price =
      variable ?? (mount.entry && priceOf(mount.entry.id, 'equipment'));
    const shot = oneShotAmmoPrice(mount, priceOf);
    if (price === undefined || (price === 0 && variable === undefined))
      unpriced.add(mount.token);
    else cost += price;
    if (shot === undefined) unpriced.add(`${mount.token} one-shot ammunition`);
    else if (shot !== 'not one-shot') cost += shot;
  }
  return (
    cost +
    ammunitionCost(
      mounts.filter(({ key }) => AMMUNITION.test(key)),
      priceOf,
      unpriced,
      explosive,
    )
  );
}

/** Rounded up to the cent, without binary noise below a hundredth of one. */
export const wholeCents = (cBills: number): number =>
  Math.ceil(Math.round(cBills * 10_000) / 100) / 100;
