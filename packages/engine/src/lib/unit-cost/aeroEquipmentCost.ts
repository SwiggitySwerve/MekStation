/**
 * What a fighter's mounts cost, with its bays added
 * (common/cost/CostCalculator.java:117-217 at MegaMek 48fcb2f64).
 */
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { resolveAerospaceVariableMass } from '@/utils/construction/aerospace/aerospaceVariableMass';
import { isNonExplosiveAmmo } from '@/utils/construction/battleValueExplosivePenalties';
import { countsTowardTargetingComputer } from '@/utils/construction/targetingComputerMass';

import type { EquipmentPriceLookup } from './priceLookup';

import { AMMUNITION, EXPLOSIVE_ITEM } from './mechEquipmentCost';
import {
  mountsCost,
  mountsOf,
  tonsOf,
  type IMountingUnit,
  type IUnitMount,
} from './mounts';
import { vehicleBayCost } from './vehicleBays';

/** The parts of a unit file that its equipment price is made from. */
export interface IAeroEquipmentUnit extends IMountingUnit {
  readonly tonnage: number;
  readonly transporters?: readonly string[];
}

/** Chassis changes are paid for in the chassis price, not as items. */
const CHASSIS_MOD = /chassis(mod)?$|^environmentalsealing$|^armoredchassis/;

/**
 * Items priced from their own weight on this unit: [C-bills a ton, plus]
 * (MiscType.java:908-909, :931-932, :1008-1011), keyed by mount name.
 */
const PRICED_BY_WEIGHT: Readonly<
  Record<string, readonly [id: string, perTon: number, plus: number]>
> = {
  mashequipment: ['mash-equipment', 10_000, 0],
  isdroneoperatingsystem: ['droneoperatingsystem', 10_000, 5_000],
  smartroboticcontrolsystem: ['smartroboticcontrolsystem', 10_000, 5_000],
  improvedsmartroboticcontrolsystem: [
    'improvedsmartroboticcontrolsystem',
    10_000,
    5_000,
  ],
  shieldedaerosrcs: ['shieldedaerosrcs', 12_500, 6_250],
  improvedshieldedaerosrcs: ['improvedshieldedaerosrcs', 12_500, 6_250],
  eliteshieldedaerosrcs: ['eliteshieldedaerosrcs', 12_500, 6_250],
};

/** Armor listed as an item; the armor price pays for it (CostCalculator.java:146). */
const ARMOR_ITEM =
  /^(is|cl|clan)?(vehicular)?(stealth|reflective|reactive|ferroaluminum|ferrolamellor|heavyferroaluminum|lightferroaluminum)(armor)?$/;

/** Weapons MegaMek counts for fire control that the catalog files elsewhere. */
const FIRE_CONTROL_EXTRA = /c3(boosted)?master|^(is|cl|clan)?(light)?tag$/;

/** The price of an item MegaMek prices from the unit; undefined otherwise. */
function variablePrice(
  { key }: IUnitMount,
  size: number,
  tonnage: number,
  mounts: readonly IUnitMount[],
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
): number | undefined {
  if (CHASSIS_MOD.test(key) || ARMOR_ITEM.test(key)) return 0;
  if (/flotationhull$/.test(key)) return 0;
  const weapons = mounts.filter(({ weapon }) => weapon);
  const byWeight = PRICED_BY_WEIGHT[key];
  if (byWeight) {
    const [id, perTon, plus] = byWeight;
    const mass = resolveAerospaceVariableMass(
      { id },
      { family: 'conventionalFighter', tonnage, size: size || undefined },
    );
    // Left to the caller, which names it as unpriced.
    return mass.kind === 'resolved' ? perTon * mass.weight + plus : undefined;
  }
  // MiscType.java:1030-1043: 5% or 10% of the weapons' price.
  const control = /^(basic|advanced)firecontrol$/.exec(key)?.[1];
  if (control) {
    const aimedAt = mounts.filter(
      (mount) => mount.weapon || FIRE_CONTROL_EXTRA.test(mount.key),
    );
    const total = aimedAt.reduce((sum, { entry, token }) => {
      const price = entry && priceOf(entry.id, 'equipment');
      if (!price) unpriced.add(token);
      return sum + (price ?? 0);
    }, 0);
    return Math.trunc(total * (control === 'basic' ? 0.05 : 0.1));
  }
  // MiscType.java:1046-1047.
  if (key === 'communicationsequipment') return size * 10_000;
  // MiscType.java:960-964.
  const computer = /^(is|cl)targetingcomputer$/.exec(key)?.[1];
  if (!computer) return undefined;
  const aimed = weapons.filter(
    ({ entry }) =>
      entry &&
      countsTowardTargetingComputer(entry.id, EquipmentCategory.ENERGY_WEAPON),
  );
  return (
    10_000 * Math.ceil(tonsOf(aimed, unpriced) / (computer === 'is' ? 4 : 5))
  );
}

/** The mounts of a file whose names may end in ":SIZE:n", with that size. */
export function aeroMounts(unit: IAeroEquipmentUnit): {
  readonly mounts: readonly IUnitMount[];
  readonly sizes: readonly number[];
} {
  const sizes = (unit.equipment ?? []).map(({ name }) =>
    Number(/:SIZE:([\d.]+)/i.exec(name)?.[1] ?? 0),
  );
  const mounts = mountsOf({
    ...unit,
    equipment: unit.equipment?.map(({ name, location }) => ({
      name: name.replace(/:SIZE:[\d.]+/i, ''),
      location,
    })),
  });
  return { mounts, sizes };
}

/**
 * The places a Clan fighter's explosives need CASE: one for each arc with an
 * explosive weapon and one more for everything else explosive, ammunition and
 * the shot of a one-shot launcher included (Aero.java:1811-1839).
 */
function caseLocations(mounts: readonly IUnitMount[]): number {
  const places = new Set<string>();
  for (const { key, token, location, weapon } of mounts) {
    if (AMMUNITION.test(key)) {
      if (!isNonExplosiveAmmo(token)) places.add('elsewhere');
      continue;
    }
    if (EXPLOSIVE_ITEM.test(key)) places.add(weapon ? location : 'elsewhere');
    if (/OS$|\((I-?)?OS\)/.test(token)) places.add('elsewhere');
  }
  return places.size;
}

/**
 * Weapons, equipment, ammunition, bays and, for a Clan fighter, the CASE it
 * carries without mounting it.
 */
export function aeroEquipmentCost(
  unit: IAeroEquipmentUnit,
  clan: boolean,
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
): number {
  const { mounts, sizes } = aeroMounts(unit);
  const items = mountsCost(
    mounts,
    (mount) =>
      variablePrice(
        mount,
        sizes[mounts.indexOf(mount)] ?? 0,
        unit.tonnage,
        mounts,
        priceOf,
        unpriced,
      ),
    priceOf,
    unpriced,
  );
  const cases = mounts.filter(({ key }) => /^(is|cl)case$/.test(key)).length;
  return (
    items +
    (clan ? 50_000 * Math.max(0, caseLocations(mounts) - cases) : 0) +
    vehicleBayCost(unit.transporters ?? [], clan, unpriced)
  );
}
