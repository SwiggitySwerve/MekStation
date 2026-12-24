import { standardEquipmentCost } from '@/services/equipment/EquipmentCalculatorService';
import { resolveUnitChassisTechBase } from '@/types/construction/TechBaseConfiguration';
/**
 * The price of a BattleMech's weapons, equipment, ammunition and Clan CASE:
 * common/cost/CostCalculator.java:117-191 at MegaMek 48fcb2f64. Items are read
 * from the critical slots, which carry each mount's tech base and every bin.
 */
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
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
import { techRouteId } from '@/utils/construction/equipmentBVCatalogData';
import { countsTowardTargetingComputer } from '@/utils/construction/targetingComputerMass';
import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';
import { ceilComponentTons } from '@/utils/physical/weightUtils';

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

export const AMMUNITION = /ammo|pods$|^coolantpod$|c3sensors$/;

/** Weapons and equipment MegaMek flags explosive, which Clan CASE covers. */
export const EXPLOSIVE_ITEM =
  /gauss|hag\d|magshot|sbgr|improved\w*heavy\w*laser|hyperlaser|ppccapacitor|blueshield|boobytrap|emergencycoolant/;

/** Items installed once however many locations their slots are spread over. */
const ONE_PER_UNIT =
  /masc$|^supercharger$|targetingcomputer$|partialwing$|^tracks$|^quadveewheels$|^environmentalsealingmech$|^blueshield|signaturesystem$|^chameleon|^mechanicaljumpbooster|^ramplate$/;

/**
 * The catalog item of one slot name. "LRT 15" names one launcher on a Clan
 * 'Mech and another, larger one elsewhere. The slot reader takes a dumper's
 * direction for a mount mark; all four directions cost the same.
 */
export function catalogItem(
  token: string,
  unit: Pick<IMechCostUnit, 'techBase'>,
) {
  const name = token === 'Dumper' ? 'Dumper (Rear)' : token;
  return getEquipmentEntry(techRouteId(name, unit.techBase === 'CLAN') ?? name);
}

interface IVariableContext {
  readonly unit: IMechCostUnit;
  readonly location: string;
  readonly size: number | undefined;
  /** Tons of weapons a targeting computer aims. */
  readonly aimedTons: number;
  /** Tons in the turret at a location; undefined when a weight is unknown. */
  readonly turretTons: (location: string) => number | undefined;
}

/** A price, or undefined when the unit file does not give what it needs. */
type VariablePrice = (context: IVariableContext) => number | undefined;

/** The engine's formula price of one item on this unit. */
function formulaPrice(
  id: Parameters<typeof standardEquipmentCost>[0],
  unit: IMechCostUnit,
  techBase?: TechBase,
  aimed = 0,
): number {
  return standardEquipmentCost(
    id,
    {
      tonnage: unit.tonnage,
      engineRating: unit.engine?.rating ?? 0,
      directFireWeaponTonnage: aimed,
    },
    techBase,
  );
}

/**
 * Prices that depend on the unit (MiscType.java:907-1086 at 48fcb2f64), by slot
 * name. Those with an engine formula come from VARIABLE_EQUIPMENT_FORMULAS.
 */
const VARIABLE_PRICES: ReadonlyArray<readonly [RegExp, VariablePrice]> = [
  [/^ismasc$/, ({ unit }) => formulaPrice('masc-is', unit)],
  [/^clmasc$/, ({ unit }) => formulaPrice('masc-clan', unit)],
  [/^supercharger$/, ({ unit }) => formulaPrice('supercharger', unit)],
  [
    /^istargetingcomputer$/,
    ({ unit, aimedTons }) =>
      formulaPrice('targeting-computer-is', unit, undefined, aimedTons),
  ],
  [
    /^cltargetingcomputer$/,
    ({ unit, aimedTons }) =>
      formulaPrice('targeting-computer-clan', unit, undefined, aimedTons),
  ],
  [/^hatchet$/, ({ unit }) => formulaPrice('hatchet', unit)],
  [/^sword$/, ({ unit }) => formulaPrice('sword', unit)],
  [/^retractableblade$/, ({ unit }) => formulaPrice('retractable-blade', unit)],
  [/^(is)?lance$/, ({ unit }) => formulaPrice('lance', unit)],
  [/^spikes$/, ({ unit }) => Math.ceil(unit.tonnage * 50)],
  [/^(is)?claw$/, ({ unit }) => formulaPrice('claw', unit)],
  [/^talons$/, ({ unit }) => formulaPrice('talons', unit)],
  [
    /^(is)?aes$/,
    ({ unit, location }) =>
      Math.ceil(unit.tonnage * (location.includes('LEG') ? 700 : 500)),
  ],
  [
    /^ispartialwing$/,
    ({ unit }) => formulaPrice('partial-wing', unit, TechBase.INNER_SPHERE),
  ],
  [
    /^clpartialwing$/,
    ({ unit }) => formulaPrice('partial-wing', unit, TechBase.CLAN),
  ],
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
  // A turret costs 10000 a ton. A head turret is installed in the center torso
  // but carries the head's weapons (MiscType.java:544-567).
  [
    /^is(quad|shoulder|head)turret$/,
    ({ location, turretTons }) => {
      const tons = turretTons(location);
      return tons === undefined ? undefined : tons * 10_000;
    },
  ],
  // 10% of the unit's tons plus half a ton (MiscType.java:728).
  [
    /^isdroneoperatingsystem$/,
    ({ unit }) => (unit.tonnage / 10 + 0.5) * 10_000 + 5_000,
  ],
  // Not in the catalog (MiscType.java:12436).
  [/^lamfueltank$/, () => 200],
  // A tenth of the unit, to the next ton (MiscType.java:849).
  [/^ramplate$/, ({ unit }) => Math.ceil(unit.tonnage / 10) * 10_000],
];

