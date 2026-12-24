/**
 * The price of one part that depends on the unit it goes in: its armor,
 * structure, engine, gyro, cockpit, sensors, life support, actuators, jump
 * jets and the items MegaMek prices by the unit. Only BattleMechs are priced,
 * combat vehicles for armor and engine, and battle armor for suit and armor. MekHQ is at e7adc2c6f; "parts"
 * below is mekhq/campaign/parts.
 */
import type { IDesignTechnology } from '@/lib/finances/equipmentPrice';

import {
  mapGyroType,
  mapStructureType,
  mapTechBase,
  resolveArmorType,
} from '@/services/units/unitLoaderService/componentMappers';
import {
  unitPriceGroup,
  type IGroupedDesign,
} from '@/types/campaign/options/priceGroups';
import {
  ArmorTypeEnum,
  getArmorDefinition,
  getUniformArmorMassType,
} from '@/types/construction/ArmorType';
import {
  CockpitType,
  getNativeCockpitType,
} from '@/types/construction/CockpitType';
import { GyroType } from '@/types/construction/GyroType';
import {
  getStructurePoints,
  InternalStructureType,
} from '@/types/construction/InternalStructureType';
import { isSuperHeavy } from '@/utils/construction/constructionRules/tonnage';

import { battleArmorPartCost } from './battleArmorCost';
import { catalogPrice } from './catalogPrice';
import { mechCostSlots, type IMechCostUnit } from './mechCostSlots';
import { catalogItem, mechEquipmentCost } from './mechEquipmentCost';
import {
  COCKPIT_COST,
  engineCost,
  fellBack,
  GYRO_COST,
  STRUCTURE_COST,
} from './mechSystemCost';
import { VARIABLE_PRICES } from './mechVariablePrices';
import { isSuit, isSuitArmor } from './smallUnitParts';

/** A unit file or saved design; a field it lacks leaves its parts unpriced. */
export type IPartDesign = IDesignTechnology &
  IGroupedDesign &
  Partial<Omit<IMechCostUnit, 'techBase' | 'tonnage'>>;

/** A design whose tons are known, in the shape the unit cost rules read. */
type ISizedDesign = IMechCostUnit;

const words = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, ' ');

/** parts/meks/MekActuator.java:118-124: C-bills per ton of the unit. */
const ACTUATOR_COST: Readonly<Record<string, number>> = {
  'upper arm actuator': 100,
  'lower arm actuator': 50,
  'hand actuator': 80,
  'upper leg actuator': 150,
  'lower leg actuator': 80,
  'foot actuator': 120,
};

/** Location abbreviations, as `getStructurePoints` names them. */
const SHORT_NAMES: Readonly<Record<string, string>> = {
  hd: 'head',
  ct: 'centertorso',
  lt: 'torso',
  rt: 'torso',
  la: 'arm',
  ra: 'arm',
  ll: 'leg',
  rl: 'leg',
  cl: 'leg',
  fll: 'leg',
  frl: 'leg',
  rll: 'leg',
  rrl: 'leg',
};

/**
 * One point of the unit's own armor: MegaMek's price per ton of that type over
 * its points per ton (parts/Armor.java:135). Patchwork is not priced, because a
 * part does not say which location it is for.
 */
function armorPoint(unit: ISizedDesign): number | undefined {
  const source = unit.armor?.type;
  if (source === undefined || /patchwork/i.test(source)) return undefined;
  const type = getUniformArmorMassType(
    resolveArmorType(source, mapTechBase(unit.techBase)) ??
      ArmorTypeEnum.STANDARD,
    source,
  );
  if (fellBack(type === ArmorTypeEnum.STANDARD, source)) return undefined;
  const definition = getArmorDefinition(type);
  return (
    definition && (definition.costMultiplier * 10_000) / definition.pointsPerTon
  );
}

/**
 * One structure point of a location. MekHQ prices a whole location at a tenth
 * of the unit's structure and muscle (parts/meks/MekLocation.java:242-247);
 * tickets count points, so a point is that over the location's points. Sensors
 * and life support in a head are their own parts.
 */
function structurePoint(
  unit: ISizedDesign,
  location: string,
): number | undefined {
  const source = unit.structure?.type;
  if (source === undefined) return undefined;
  const type = mapStructureType(source, mapTechBase(unit.techBase));
  if (fellBack(type === InternalStructureType.STANDARD, source))
    return undefined;
  const name = location.replace(/[^a-z]/g, '');
  const points = getStructurePoints(unit.tonnage, SHORT_NAMES[name] ?? name);
  if (!points) return undefined;
  const tsm = mechCostSlots(unit).some((slot) =>
    slot.key.endsWith('triplestrengthmyomer'),
  );
  const whole =
    0.1 * (STRUCTURE_COST[type][0] + (tsm ? 16_000 : 2_000)) * unit.tonnage;
  return whole / points;
}

