import {
  ArmorTypeEnum,
  ARMOR_DEFINITIONS,
} from '@/types/construction/ArmorType';
import {
  type CockpitType,
  COCKPIT_DEFINITIONS,
} from '@/types/construction/CockpitType';
import {
  EngineType,
  ENGINE_DEFINITIONS,
} from '@/types/construction/EngineType';
import { type GyroType, GYRO_DEFINITIONS } from '@/types/construction/GyroType';
import {
  HeatSinkType,
  HEAT_SINK_DEFINITIONS,
} from '@/types/construction/HeatSinkType';
import {
  InternalStructureType,
  INTERNAL_STRUCTURE_DEFINITIONS,
} from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';

export function filterEngineTypes(techBase: TechBase): EngineType[] {
  return ENGINE_DEFINITIONS.filter(
    (engine) =>
      engine.type === EngineType.STANDARD ||
      engine.type === EngineType.COMPACT ||
      engine.techBase === techBase,
  ).map((e) => e.type);
}

export function filterGyroTypes(_techBase: TechBase): GyroType[] {
  return GYRO_DEFINITIONS.map((g) => g.type);
}

export function filterStructureTypes(
  techBase: TechBase,
): InternalStructureType[] {
  return INTERNAL_STRUCTURE_DEFINITIONS.filter(
    (structure) =>
      structure.type === InternalStructureType.STANDARD ||
      structure.techBase === techBase,
  ).map((s) => s.type);
}

export function filterCockpitTypes(_techBase: TechBase): CockpitType[] {
  return COCKPIT_DEFINITIONS.map((c) => c.type);
}

export function filterHeatSinkTypes(techBase: TechBase): HeatSinkType[] {
  return HEAT_SINK_DEFINITIONS.filter(
    (hs) => hs.type === HeatSinkType.SINGLE || hs.techBase === techBase,
  ).map((h) => h.type);
}

/**
 * Armor types a side may select: Standard, and the types ARMOR_DEFINITIONS
 * gives that side's tech base (Ferro-Lamellor is Clan, MegaMek 48fcb2f64
 * ArmorType.java:1035).
 */
export function filterArmorTypes(techBase: TechBase): ArmorTypeEnum[] {
  return ARMOR_DEFINITIONS.filter(
    (armor) =>
      // Native-only types can be named but are not selectable yet.
      !armor.nativeOnly &&
      (armor.type === ArmorTypeEnum.STANDARD || armor.techBase === techBase),
  ).map((a) => a.type);
}