/** MiscType.java:985-988: tracks and QuadVee wheels. */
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
  const byName = new Map<string, [IMechCostSlot, ...IMechCostSlot[]]>();
  for (const slot of slots) {
    const group = byName.get(slot.key);
    if (group) group.push(slot);
    else byName.set(slot.key, [slot]);
  }
  return Array.from(byName.values(), (group) => {
    const first = group[0];
    const size = catalogItem(first.token, unit)?.criticalSlots ?? 0;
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
function aimedTons(
  unit: IMechCostUnit,
  groups: readonly IMountGroup[],
): number {
  return groups.reduce((sum, { first, mounts }) => {
    const entry = catalogItem(first.token, unit);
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
 * A turret's weight: a tenth of the turreted weapons and equipment in its
 * location (head turrets: the head), up to the half ton. Ammunition and heat
 * sinks are not among `items` passed here (MiscType.java:544-567). Undefined
 * when the catalog lacks the weight of a turreted item.
 */
function turretTonnage(
  unit: IMechCostUnit,
  items: readonly IMechCostSlot[],
  location: string,
): number | undefined {
  const turreted = items.filter(
    (slot) => slot.turret && slot.location === location,
  );
  let tons = 0;
  for (const { first, mounts } of mountGroups(unit, turreted)) {
    const weight = catalogItem(first.token, unit)?.weight;
    if (weight === undefined) return undefined;
    tons += weight * mounts;
  }
  return ceilComponentTons(tons / 10, 'half-ton');
}

/**
 * The single shot that comes with a one-shot launcher is a bin of its own
 * (common/units/Entity.java:5119-5165). Rocket bins are not in the catalog:
 * AmmoType.java:10351,10381,10410. Prototype rocket launchers are one-shot
 * (weapons/prototypes/PrototypeRLWeapon.java:68-69) and take the same bins.
 */
export function oneShotAmmoPrice(
  { token }: Pick<IMechCostSlot, 'token'>,
  priceOf: EquipmentPriceLookup,
): number | undefined | 'not one-shot' {
  const rocket =
    /^(?:RL|(?:CL)?RocketLauncher(?=\d+Prototype))(10|15|20)(?:Prototype)?$/i.exec(
      token,
    )?.[1];
  if (rocket) return Number(rocket) * 100;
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

/**
 * Bins the catalog has no record of, by slot name: AmmoType.java:6143, 6165,
 * 13315, 12083, and the Artemis and cluster rounds MegaMek derives from
 * standard ones (10085, 10118, createCLArrowIVAmmo).
 */
const UNLISTED_BINS: Readonly<Record<string, number>> = {
  isfluidgunammo: 500,
  clfluidgunammo: 500,
  isammonailrivetfull: 300,
  clanammoscmortar4: 28_000,
  isammomml3lrmartemiscapable: 60_000,
  isammomml3srmartemiscapable: 54_000,
  clarrowivclusterammo: 10_000,
};

/** One bin per slot; a superheavy slot's two bins arrive as two slots. */
export function ammunitionCost(
  bins: readonly Pick<IMechCostSlot, 'key' | 'token' | 'location'>[],
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
  explosive: Set<string>,
): number {
  let cost = 0;
  for (const bin of bins) {
    const entry =
      getAmmunitionWeightEntry(bin.token) ?? getAmmunitionEntry(bin.token);
    const price = entry
      ? priceOf(entry.id, 'ammunition')
      : UNLISTED_BINS[bin.key];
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
  const tons = aimedTons(unit, groups);
  let cost = 0;
  for (const { first, slots, mounts } of groups) {
    const variable = VARIABLE_PRICES.find(([name]) => name.test(first.key));
    const entry = catalogItem(first.token, unit);
    const armored = 150_000 * slots.filter((slot) => slot.armored).length;
    if (variable) {
      const locations = ONE_PER_UNIT.test(first.key)
        ? [first.location]
        : Array.from(new Set(slots.map((slot) => slot.location)));
      for (const location of locations) {
        const price = variable[1]({
          unit,
          location,
          size: first.size,
          aimedTons: tons,
          turretTons: (turret) =>
            turretTonnage(
              unit,
              items,
              first.key === 'isheadturret' ? 'HEAD' : turret,
            ),
        });
        if (price === undefined) unpriced.add(first.token);
        else cost += price;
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
