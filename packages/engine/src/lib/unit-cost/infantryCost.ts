/**
 * The C-bill price of a canonical conventional infantry platoon, after MegaMek
 * 48fcb2f64 common/cost/InfantryCostCalculator.java ("ICC").
 */
import {
  INFANTRY_BEAST_SIZE_SPECS,
  parseInfantryMount,
} from '@/utils/construction/infantry/infantryMounts';
import {
  hasTroopersAntiMekGear,
  unknownFieldGunLines,
} from '@/utils/construction/infantry/infantrySourceMounts';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { IUnitCost } from './mechCost';
import type { IMechCostUnit } from './mechCostSlots';
import type { EquipmentPriceLookup } from './priceLookup';

import { AMMUNITION, catalogItem } from './mechEquipmentCost';
import { wholeCents } from './mounts';

/** The parts of a canonical infantry file that its price is made from. */
export interface IInfantryCostUnit extends Pick<IMechCostUnit, 'techBase'> {
  readonly motionType: string;
  readonly motiveType?: string;
  readonly platoon: {
    readonly squadSize: number;
    readonly squadCount: number;
    readonly totalTroopers: number;
  };
  readonly primaryWeapon?: { readonly name: string };
  readonly secondaryWeapon?: { readonly name: string; readonly count: number };
  readonly fieldGuns?: readonly { readonly name: string }[];
  readonly armorKit?: string | null;
  readonly customArmorDamageDivisor?: number;
  readonly armorFlags?: readonly string[];
  readonly specializations?: number;
  readonly augmentations?: readonly string[];
  readonly equipment?: readonly {
    readonly name: string;
    readonly location: string;
  }[];
}

/** ConvInfantry.java:436-459, by the file's movement type. */
const MOTION_MULTIPLIER: Readonly<Record<string, number>> = {
  FOOT: 1,
  MOTORIZED: 1.6,
  JUMP: 2.6,
  HOVER: 3.2,
  WHEELED: 3.2,
  TRACKED: 3.2,
  SUBMARINE: 3.2,
};

/** The same multipliers by a beast's movement mode. */
const MOUNT_MULTIPLIER: Readonly<Record<string, number>> = {
  INF_LEG: 1,
  SUBMARINE: 3.2,
  VTOL: 4.5,
};

/**
 * ConvInfantry.java:463-478, bits at 107-118: any engineer, marines, mountain,
 * paratroops, XCT.
 */
const SPECIALIZATION_MULTIPLIERS: readonly (readonly [number, number])[] = [
  [0b11_1111, 5],
  [1 << 6, 3],
  [1 << 7, 2],
  [1 << 9, 3],
  [1 << 11, 5],
];

/** Per trooper (common/enums/MDAugmentationType.java:61-331). */
export const AUGMENTATION_COST: Readonly<Record<string, number>> = {
  artificial_pain_shunt: 500_000,
  comm_implant: 8_000,
  boost_comm_implant: 8_000,
  cyber_imp_audio: 650_000,
  cyber_imp_visual: 650_000,
  cyber_imp_laser: 600_000,
  cyber_imp_tele: 600_000,
  mm_implants: 900_000,
  enh_mm_implants: 1_600_000,
  filtration_implants: 60_000,
  gas_effuser_pheromone: 40_000,
  gas_effuser_toxin: 10_000,
  dermal_armor: 1_500_000,
  dermal_camo_armor: 1_100_000,
  tsm_implant: 2_500_000,
  triple_core_processor: 3_000_000,
  vdni: 1_400_000,
  bvdni: 2_000_000,
  proto_dni: 2_500_000,
  suicide_implants: 250,
  pl_masc: 255_000,
  pl_enhanced: 100_000,
  pl_ienhanced: 202_000,
  pl_extra_limbs: 400_000,
  pl_tail: 60_000,
  pl_glider: 90_000,
  pl_flight: 120_000,
};

/** The catalog price of a weapon or kit; an unknown one is named. */
function itemPrice(
  name: string,
  unit: IInfantryCostUnit,
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
): number {
  const entry = catalogItem(name, unit);
  const price = entry && priceOf(entry.id, 'equipment');
  if (price === undefined) unpriced.add(name);
  return price ?? 0;
}

/** Armor per trooper without a kit (ICC:79-117). */
function customArmorCost(unit: IInfantryCostUnit): number {
  const flags = new Set(unit.armorFlags ?? []);
  const sneak = ['sneakcamo', 'sneakecm', 'sneakir'].filter((flag) =>
    flags.has(flag),
  ).length;
  const divided = (unit.customArmorDamageDivisor ?? 1) > 1;
  return (
    (divided ? (flags.has('encumberingarmor') ? 1_600 : 4_300) : 0) +
    (flags.has('dest') ? 50_000 : [0, 7_000, 21_000, 28_000][sneak]!) +
    (flags.has('spacesuit') ? 5_000 : 0)
  );
}

