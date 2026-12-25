/**
 * The price of a BattleMech without its weapons and equipment. Every rate is
 * MegaMek's at 48fcb2f64; "MCC" below is common/cost/MekCostCalculator.java.
 */
import {
  mapEngineType,
  mapGyroType,
  mapHeatSinkType,
  mapTechBase,
  resolveArmorType,
} from '@/services/units/unitLoaderService/componentMappers';
import {
  type ArmorDefinition,
  ArmorTypeEnum,
  getArmorDefinition,
  getUniformArmorMassType,
} from '@/types/construction/ArmorType';
import {
  CockpitType,
  getNativeCockpitType,
} from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import {
  InternalStructureType,
  mapSerializedStructureType,
} from '@/types/construction/InternalStructureType';
import { isSuperHeavy } from '@/utils/construction/constructionRules/tonnage';
import { roundStandardConstructionMass } from '@/utils/construction/roundedMass';

import {
  isSystemSlot,
  type IMechCostSlot,
  type IMechCostUnit,
} from './mechCostSlots';

/** MCC:54-78. */
export const COCKPIT_COST: Readonly<Record<CockpitType, number>> = {
  [CockpitType.STANDARD]: 200_000,
  [CockpitType.SMALL]: 175_000,
  [CockpitType.COMMAND_CONSOLE]: 700_000,
  [CockpitType.TORSO_MOUNTED]: 750_000,
  [CockpitType.PRIMITIVE]: 200_000,
  [CockpitType.INDUSTRIAL]: 100_000,
  [CockpitType.SUPER_HEAVY]: 300_000,
  [CockpitType.INTERFACE]: 200_000,
  [CockpitType.VRRP]: 1_250_000,
  [CockpitType.PRIMITIVE_INDUSTRIAL]: 100_000,
  [CockpitType.DUAL]: 40_000,
  [CockpitType.TRIPOD]: 400_000,
  [CockpitType.QUADVEE]: 375_000,
  [CockpitType.SUPER_HEAVY_TRIPOD]: 500_000,
  [CockpitType.SUPER_HEAVY_INDUSTRIAL]: 200_000,
  [CockpitType.SUPER_HEAVY_COMMAND_CONSOLE]: 800_000,
  [CockpitType.SMALL_COMMAND_CONSOLE]: 675_000,
  [CockpitType.TRIPOD_INDUSTRIAL]: 300_000,
  [CockpitType.SUPER_HEAVY_TRIPOD_INDUSTRIAL]: 400_000,
};

/** common/equipment/Engine.java:769-785, before the large engine doubling. */
const ENGINE_BASE_COST: Readonly<Record<EngineType, number>> = {
  [EngineType.ICE]: 1_250,
  [EngineType.STANDARD]: 5_000,
  [EngineType.XL_IS]: 20_000,
  [EngineType.XL_CLAN]: 20_000,
  [EngineType.XXL]: 100_000,
  [EngineType.XXL_CLAN]: 100_000,
  [EngineType.COMPACT]: 10_000,
  [EngineType.LIGHT]: 15_000,
  [EngineType.FUEL_CELL]: 3_500,
  [EngineType.FISSION]: 7_500,
};

/** MCC:95-103: the price per started 100 points of walk MP x tonnage. */
export const GYRO_COST: Readonly<Record<GyroType, number>> = {
  [GyroType.STANDARD]: 300_000,
  [GyroType.XL]: 750_000 * 0.5,
  [GyroType.COMPACT]: 400_000 * 1.5,
  [GyroType.HEAVY_DUTY]: 500_000 * 2,
  [GyroType.SUPERHEAVY]: 500_000 * 2,
  [GyroType.NONE]: 0,
};

/** MCC:197-218: price per ton of the unit, [normal, superheavy]. */
const STRUCTURE_COST: Readonly<
  Record<InternalStructureType, readonly [number, number]>
> = {
  [InternalStructureType.STANDARD]: [400, 4_000],
  [InternalStructureType.INDUSTRIAL]: [300, 3_000],
  [InternalStructureType.ENDO_STEEL_IS]: [1_600, 16_000],
  [InternalStructureType.ENDO_STEEL_CLAN]: [1_600, 16_000],
  [InternalStructureType.COMPOSITE]: [1_600, 1_600],
  [InternalStructureType.ENDO_COMPOSITE]: [3_200, 6_400],
  [InternalStructureType.REINFORCED]: [6_400, 0],
};

