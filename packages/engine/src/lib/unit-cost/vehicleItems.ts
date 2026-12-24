/**
 * What MegaMek knows of a vehicle item beyond its catalog row: the price it
 * works out from the unit, the items it gives away, its heat and whether it
 * counts as a weapon, after 48fcb2f64 common/equipment/MiscType.java getCost
 * ("cost") and getTonnage ("tons"). Combat and support vehicles share them.
 */
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { countsTowardTargetingComputer } from '@/utils/construction/targetingComputerMass';
import { roundSupportComponentWeight } from '@/utils/construction/vehicle/supportRounding';
import { isSmallSupportVehicle } from '@/utils/construction/vehicle/supportSize';

import type { EquipmentPriceLookup } from './priceLookup';

import { tonsOf, type IUnitMount } from './mounts';

/** Hull changes that raise the whole price of a combat vehicle. */
export const SEALED_HULL = /flotationhull$|environmentalseal/;
export const OFF_ROAD = /offroad/;

/** Heat that is not a weapon's own (MiscType.java:1423-1449; TestEntity.java:957-978). */
const ITEM_HEAT: readonly (readonly [item: RegExp, heat: number])[] = [
  [/viraljammer/, 12],
  [/groundmobilehpg/, 20],
  [/(null|void)signature/, 10],
  [/chameleon/, 6],
  [/risclaserpulsemodule|novacews/, 2],
  // A capacitor adds 5 to its PPC; an insulator takes 1 off its laser.
  [/ppccapacitor/, 5],
  [/laserinsulator/, -1],
];

/** The heat these items add to what the weapons themselves make. */
export const vehicleItemHeat = (mounts: readonly IUnitMount[]): number =>
  mounts.reduce(
    (sum, { key }) =>
      sum + (ITEM_HEAT.find(([item]) => item.test(key))?.[1] ?? 0),
    0,
  );

/** MegaMek's weapon list: TAG, APDS and the M- and B-pods are weapons there too. */
export const isVehicleWeapon = ({ weapon, entry, key }: IUnitMount): boolean =>
  weapon || entry?.category === 'TAG' || /^(is|cl)([mb]pod|apds)$/.test(key);

/**
 * Items MegaMek prices at 0: the trailer hitch (MiscType.java:10703), the
 * vehicle jump jet (createVehicularJumpJet, :2004, sets no cost), the chassis
 * modifications ("accounted as part of unit cost", :10252-10776), cargo and
 * liquid storage, sealing, flotation and off-road fittings (:907 cost), and the
 * armor's own slot item, which the armor price covers (CostCalculator.java:142).
 */
const FREE =
  /^(hitch$|vehiclejumpjet|cargo|liquidstorage|armoredchassis|amphibiouschassis|snowmobilechassis|svchassismod|(bicycle|convertible|externalpowerpickup|hydrofoil|monocycle|omni|prop|stol|vstol|submersible|ultralight)chassismod|(is)?(cv|sv)dunebuggychassis)|vehicularstealth$/;

export interface IVehicleItemContext {
  readonly tonnage: number;
  readonly engineRating: number;
  /** Set for a support vehicle: its engine's weight in tons. */
  readonly supportEngineTons?: number;
  /** The fixed sponson and pintle turret weight of an Omni chassis. */
  readonly baseChassisSponsonPintleWeight?: number;
  readonly isOmni?: boolean;
  readonly equipment: readonly { readonly name: string }[];
  readonly mounts: readonly IUnitMount[];
  readonly priceOf: EquipmentPriceLookup;
  readonly unpriced: Set<string>;
}

/** RoundWeight.STANDARD: up to the half ton, or the kilogram on a small support vehicle. */
export function standardTons(
  tons: number,
  { tonnage, supportEngineTons }: IVehicleItemContext,
): number {
  return roundSupportComponentWeight(
    tons,
    tonnage,
    supportEngineTons !== undefined && isSmallSupportVehicle(tonnage),
  );
}

