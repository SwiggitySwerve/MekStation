import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { resolveUnitChassisTechBase } from '@/types/construction/TechBaseConfiguration';
/**
 * The price of a BattleMech's weapons, equipment, ammunition and Clan CASE:
 * common/cost/CostCalculator.java:117-191 at MegaMek 48fcb2f64. Items are read
 * from the critical slots, which carry each mount's tech base and every bin.
 */
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import {
  calculatePhysicalWeaponWeight,
  PhysicalWeaponType,
} from '@/types/equipment/PhysicalWeaponTypes';
import { isNonExplosiveAmmo } from '@/utils/construction/battleValueExplosivePenalties';
import {
  getEquipmentCritEntries,
  isSuperHeavy,
} from '@/utils/construction/constructionRules/tonnage';
import {
  getAmmunitionEntry,
  getAmmunitionWeightEntry,
  getEquipmentEntry,
} from '@/utils/construction/equipmentBV/resolution';
import {
  countsTowardTargetingComputer,
  targetingComputerTonnage,
} from '@/utils/construction/targetingComputerMass';
import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';
import { calculateEnhancementWeight } from '@/utils/equipment/enhancementEquipmentUtils';

import type { EquipmentPriceLookup } from './priceLookup';

import {
  isSystemSlot,
  type IMechCostSlot,
  type IMechCostUnit,
} from './mechCostSlots';

/**
 * Slots that add no equipment price: armor and structure crits, and the heat
 * sinks, jump jets and myomer priced as systems. Cargo and liquid storage cost
 * nothing (common/equipment/MiscType.java createCargo, createLiquidCargo).
 */
const PRICED_ELSEWHERE =
  /^(is|clan)(endo|ferro|lightferro|heavyferro|stealth|reactive|reflective|antipenetrative|heatdissipating|ballisticreinforced|impactresistant|hardened)|heatsinks?(prototype)?$|jumpjet|^umu$|myomer$|^issupercooledmyomer$|^cargo|^liquidstorage/;

const AMMUNITION = /ammo|pods$|^coolantpod$/;

/** Weapons and equipment MegaMek flags explosive, which Clan CASE covers. */
const EXPLOSIVE_ITEM =
  /gauss|hag\d|magshot|sbgr|improved\w*heavy\w*laser|hyperlaser|ppccapacitor|blueshield|boobytrap|emergencycoolant/;

/** Items installed once however many locations their slots are spread over. */
const ONE_PER_UNIT =
  /masc$|^supercharger$|targetingcomputer$|partialwing$|^tracks$|^quadveewheels$|^environmentalsealingmech$|^blueshield|signaturesystem$|^chameleon|^mechanicaljumpbooster/;

/**
 * The catalog item of one slot name. A torpedo tube is sized and priced as the
 * missile launcher it is built as; the catalog's torpedo records give the
 * LRT 10, LRT 15 and SRT 6 too few critical slots.
 */
function catalogItem(token: string) {
  return getEquipmentEntry(token.replace(/^([LS]R)T /, '$1M '));
}

interface IVariableContext {
  readonly unit: IMechCostUnit;
  readonly location: string;
  readonly size: number | undefined;
  /** Tons of weapons a targeting computer aims. */
  readonly aimedTons: number;
}

/**
 * Prices that depend on the unit (MiscType.java:907-1086 at 48fcb2f64), by slot
 * name. The engine's own variable formulas differ from MegaMek for MASC, the
 * supercharger and several physical weapons, so they are not used.
 */
const VARIABLE_PRICES: ReadonlyArray<
  readonly [RegExp, (context: IVariableContext) => number]