/**
 * One location's frame: a tenth of the unit's structure and muscle, whichever
 * location it is (MekHQ e7adc2c6f parts/meks/MekLocation.java:242-247).
 */
export const frameCost = (
  type: InternalStructureType,
  tripleStrength: boolean,
  tonnage: number,
): number =>
  0.1 * (STRUCTURE_COST[type][0] + (tripleStrength ? 16_000 : 2_000)) * tonnage;

/** A mapper falls back to Standard; say so unless the file asked for it. */
export function fellBack(mapped: boolean, source: string): boolean {
  return mapped && !/standard|fusion|single/i.test(source);
}

export function cockpitCost(
  unit: IMechCostUnit,
  unpriced: Set<string>,
): number {
  const type = getNativeCockpitType(unit.cockpit ?? '');
  if (type === undefined) {
    unpriced.add(`cockpit ${unit.cockpit ?? 'unknown'}`);
    return 0;
  }
  return isSuperHeavy(unit.tonnage) && type === CockpitType.COMMAND_CONSOLE
    ? COCKPIT_COST[CockpitType.SUPER_HEAVY_COMMAND_CONSOLE]
    : COCKPIT_COST[type];
}

/** MCC:86-88. A myomer item replaces the whole musculature price. */
function musculatureCost(
  unit: IMechCostUnit,
  slots: readonly IMechCostSlot[],
): number {
  const has = (key: string) => slots.some((slot) => slot.key === key);
  const perTon =
    has('issupercooledmyomer') || has('riscsupercooledmyomer')
      ? 10_000
      : has('triplestrengthmyomer')
        ? 16_000
        : has('prototypetriplestrengthmyomer')
          ? 32_000
          : has('industrialtriplestrengthmyomer') || isSuperHeavy(unit.tonnage)
            ? 12_000
            : 2_000;
  return perTon * unit.tonnage;
}

/**
 * MCC:89,197-218. MegaMek prices the whole structure on the unit's own tonnage
 * and one structure type, the one the file records, so locations of another
 * type or tonnage change nothing (common/loaders/MtfFile.java:370-385,
 * common/units/Mek.java:969-974).
 */
export function mechStructureCost(
  unit: IMechCostUnit,
  slots: readonly IMechCostSlot[],
  unpriced: Set<string>,
): number {
  const source = unit.structure?.type;
  if (source === undefined) {
    unpriced.add('internal structure');
    return 0;
  }
  const type = mapSerializedStructureType(source, mapTechBase(unit.techBase));
  if (fellBack(type === InternalStructureType.STANDARD, source)) {
    unpriced.add(`internal structure ${source}`);
    return 0;
  }
  const prototypeEndo = slots.some((s) => s.key === 'isendosteelprototype');
  const perTon = prototypeEndo
    ? 4_800
    : STRUCTURE_COST[type][isSuperHeavy(unit.tonnage) ? 1 : 0];
  return perTon * unit.tonnage * (unit.configuration === 'Tripod' ? 1.2 : 1);
}

/** common/units/Mek.java:4067-4094, BipedMek/QuadMek/TripodMek leg costs. */
function actuatorCost(
  unit: IMechCostUnit,
  slots: readonly IMechCostSlot[],
): number {
  const arm = (location: string, key: string) =>
    slots.some((s) => s.location === location && s.key === key);
  const arms = ['LEFT_ARM', 'RIGHT_ARM'].reduce(
    (sum, location) =>
      sum +
      (arm(location, 'upperarmactuator') ? 100 : 0) +
      (arm(location, 'lowerarmactuator') ? 50 : 0) +
      (arm(location, 'handactuator') ? 80 : 0),
    0,
  );
  const configuration = unit.configuration ?? 'Biped';
  const legs = configuration.startsWith('Quad')
    ? 4
    : configuration === 'Tripod'
      ? 3
      : 2;
  return (
    unit.tonnage * (arms + legs * 350) * (isSuperHeavy(unit.tonnage) ? 2 : 1)
  );
}

