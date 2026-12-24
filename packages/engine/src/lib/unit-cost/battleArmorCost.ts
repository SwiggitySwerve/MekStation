/**
 * The C-bill price of a canonical battle armor squad, after MegaMek 48fcb2f64
 * common/cost/BattleArmorCostCalculator.java ("BACC").
 */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import { AUGMENTATION_COST } from './infantryCost';
import { AMMUNITION } from './mechEquipmentCost';
import { mountsCost, mountsOf, wholeCents, type IMountingUnit } from './mounts';
import { FREE_NAMES } from './unpricedItems';

/** The parts of a canonical battle armor file that its price is made from. */
export interface IBattleArmorCostUnit extends IMountingUnit {
  readonly weightClass: string;
  readonly motionType?: string;
  readonly movement?: {
    readonly groundMP?: number;
    readonly jumpMP?: number;
    readonly umuMP?: number;
  };
  readonly squadSize: number;
  readonly armorPerTrooper?: number;
  readonly armor?: { readonly type: string };
  readonly manipulators?: {
    readonly rightArm?: string | null;
    readonly leftArm?: string | null;
  };
  readonly abilities?: readonly string[];
  readonly clanChassis?: boolean;
  readonly equipment?: readonly {
    readonly name: string;
    readonly location: string;
    readonly size?: number;
  }[];
}

/** Per armor point (common/equipment/ArmorType.java:1427-1818). */
const ARMOR_POINT_COST: Readonly<Record<string, number>> = {
  STANDARD: 10_000,
  BA_STANDARD_ADVANCED: 12_500,
  FIRE_RESISTANT: 10_000,
  STEALTH_PROTOTYPE: 50_000,
  BA_STEALTH_BASIC: 12_000,
  STEALTH: 15_000,
  STEALTH_IMPROVED: 20_000,
  MIMETIC: 15_000,
  REACTIVE: 37_000,
  REFLECTIVE: 37_000,
};

/** Armor slots are listed as equipment; the armor is priced by its points. */
const ARMOR_SLOT =
  /^(IS|Clan) BA (Standard|Advanced|Stealth|Fire Resistant|Mimetic|Reactive|Laser Reflective)/;

/**
 * The one shot that comes with a launcher, where it costs something: the pop-up
 * mine (AmmoType.java:14318), the taser (:12279) and the micro bomb (:14237).
 * The squad's other one-shot launchers reload for nothing.
 */
const ONE_SHOT_PRICE: Readonly<Record<string, number>> = {
  baminelauncher: 15_000,
  isbataser: 2_000,
  clbamicrobomb: 500,
};

/** Chassis price and price per jump MP by weight class (BACC:54-85). */
function chassisAndJump(weightClass: string, motionType: string) {
  switch (weightClass.toUpperCase()) {
    case 'MEDIUM':
      return [100_000, motionType === 'VTOL' ? 100_000 : 75_000] as const;
    case 'HEAVY':
      return [200_000, motionType === 'UMU' ? 100_000 : 150_000] as const;
    case 'ASSAULT':
      return [400_000, motionType === 'UMU' ? 150_000 : 300_000] as const;
    default:
      return [50_000, 50_000] as const;
  }
}

/** What an item priced from the unit costs; undefined for any other item. */
function variablePrice(
  key: string,
  size: number | undefined,
  weightClass: string,
): number | undefined {
  // Jets, rotors and UMUs are paid for by jump MP.
  if (
    /^ba(jumpjet|vtol|umu)$/.test(key) ||
    FREE_NAMES.battleArmorItems.test(key)
  )
    return 0;
  const heavier = /^(HEAVY|ASSAULT)$/i.test(weightClass);
  // MiscType.java:938-940, cut to whole C-bills (CostCalculator.java:165).
  if (/bamyomerbooster$/.test(key))
    return Math.trunc((heavier ? 75_000 : 150_000) / 3);
  // MiscType.java:929-930.
  if (key === 'bacargolifter')
    return size === undefined ? undefined : 250 * Math.ceil(size * 2);
  // By weight class (MiscType.java, F_MECHANICAL_JUMP_BOOSTER).
  if (key === 'bamechanicaljumpbooster') {
    const byClass: Readonly<Record<string, number>> = {
      ASSAULT: 300_000,
      HEAVY: 150_000,
      MEDIUM: 75_000,
    };
    return byClass[weightClass.toUpperCase()] ?? 50_000;
  }
  return undefined;
}

/** The C-bills of one suit, in the parts a squad's price is made from. */
interface ISuitCost {
  /** Chassis, movement, manipulators and augmentations. */
  readonly frame: number;
  readonly armorPoint: number;
  readonly equipment: number;
  readonly unpriced: readonly string[];
}