/** A sponson turret's share: a tenth of the sponson-mounted weight (tons), at 4000 a ton. */
function sponsonPrice(context: IVehicleItemContext): number {
  const { mounts, equipment, isOmni, unpriced } = context;
  const count = mounts.filter(({ key }) => key === 'sponsonturret').length;
  const fixed = context.baseChassisSponsonPintleWeight;
  const carried = mounts.filter(
    (mount, index) =>
      mount.entry && /\(ST\)/i.test(equipment[index]?.name ?? ''),
  );
  const tons =
    isOmni && fixed !== undefined && fixed >= 0
      ? fixed
      : standardTons(tonsOf(carried, unpriced) / 10, context);
  return 4_000 * (tons / count);
}

/** A pintle mount: a twentieth of the pintle weapons at its location, at 1000 a ton. */
function pintlePrice(
  { location }: IUnitMount,
  context: IVehicleItemContext,
): number {
  const { mounts, equipment, unpriced } = context;
  const count = mounts.filter(({ key }) => key === 'pintleturret').length;
  const fixed = context.baseChassisSponsonPintleWeight;
  if (fixed !== undefined && fixed >= 0) return 1_000 * (fixed / count);
  const carried = mounts.filter(
    (mount, index) =>
      mount.weapon &&
      mount.location === location &&
      /\(PT\)/i.test(equipment[index]?.name ?? ''),
  );
  return 1_000 * standardTons(tonsOf(carried, unpriced) / 20, context);
}

/** MiscType.java cost: the price before the whole C-bills are cut off. */
function workedPrice(
  mount: IUnitMount,
  context: IVehicleItemContext,
): number | undefined {
  const { key, token } = mount;
  const { tonnage, mounts, priceOf, unpriced } = context;
  if (SEALED_HULL.test(key) || OFF_ROAD.test(key) || FREE.test(key)) return 0;
  const size = Number(/:SIZE:([\d.]+)/i.exec(token)?.[1] ?? Number.NaN);
  if (/^communicationsequipment/.test(key)) return size * 10_000;
  if (/^ladder/.test(key)) return size * 5;
  // MASH weighs 2.5 t and a ton a theater (:820-824); a drone carrier console
  // 2 t and half a ton a drone.
  if (/^mashequipment/.test(key)) return (2.5 + size) * 10_000;
  if (/^isdronecarriercontrolsystem/.test(key))
    return (2 + size * 0.5) * 10_000;
  if (key === 'isdroneoperatingsystem')
    return (tonnage / 10 + 0.5) * 10_000 + 5_000;
  if (key === 'smartroboticcontrolsystem') {
    const tons = tonnage >= 10 ? standardTons(tonnage * 0.05, context) : 0;
    return tons * 10_000 + 5_000;
  }
  const amphibious = /^is(limited|fully)amphibiouschassis$/.exec(key)?.[1];
  if (amphibious) {
    const share = amphibious === 'limited' ? 25 : 10;
    return standardTons(tonnage / share, context) * 10_000;
  }
  const motive = /^(is|cl)armoredmotivesystem$/.exec(key)?.[1];
  if (motive)
    return (
      standardTons(tonnage * (motive === 'cl' ? 0.1 : 0.15), context) * 100_000
    );
  // A supercharger or VTOL jet booster: by engine weight on a support vehicle.
  if (key === 'supercharger' || key === 'isvtoljetbooster')
    return (context.supportEngineTons ?? context.engineRating) * 10_000;
  if (key === 'sponsonturret') return sponsonPrice(context);
  if (key === 'pintleturret') return pintlePrice(mount, context);
  const fireControl = /^(basic|advanced)firecontrol$/.exec(key)?.[1];
  if (fireControl) {
    const guns = mounts.filter(isVehicleWeapon);
    const cost = guns.reduce((sum, { entry, token: gun }) => {
      const price = entry && priceOf(entry.id, 'equipment');
      if (price === undefined) unpriced.add(gun);
      return sum + (price ?? 0);
    }, 0);
    return cost * (fireControl === 'basic' ? 0.05 : 0.1);
  }
  const computer = /^(is|cl)targetingcomputer$/.exec(key)?.[1];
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
 * What an item priced from the unit costs; undefined for any other item.
 * MegaMek adds each mount as whole C-bills (CostCalculator.java:176).
 */
export function vehicleItemPrice(
  mount: IUnitMount,
  context: IVehicleItemContext,
): number | undefined {
  const price = workedPrice(mount, context);
  return price === undefined ? undefined : Math.floor(price);
}