/** MCC:92-94; a vehicle's engine costs the same (CombatVehicleCostCalculator). */
export function engineCost(
  unit: Pick<IMechCostUnit, 'engine' | 'techBase' | 'tonnage'>,
  unpriced: Set<string>,
): number {
  const source = unit.engine?.type;
  if (!unit.engine || source === undefined) {
    unpriced.add('engine');
    return 0;
  }
  const type = mapEngineType(source, mapTechBase(unit.techBase));
  if (fellBack(type === EngineType.STANDARD, source)) {
    unpriced.add(`engine ${source}`);
    return 0;
  }
  const base = ENGINE_BASE_COST[type] * (unit.engine.rating > 400 ? 2 : 1);
  return (base * unit.engine.rating * unit.tonnage) / 75;
}

/** MCC:95-103. */
export function gyroCost(unit: IMechCostUnit, unpriced: Set<string>): number {
  const source = unit.gyro?.type;
  const walk = unit.movement?.walk;
  if (source === undefined || walk === undefined) {
    unpriced.add('gyro');
    return 0;
  }
  const type = mapGyroType(source);
  if (fellBack(type === GyroType.STANDARD, source)) {
    unpriced.add(`gyro ${source}`);
    return 0;
  }
  return GYRO_COST[type] * Math.ceil((walk * unit.tonnage) / 100);
}

/**
 * MCC:104-118. Jump MP is the file's own number (MtfFile.java:364), one less
 * with modular armor (Entity.java:4112-4118). The first jet decides the rate;
 * prototype improved jets pay the standard one (Mek.java:2015-2031). A booster
 * is paid here and not again as equipment.
 */
function jumpCost(
  unit: IMechCostUnit,
  slots: readonly IMechCostSlot[],
): number {
  const booster =
    slots.find((s) => s.key.startsWith('mechanicaljumpbooster'))?.size ?? 0;
  const boosterCost = booster * booster * unit.tonnage * 150;
  const umu = slots.filter((s) => s.key === 'umu').length;
  if (umu) return umu * umu * unit.tonnage * 200 + boosterCost;
  const modular = slots.some((s) => s.key.endsWith('modulararmor'));
  const mp = Math.max(0, (unit.movement?.jump ?? 0) - (modular ? 1 : 0));
  const jet = slots.find((s) => s.key.includes('jumpjet'))?.key ?? '';
  const improved = jet.includes('improved') && !jet.includes('prototype');
  return mp * mp * unit.tonnage * (improved ? 500 : 200) + boosterCost;
}

/**
 * MCC:119-123. Inherited from MegaMek: a mek with fewer than ten single heat
 * sinks gets a negative line. Every compact sink also costs 3000 as an item
 * (MiscType.java:6960-6991), and one double compact item makes the line count
 * double sinks (Mek.java:4560-4569).
 */
function heatSinkCost(
  unit: IMechCostUnit,
  slots: readonly IMechCostSlot[],
  unpriced: Set<string>,
): number {
  if (!unit.heatSinks) {
    unpriced.add('heat sinks');
    return 0;
  }
  const { type: source, count } = unit.heatSinks;
  const type = mapHeatSinkType(source);
  if (fellBack(type === HeatSinkType.SINGLE, source)) {
    unpriced.add(`heat sinks ${source}`);
    return 0;
  }
  const compact = type === HeatSinkType.COMPACT;
  const double = compact
    ? slots.some((slot) => slot.key === '2compactheatsinks')
    : type !== HeatSinkType.SINGLE;
  const items = compact ? 3_000 * count : 0;
  return items + (double ? 6_000 * count : 2_000 * (count - 10));
}

/**
 * MegaMek's armor type numbers found on patchwork units
 * (common/equipment/EquipmentType.java:85-100).
 */