/** parts/meks/MekGyro.java:134-145, by the gyro's own tons (:96-98). */
function gyro(unit: ISizedDesign): number | undefined {
  const source = unit.gyro?.type;
  const walk = unit.movement?.walk;
  if (source === undefined || walk === undefined) return undefined;
  const type = mapGyroType(source);
  if (fellBack(type === GyroType.STANDARD, source)) return undefined;
  return GYRO_COST[type] * Math.ceil((walk * unit.tonnage) / 100);
}

/** parts/meks/MekCockpit.java:108-126. */
function cockpit(unit: ISizedDesign): number | undefined {
  const type = getNativeCockpitType(unit.cockpit ?? '');
  if (type === undefined) return undefined;
  return isSuperHeavy(unit.tonnage) && type === CockpitType.COMMAND_CONSOLE
    ? COCKPIT_COST[CockpitType.SUPER_HEAVY_COMMAND_CONSOLE]
    : COCKPIT_COST[type];
}

function engine(unit: ISizedDesign): number | undefined {
  const unpriced = new Set<string>();
  const cost = engineCost(unit, unpriced);
  return unpriced.size ? undefined : cost;
}

/**
 * An item MegaMek prices by the unit: what one mount of it adds to the price of
 * this unit's equipment.
 */
function variableItem(unit: ISizedDesign, part: string): number | undefined {
  const slots = mechCostSlots(unit);
  const name = words(part);
  const own = slots.filter(
    (slot) =>
      VARIABLE_PRICES.some(([pattern]) => pattern.test(slot.key)) &&
      (words(slot.token) === name ||
        catalogItem(slot.token, unit)?.id === part),
  );
  const [first] = own;
  if (!first) return undefined;
  const others = slots.filter((slot) => slot.key !== first.key);
  const one = own.filter((slot) => slot.location === first.location);
  const price = (list: typeof slots): number =>
    mechEquipmentCost(unit, list, catalogPrice, new Set());
  return price([...others, ...one]) - price(others) || undefined;
}

/**
 * C-bills for one of `part` on this unit, or undefined when the part or the
 * unit does not give a price. `part` is a catalog id or a slot name; armor is
 * `standard-armor-pt` and structure `internal-structure-<location>`, a point
 * each.
 */
export function systemPartCost(
  part: string,
  design: IPartDesign,
): number | undefined {
  if (isSuit(part) || isSuitArmor(part)) {
    if (unitPriceGroup(design) !== 'battleArmor') return undefined;
    const cost = battleArmorPartCost(design, catalogPrice);
    return isSuit(part) ? cost?.suit : cost?.armorPoint;
  }
  const tonnage = Number(design.tonnage);
  if (!(tonnage > 0)) return undefined;
  const unit = {
    ...design,
    tonnage,
    techBase: String(design.techBase ?? ''),
  } as ISizedDesign;
  const group = 'gyro' in design ? 'mech' : unitPriceGroup(design);
  const mech = group.startsWith('mech');
  if (!mech && group !== 'vehicle') return undefined;

  const name = words(part).trim();
  // `partIdFor` answers `standard-armor` for the `standard-armor-pt` of tickets.
  if (/^standard armor(?: pt)?$/.test(name)) return armorPoint(unit);
  if (/(?:^| )engine$/.test(name)) return engine(unit);
  if (!mech) return undefined;

  const structure = /^internal structure (.+)$/.exec(name);
  if (structure) return structurePoint(unit, structure[1]!);
  if (/(?:^| )gyro$/.test(name)) return gyro(unit);
  if (/(?:^| )cockpit$/.test(name)) return cockpit(unit);
  // parts/meks/MekSensor.java:83 and MekLifeSupport.java:81.
  if (name === 'sensors') return 2_000 * tonnage;
  if (name === 'life support') return 50_000;
  // parts/equipment/JumpJet.java:100-105, a jet; pod mounting is not told.
  if (/(?:^| )jump jet(?: |$)/.test(name)) return 200 * tonnage;
  const actuator = ACTUATOR_COST[name];
  return actuator ? actuator * tonnage : variableItem(unit, part);
}