/** The beast's movement and the platoon's tons (TestInfantry.java:584-596). */
function beast(unit: IInfantryCostUnit, unpriced: Set<string>) {
  const mount = parseInfantryMount(unit.motiveType ?? '');
  if (!mount) {
    unpriced.add(`mount ${unit.motiveType ?? 'unknown'}`);
    return { multiplier: 1, tons: 0 };
  }
  const { squadSize, squadCount, totalTroopers } = unit.platoon;
  const tons =
    INFANTRY_BEAST_SIZE_SPECS[mount.size].troopsPerCreature > 1
      ? (mount.weight + 0.2 * squadSize) * squadCount
      : (mount.weight + 0.2) * totalTroopers;
  const multiplier = MOUNT_MULTIPLIER[mount.movementMode];
  if (!multiplier) unpriced.add(`movement ${mount.movementMode}`);
  return { multiplier: multiplier ?? 1, tons: ceilToHalfTon(tons) };
}

/** The multiplier of the platoon's movement, unmounted. */
function motionMultiplier(
  { motionType, motiveType = '' }: IInfantryCostUnit,
  unpriced: Set<string>,
): number {
  // Motorized SCUBA mounts two UMUs, foot SCUBA one (ConvInfantry.java:437-439).
  if (motionType === 'UMU') return /motorized/i.test(motiveType) ? 2.5 : 2;
  if (motionType === 'VTOL') return /microlite/i.test(motiveType) ? 4 : 4.5;
  const multiplier = MOTION_MULTIPLIER[motionType];
  if (!multiplier) unpriced.add(`movement ${motionType}`);
  return multiplier ?? 1;
}

/**
 * The field gun lines of a platoon that name nothing in the catalog; none for
 * any other unit. Its price is short of them.
 */
export function unknownPlatoonGuns(design: object): string[] {
  const unit = design as Partial<IInfantryCostUnit>;
  return unknownFieldGunLines([
    ...(unit.fieldGuns ?? []).map(({ name }) => name),
    ...(unit.equipment ?? [])
      .filter(({ location }) => location === 'FIELD_GUNS')
      .map((row) => row.name),
  ]);
}

/** Price a platoon; `priceOf` supplies the equipment catalog's prices. */
export function calculateInfantryCost(
  design: object,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unit = design as IInfantryCostUnit;
  const unpriced = new Set<string>();
  const { squadSize, squadCount, totalTroopers } = unit.platoon;
  const price = (name: string) => itemPrice(name, unit, priceOf, unpriced);
  // A weapon counts 2000 times the root of its price (ICC:53-64).
  const weapon = (name: string | undefined) =>
    name ? Math.sqrt(price(name)) * 2_000 : 0;
  if (!unit.primaryWeapon) unpriced.add('primary weapon');
  const primaries =
    (squadSize - (unit.secondaryWeapon?.count ?? 0)) * squadCount;
  const weapons =
    primaries * weapon(unit.primaryWeapon?.name) +
    (totalTroopers - primaries) * weapon(unit.secondaryWeapon?.name);
  const armor =
    (unit.armorKit ? price(unit.armorKit) : customArmorCost(unit)) *
    totalTroopers;
  const mount = unit.motionType === 'BEAST' ? beast(unit, unpriced) : undefined;
  const multiplier =
    (hasTroopersAntiMekGear(unit.equipment) ? 5 : 1) *
    (mount?.multiplier ?? motionMultiplier(unit, unpriced)) *
    SPECIALIZATION_MULTIPLIERS.reduce(
      (product, [bits, factor]) =>
        (unit.specializations ?? 0) & bits ? product * factor : product,
      1,
    );
  // Field guns cost their price, outside the multiplier; ammunition is free.
  const fieldGuns = (unit.fieldGuns ?? [])
    .filter(({ name }) => !AMMUNITION.test(name.toLowerCase()))
    .reduce((sum, { name }) => sum + price(name), 0);
  // A file may list a gun among its equipment rows alone.
  for (const name of unknownPlatoonGuns(unit)) unpriced.add(name);
  const augmentations = (unit.augmentations ?? []).reduce((sum, id) => {
    if (!AUGMENTATION_COST[id]) unpriced.add(`augmentation ${id}`);
    return sum + (AUGMENTATION_COST[id] ?? 0);
  }, 0);
  return {
    // ICC:123-145.
    total: wholeCents(
      (weapons + armor) * multiplier +
        fieldGuns +
        5_000 * (mount?.tons ?? 0) +
        augmentations * totalTroopers,
    ),
    unpriced: Array.from(unpriced),
  };
}