function patchworkArmorType(
  code: number | undefined,
  techBase: string,
): ArmorTypeEnum | undefined {
  // Ferro-fibrous is the one of these whose points per ton differ by technology.
  if (code === 1) {
    if (techBase === 'INNER_SPHERE') return ArmorTypeEnum.FERRO_FIBROUS_IS;
    return techBase === 'CLAN' ? ArmorTypeEnum.FERRO_FIBROUS_CLAN : undefined;
  }
  const types: Readonly<Record<number, ArmorTypeEnum>> = {
    0: ArmorTypeEnum.STANDARD,
    2: ArmorTypeEnum.REACTIVE,
    3: ArmorTypeEnum.REFLECTIVE,
    4: ArmorTypeEnum.HARDENED,
    15: ArmorTypeEnum.HEAVY_INDUSTRIAL,
  };
  return code === undefined ? undefined : types[code];
}

/** Front and rear points of one location's allocation. */
function locationPoints(
  value: number | { readonly front: number; readonly rear: number },
): number {
  return typeof value === 'number' ? value : value.front + value.rear;
}

/**
 * MCC:139-142: each location's points at its own armor's price, with no
 * rounding (common/units/Entity.java:13133-13137). Undefined when a location's
 * armor cannot be told.
 */
function patchworkArmorCost(
  unit: Pick<IMechCostUnit, 'armor' | 'techBase'>,
): number | undefined {
  let cost = 0;
  const { allocation, typeByLocation } = unit.armor ?? {};
  if (!allocation || !typeByLocation) return undefined;
  for (const [location, value] of Object.entries(allocation)) {
    const type = patchworkArmorType(typeByLocation[location], unit.techBase);
    const definition = type && getArmorDefinition(type);
    if (!definition) return undefined;
    cost +=
      (locationPoints(value) / definition.pointsPerTon) *
      definition.costMultiplier *
      10_000;
  }
  return cost;
}

/**
 * The definition of an armor that is not patchwork; undefined when the name
 * only fell back to Standard.
 */
export function armorDefinitionOf(
  source: string,
  techBase: string,
): ArmorDefinition | undefined {
  // Industrial, primitive and the other source-only armors resolve by tag.
  const type = getUniformArmorMassType(
    resolveArmorType(source, mapTechBase(techBase)) ?? ArmorTypeEnum.STANDARD,
    source,
  );
  return fellBack(type === ArmorTypeEnum.STANDARD, source)
    ? undefined
    : getArmorDefinition(type);
}

/** MCC:139-145; weight from common/units/Entity.java:13145-13165. */
export function armorCost(
  unit: Pick<IMechCostUnit, 'armor' | 'techBase'>,
  unpriced: Set<string>,
): number {
  const source = unit.armor?.type ?? 'unknown';
  if (/patchwork/i.test(source)) {
    const cost = patchworkArmorCost(unit);
    if (cost === undefined) unpriced.add(`armor ${source}`);
    return cost ?? 0;
  }
  const definition = armorDefinitionOf(source, unit.techBase);
  const allocation = unit.armor?.allocation;
  if (!definition || !allocation) {
    unpriced.add(`armor ${source}`);
    return 0;
  }
  const points = Object.values(allocation).reduce<number>(
    (sum, value) => sum + locationPoints(value),
    0,
  );
  // Standard armor costs 10000 a ton (common/equipment/ArmorType.java).
  const perTon = definition.costMultiplier * 10_000;
  return (
    roundStandardConstructionMass(points / definition.pointsPerTon) * perTon
  );
}

/**
 * Everything but weapons, equipment, ammunition and structure: cockpit, life
 * support, sensors, musculature, actuators, engine, gyro, jump jets, heat
 * sinks, full head ejection, armored system slots and armor (MCC:83-145).
 */
export function mechSystemCost(
  unit: IMechCostUnit,
  slots: readonly IMechCostSlot[],
  unpriced: Set<string>,
): number {
  return (
    cockpitCost(unit, unpriced) +
    50_000 +
    2_000 * unit.tonnage +
    musculatureCost(unit, slots) +
    actuatorCost(unit, slots) +
    engineCost(unit, unpriced) +
    gyroCost(unit, unpriced) +
    jumpCost(unit, slots) +
    heatSinkCost(unit, slots, unpriced) +
    // MCC:124.
    (unit.fullHeadEjection ? 1_725_000 : 0) +
    150_000 * slots.filter((s) => s.armored && isSystemSlot(s)).length +
    armorCost(unit, unpriced)
  );
}