> = [
  [/^ismasc$/, ({ unit }) => mascPrice(unit, 20)],
  [/^clmasc$/, ({ unit }) => mascPrice(unit, 25)],
  [/^supercharger$/, ({ unit }) => (unit.engine?.rating ?? 0) * 10_000],
  [
    /^istargetingcomputer$/,
    ({ aimedTons }) => 10_000 * targetingComputerTonnage(aimedTons, false),
  ],
  [
    /^cltargetingcomputer$/,
    ({ aimedTons }) => 10_000 * targetingComputerTonnage(aimedTons, true),
  ],
  [/^hatchet$/, ({ unit }) => weaponTons('HATCHET', unit) * 5_000],
  [/^sword$/, ({ unit }) => weaponTons('SWORD', unit) * 10_000],
  [
    /^retractableblade$/,
    ({ unit }) => (1 + Math.ceil(unit.tonnage / 20)) * 10_000,
  ],
  [/^(is)?lance$/, ({ unit }) => Math.ceil(unit.tonnage * 150)],
  [/^spikes$/, ({ unit }) => Math.ceil(unit.tonnage * 50)],
  [/^(is)?claw$/, ({ unit }) => Math.ceil(unit.tonnage * 200)],
  [/^talons$/, ({ unit }) => weaponTons('TALONS', unit) * 300],
  [
    /^(is)?aes$/,
    ({ unit, location }) =>
      Math.ceil(unit.tonnage * (location.includes('LEG') ? 700 : 500)),
  ],
  [/^ispartialwing$/, ({ unit }) => wingPrice(unit, TechBase.INNER_SPHERE)],
  [/^clpartialwing$/, ({ unit }) => wingPrice(unit, TechBase.CLAN)],
  [/^environmentalsealingmech$/, ({ unit }) => 225 * unit.tonnage],
  [/^tracks$/, ({ unit }) => trackPrice(unit, 500)],
  [/^quadveewheels$/, ({ unit }) => trackPrice(unit, 750)],
  [/^communicationsequipment/, ({ size }) => (size ?? 0) * 10_000],
  [
    /^mechanicaljumpbooster/,
    ({ unit }) =>
      unit.tonnage >= 80
        ? 300_000
        : unit.tonnage >= 60
          ? 150_000
          : unit.tonnage >= 40
            ? 75_000
            : 50_000,
  ],
];

/** What a physical weapon weighs on this unit; several are priced by the ton. */
function weaponTons(
  type: keyof typeof PhysicalWeaponType,
  unit: IMechCostUnit,
): number {
  return calculatePhysicalWeaponWeight(PhysicalWeaponType[type], unit.tonnage);
}

function mascPrice(unit: IMechCostUnit, divisor: number): number {
  return (
    (unit.engine?.rating ?? 0) * Math.round(unit.tonnage / divisor) * 1_000
  );
}

function wingPrice(unit: IMechCostUnit, techBase: TechBase): number {
  const tons = calculateEnhancementWeight(
    MovementEnhancementType.PARTIAL_WING,
    unit.tonnage,
    techBase,
    0,
  );
  return Math.ceil(tons * 50_000);
}

function trackPrice(unit: IMechCostUnit, rate: number): number {
  return Math.ceil((rate * (unit.engine?.rating ?? 0) * unit.tonnage) / 75);
}

/** All slots of one name, and how many separate mounts they make. */
interface IMountGroup {
  readonly first: IMechCostSlot;
  readonly slots: readonly IMechCostSlot[];
  readonly mounts: number;
}

/**
 * Group equipment slots by name. A fixed size item is its slot count divided by
 * its size, so a weapon split over two locations stays one mount; an item whose
 * catalog size varies or is unknown counts once in each location.
 */
function mountGroups(
  unit: IMechCostUnit,
  slots: readonly IMechCostSlot[],
): readonly IMountGroup[] {
  const byName = new Map<string, IMechCostSlot[]>();
  for (const slot of slots) {
    const group = byName.get(slot.key);
    if (group) group.push(slot);
    else byName.set(slot.key, [slot]);
  }
  return Array.from(byName.values(), (group) => {
    const first = group[0];
    const size = catalogItem(first.token)?.criticalSlots ?? 0;
    const mounts = ONE_PER_UNIT.test(first.key)
      ? 1
      : size > 0
        ? Math.ceil(
            group.length /
              getEquipmentCritEntries(size, isSuperHeavy(unit.tonnage)),
          )
        : new Set(group.map((slot) => slot.location)).size;
    return { first, slots: group, mounts };
  });
}

/** Tons of installed weapons a targeting computer aims. */
function aimedTons(groups: readonly IMountGroup[]): number {
  return groups.reduce((sum, { first, mounts }) => {
    const entry = catalogItem(first.token);
    if (!entry || !isFireWeaponCategory(entry.category)) return sum;
    return countsTowardTargetingComputer(
      entry.id,
      EquipmentCategory.ENERGY_WEAPON,
    )
      ? sum + (entry.weight ?? 0) * mounts
      : sum;
  }, 0);
}

/**
 * The single shot that comes with a one-shot launcher is a bin of its own
 * (common/units/Entity.java:5119-5165). Rocket bins are not in the catalog:
 * AmmoType.java:10351,10381,10410.
 */