/** Prices one suit, before the Clan structure multiplier and training. */
function suitCost(
  unit: IBattleArmorCostUnit,
  priceOf: EquipmentPriceLookup,
): ISuitCost {
  const { movement = {}, weightClass, motionType = '' } = unit;
  const unpriced = new Set<string>(
    (['movement', 'armorPerTrooper', 'equipment'] as const).filter(
      (fact) => unit[fact] === undefined,
    ),
  );
  const arms = [unit.manipulators?.rightArm, unit.manipulators?.leftArm];
  const installed = (unit.equipment ?? []).filter(
    ({ name }) => !ARMOR_SLOT.test(name),
  );
  const price = (equipment: typeof installed) => {
    // The lower-case key hides a one-shot mark from `mountsCost`, which would
    // add a vehicle's reload; the squad's own is added here.
    let oneShots = 0;
    const mounts = mountsOf({ techBase: unit.techBase, equipment }).map(
      (mount) => {
        if (AMMUNITION.test(mount.key)) return mount;
        oneShots += ONE_SHOT_PRICE[mount.key] ?? 0;
        return { ...mount, token: mount.key };
      },
    );
    const cost = mountsCost(
      mounts.filter(({ key }) => !FREE_NAMES.battleArmorRounds.test(key)),
      (mount) =>
        variablePrice(
          mount.key,
          equipment[mounts.findIndex(({ key }) => key === mount.key)]?.size,
          weightClass,
        ),
      priceOf,
      unpriced,
    );
    return cost + oneShots;
  };
  const [chassis, perJump] = chassisAndJump(weightClass, motionType);
  const jump =
    motionType === 'UMU' ? (movement.umuMP ?? 0) : (movement.jumpMP ?? 0);
  const armorCost = ARMOR_POINT_COST[unit.armor?.type ?? ''];
  if (!armorCost) unpriced.add(`armor ${unit.armor?.type ?? 'unknown'}`);
  const augmentations = (unit.abilities ?? []).reduce((sum, id) => {
    if (!AUGMENTATION_COST[id]) unpriced.add(`augmentation ${id}`);
    return sum + (AUGMENTATION_COST[id] ?? 0);
  }, 0);
  const frame =
    chassis +
    perJump * jump +
    25_000 * Math.max(0, (movement.groundMP ?? 0) - 1) +
    // Manipulators are part of the suit, not of its equipment (BACC:88-99).
    price(installed.filter(({ name }) => arms.includes(name))) +
    augmentations;
  // A turret mount is listed in MegaMek's report but never added to the total
  // (CostCalculator.java:122-136).
  const equipment = price(installed.filter(({ name }) => !arms.includes(name)));
  return {
    frame,
    armorPoint: armorCost ?? 0,
    equipment,
    unpriced: Array.from(unpriced),
  };
}

/**
 * Price a squad; `priceOf` supplies the equipment catalog's prices. What the
 * file does not state (movement, armor, equipment) is named in `unpriced`.
 */
export function calculateBattleArmorCost(
  design: object,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unit = design as IBattleArmorCostUnit;
  const { frame, armorPoint, equipment, unpriced } = suitCost(unit, priceOf);
  const suit = frame + armorPoint * (unit.armorPerTrooper ?? 0);
  // Structure multiplier and training (BACC:110-119).
  const clan = unit.clanChassis || unit.techBase === 'CLAN';
  const trained = clan ? suit * 1.1 + 200_000 : suit + 150_000;
  return {
    total: wholeCents((trained + equipment) * unit.squadSize),
    unpriced: [...unpriced],
  };
}

/**
 * What a squad pays to replace a lost suit and to patch armor. MekHQ e7adc2c6f
 * prices a suit without training or the Clan multiplier
 * (parts/BattleArmorSuit.java `initializeExtraCostsAndTons` reads
 * BattleArmor.java:1175 `getAlternateCost`) and armor by the point
 * (parts/BAArmor.java `getPointCost`). `suit` is without its armor, which a
 * repair orders by the point. Undefined for a suit that cannot be priced whole.
 */
export function battleArmorPartCost(
  design: object,
  priceOf: EquipmentPriceLookup,
): { readonly suit: number; readonly armorPoint: number } | undefined {
  const { frame, armorPoint, equipment, unpriced } = suitCost(
    design as IBattleArmorCostUnit,
    priceOf,
  );
  return unpriced.length > 0
    ? undefined
    : { suit: wholeCents(frame + equipment), armorPoint };
}