function oneShotAmmoPrice(
  { token }: IMechCostSlot,
  priceOf: EquipmentPriceLookup,
): number | undefined | 'not one-shot' {
  const rocket = /^RL(10|15|20)$/i.exec(token)?.[1];
  if (rocket) return Number(rocket) * 100;
  if (/RocketLauncher\d+Prototype/i.test(token)) return undefined;
  if (!/OS$|\((I-?)?OS\)/.test(token)) return 'not one-shot';
  const id = /streak.*srm/i.test(token)
    ? 'streak-srm-ammo'
    : /srm|srt/i.test(token)
      ? 'ammo-srm-2'
      : /lrm|lrt/i.test(token)
        ? 'ammo-lrm-5'
        : /narc/i.test(token)
          ? 'narc-ammo'
          : undefined;
  return id === undefined ? undefined : priceOf(id, 'ammunition');
}

/** One bin per slot; a superheavy slot's two bins arrive as two slots. */
function ammunitionCost(
  bins: readonly IMechCostSlot[],
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
  explosive: Set<string>,
): number {
  let cost = 0;
  for (const bin of bins) {
    const entry =
      getAmmunitionWeightEntry(bin.token) ?? getAmmunitionEntry(bin.token);
    const price = entry && priceOf(entry.id, 'ammunition');
    if (price) cost += price;
    else unpriced.add(bin.token);
    if (!isNonExplosiveAmmo(`${bin.token} ${entry?.id ?? ''}`))
      explosive.add(bin.location);
  }
  return cost;
}

/** Every weapon and equipment mount, with armored mounts and one-shot bins. */
function itemCost(
  unit: IMechCostUnit,
  items: readonly IMechCostSlot[],
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
): number {
  const groups = mountGroups(unit, items);
  const tons = aimedTons(groups);
  let cost = 0;
  for (const { first, slots, mounts } of groups) {
    const variable = VARIABLE_PRICES.find(([name]) => name.test(first.key));
    const entry = catalogItem(first.token);
    const armored = 150_000 * slots.filter((slot) => slot.armored).length;
    if (variable) {
      const locations = ONE_PER_UNIT.test(first.key)
        ? [first.location]
        : Array.from(new Set(slots.map((slot) => slot.location)));
      for (const location of locations) {
        cost += variable[1]({
          unit,
          location,
          size: first.size,
          aimedTons: tons,
        });
      }
      cost += armored;
      continue;
    }
    const price = entry && priceOf(entry.id, 'equipment');
    if (!entry || !price) {
      unpriced.add(first.token);
      continue;
    }
    cost += price * mounts;
    // Only weapons and variable items pay for armor
    // (WeaponType.java:2608-2617; MiscType.java:1076-1083).
    if (isFireWeaponCategory(entry.category)) cost += armored;
    const shot = oneShotAmmoPrice(first, priceOf);
    if (shot === undefined) unpriced.add(`${first.token} one-shot ammunition`);
    else if (shot !== 'not one-shot') cost += shot * mounts;
  }
  return cost;
}

/**
 * A Clan chassis, or a mek carrying Clan CASE, pays 50000 for each location
 * with something explosive beyond the CASE it mounts
 * (common/units/Mek.java:4044-4065, CostCalculator.java:184-191). Opted-out
 * locations are not recorded in unit files.
 */
function clanCaseCost(
  unit: IMechCostUnit,
  slots: readonly IMechCostSlot[],
  explosive: ReadonlySet<string>,
): number {
  const clanChassis =
    unit.techBase === 'CLAN' ||
    resolveUnitChassisTechBase('battlemechs', unit) === TechBase.CLAN;
  if (!clanChassis && !slots.some((s) => s.key === 'clcase')) return 0;
  const mounted = slots.filter((s) => /^(is|cl)case$/.test(s.key)).length;
  return 50_000 * Math.max(0, explosive.size - mounted);
}

/**
 * Weapons, equipment, ammunition and implicit Clan CASE. Names every item it
 * cannot price in `unpriced`.
 */
export function mechEquipmentCost(
  unit: IMechCostUnit,
  slots: readonly IMechCostSlot[],
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
): number {
  const equipment = slots.filter(
    (slot) => !isSystemSlot(slot) && !PRICED_ELSEWHERE.test(slot.key),
  );
  const explosive = new Set(
    equipment
      .filter((slot) => EXPLOSIVE_ITEM.test(slot.key))
      .filter((slot) => !AMMUNITION.test(slot.key))
      .map((slot) => slot.location),
  );
  return (
    itemCost(
      unit,
      equipment.filter((slot) => !AMMUNITION.test(slot.key)),
      priceOf,
      unpriced,
    ) +
    ammunitionCost(
      equipment.filter((slot) => AMMUNITION.test(slot.key)),
      priceOf,
      unpriced,
      explosive,
    ) +
    clanCaseCost(unit, slots, explosive)
  );
}
