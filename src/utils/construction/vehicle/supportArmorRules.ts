import { JAVA_PATCHWORK_ARMOR_CODE } from '@/types/construction/ArmorType';
/**
 * Single shared owner for Support Vehicle armor validation rules
 * (`TestSupportVehicle.java:1055-1075,1284-1303`), consumed by both native
 * BLK handlers and live editor projections through `validateVehicleSourceRules`.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSupportVehicle.java:260,630-639,1055-1075,1205,1284-1303`
 *   - `TestEntity.java:355-357,1098-1135,1148-1168` (`round`, `correctArmorOverAllocation`, `getRawArmorPoints`, `getArmorPoints`)
 *   - `Entity.java:4600-4602,13145-13164,17849-17854` (`firstArmorIndex`, `getArmorWeight`, `getArmorTechRating`)
 *   - `Tank.java:1226-1228` (`firstArmorIndex() == LOC_FRONT`)
 *   - `SupportTank.java:84-91`, `SupportVTOL.java:81-88`, `FixedWingSupport.java:111-118` (`hasBARArmor`, `hasArmoredChassis`)
 *   - `ArmorType.java:96-102,301-331,347-349,1837-2084` (`forEntity`, `getPointsPerTon`, `getSVWeightPerPoint`, `F_SUPPORT_VEE_BAR_ARMOR`)
 *   - `EquipmentType.java:92,128-136` (`T_ARMOR_PATCHWORK`, `T_ARMOR_SV_BAR_2..10`)
 *   - `BLKFile.java:484-532` (`loadSVArmor` uniform + patchwork)
 *   - `MiscType.java:10324-10336` (`createArmoredChassis`)
 *   - `TechRating.java:46-52` (`A..F` names for indices `0..5`)
 */
import {
  barRatingFromArmorCode,
  isSupportBarRating,
} from '@/types/construction/SupportArmorCodes';
import { TechBase } from '@/types/enums/TechBase';

import {
  getSupportVehicleBarArmorPoints,
  getSupportVehicleBarArmorWeight,
  resolveVehicleClanArmor,
} from './armor';
import { isSmallSupportVehicle } from './engine';
import {
  resolveVehicleTechSide,
  type VehiclePatchworkLocationArmor,
  type VehicleSourceTechnologySlice,
} from './introYear';
import { computeSupportNonBarAvailableArmorPoints } from './supportArmorBudget';
import { supportPatchworkPointsPerTon } from './supportPatchworkArmor';
import { computeSupportArmorWeight } from './supportWeight';

const TECH_RATING_NAMES = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
const HEAVY_ARMOR_WEIGHT_PER_POINT_THRESHOLD = 0.05;

const ARMORED_CHASSIS_KEYS = new Set([
  'armoredchassis',
  'armoredchassismod',
  'svchassismodarmoredchassis',
  'svarmoredchassis',
  'isarmoredchassis',
  'clarmoredchassis',
  'clanarmoredchassis',
]);

export interface SupportPatchworkArmorSlice extends VehiclePatchworkLocationArmor {
  readonly location?: string;
  readonly barRating?: number;
}

export interface SupportArmorRuleInput {
  readonly armorType: number;
  readonly armorTechLevel?: number;
  readonly techBase?: string;
  readonly sourceTechnology?: VehicleSourceTechnologySlice;
  readonly barRating?: number | null;
  readonly usesBarArmor?: boolean;
  readonly armorTechRating?: number;
  readonly patchworkArmors?: readonly SupportPatchworkArmorSlice[];
  readonly equipment: readonly { readonly equipmentId: string }[];
  readonly totalArmorPoints: number;
  readonly maxArmorPoints: number;
  readonly tonnage: number;
}

export { isSupportBarArmorCode } from '@/types/construction/SupportArmorCodes';

/** `MiscType.java:10324-10336`: matches Armored Chassis Mod aliases without matching Armored Motive System. */
export function isArmoredChassisModId(equipmentId: string): boolean {
  return ARMORED_CHASSIS_KEYS.has(
    equipmentId.toLowerCase().replace(/[^a-z0-9]/g, ''),
  );
}

/** `TestSupportVehicle.java:1286-1291`: whether `ChassisModification.ARMORED` is mounted. */
export function hasArmoredChassisMod(
  equipment: readonly { readonly equipmentId: string }[],
): boolean {
  return equipment.some((mount) => isArmoredChassisModId(mount.equipmentId));
}

/**
 * ArmorType.forEntity(supportVee) looks at firstArmorIndex() (Front on ground
 * support vehicles via Tank.java:1226, Nose on FixedWingSupport via Entity.java:4600).
 * BLKFile.java:501-513 may set a separate rating on uniform armor.
 */
function resolveSupportFirstArmor(unit: SupportArmorRuleInput) {
  const isPatchwork = unit.armorType === JAVA_PATCHWORK_ARMOR_CODE;
  const first = isPatchwork
    ? (unit.patchworkArmors?.find((entry) => {
        const loc = entry.location?.toLowerCase();
        return loc === 'front' || loc === 'nose';
      }) ?? unit.patchworkArmors?.[0])
    : undefined;
  const materialBar = barRatingFromArmorCode(
    first?.armorCode ?? unit.armorType,
  );
  const isBarArmor = isPatchwork
    ? materialBar !== undefined
    : (unit.usesBarArmor ?? materialBar !== undefined);
  const rating = isPatchwork ? first?.barRating : unit.barRating;
  const effectiveBar = isBarArmor ? (rating ?? materialBar ?? 0) : 0;
  return { isPatchwork, isBarArmor, effectiveBar, materialBar };
}

function isValidArmorTechRating(
  techRating: number | undefined,
): techRating is number {
  return (
    techRating !== undefined &&
    Number.isInteger(techRating) &&
    techRating >= 0 &&
    techRating < TECH_RATING_NAMES.length
  );
}

/**
 * `ArmorType.java:347-349,1837-2084`: `ArmorType.getSVWeightPerPoint(techRating)`
 * returns a positive multiple of `0.001` t only for `F_SUPPORT_VEE_BAR_ARMOR`
 * (`materialBar` 2..10) at a supported `TechRating` (`0..5`); non-BAR armors
 * and disallowed `(materialBar, techRating)` cells return `0`.
 * Returns `undefined` when `armorTechRating` is omitted/invalid or BAR material
 * is unresolved, so sparse/gap callers abstain instead of fabricating a rating.
 */
function resolveSupportBarWeightPerPoint(
  resolved: ReturnType<typeof resolveSupportFirstArmor>,
  armorTechRating: number | undefined,
): number | undefined {
  if (!resolved.isBarArmor) return 0;
  if (!isValidArmorTechRating(armorTechRating)) return undefined;
  const weightBar =
    resolved.materialBar ??
    (isSupportBarRating(resolved.effectiveBar)
      ? resolved.effectiveBar
      : undefined);
  if (weightBar === undefined) return undefined;
  // Delegates to the single BAR weight-per-point table owner (`armor.ts`);
  // every table entry is an exact multiple of 1 kg (0.001 t).
  return getSupportVehicleBarArmorWeight(1, weightBar, armorTechRating, true);
}

function availableNonBarSupportArmorPoints(
  unit: SupportArmorRuleInput,
): number | undefined {
  const chassisClan =
    unit.techBase !== undefined || unit.sourceTechnology !== undefined
      ? resolveVehicleTechSide({
          techBase: unit.techBase ?? TechBase.INNER_SPHERE,
          sourceTechnology: unit.sourceTechnology,
        }).clan
      : false;
  const { armor: armorWeight } = computeSupportArmorWeight({
    armorType: unit.armorType,
    armorTechLevel: unit.armorTechLevel,
    totalArmorPoints: unit.totalArmorPoints,
    tonnage: unit.tonnage,
    techBase: chassisClan ? TechBase.CLAN : TechBase.INNER_SPHERE,
  });
  if (!Number.isFinite(armorWeight)) return undefined;
  const clanArmor = resolveVehicleClanArmor(unit.armorTechLevel, chassisClan);
  const pointsPerTon = supportPatchworkPointsPerTon(unit.armorType, clanArmor);
  if (pointsPerTon === undefined) {
    return undefined;
  }
  return computeSupportNonBarAvailableArmorPoints(
    armorWeight,
    pointsPerTon,
    unit.maxArmorPoints,
  );
}

function availableUniformSupportArmorPoints(
  unit: SupportArmorRuleInput,
  resolved: ReturnType<typeof resolveSupportFirstArmor>,
  barInRange: boolean,
): number | undefined {
  if (
    resolved.isPatchwork ||
    unit.totalArmorPoints > unit.maxArmorPoints ||
    !Number.isFinite(unit.tonnage) ||
    unit.tonnage <= 0
  ) {
    return undefined;
  }
  if (resolved.materialBar !== undefined) {
    if (!barInRange) return undefined;
    return getSupportVehicleBarArmorPoints(
      unit.totalArmorPoints,
      resolved.materialBar,
      unit.armorTechRating ?? 5,
      isSmallSupportVehicle(unit.tonnage), // RoundWeight.usesKilogramStandard
      unit.maxArmorPoints,
    );
  }
  // Preserve editor BAR mode when an out-of-range/null BAR rating leaves a
  // placeholder armorType (0): do not misclassify it as non-BAR Standard armor.
  if (resolved.isBarArmor) return undefined;
  return availableNonBarSupportArmorPoints(unit);
}

/**
 * Validate support-vehicle armor rules:
 * 1. `TestEntity.correctArmorOverAllocation` (`TestSupportVehicle.java:630-639,1055`, all uniform armor)
 * 2. `TestSupportVehicle.java:1057-1075`: BAR 2..10 range and tech-rating max (BAR armor only)
 * 3. `TestSupportVehicle.java:1291-1303`: non-BAR armor and BAR armor `> 0.05` t/point require Armored Chassis Mod
 */
export function validateSupportVehicleArmorRules(
  unit: SupportArmorRuleInput,
): string[] {
  const errors: string[] = [];
  const resolved = resolveSupportFirstArmor(unit);
  const { isBarArmor, effectiveBar } = resolved;
  const barInRange = isSupportBarRating(effectiveBar);
  const techRatingName = isValidArmorTechRating(unit.armorTechRating)
    ? TECH_RATING_NAMES[unit.armorTechRating]
    : undefined;
  const perPoint = resolveSupportBarWeightPerPoint(
    resolved,
    unit.armorTechRating,
  );

  // TestEntity.correctArmorOverAllocation: uniform armor points must fit the
  // armor tonnage they weigh; points over the class limit are already reported by caller.
  const available = availableUniformSupportArmorPoints(
    unit,
    resolved,
    barInRange,
  );
  if (available !== undefined && unit.totalArmorPoints > available) {
    errors.push(
      `Armor allocated (${unit.totalArmorPoints}) exceeds the ${available} points its armor tonnage provides`,
    );
  }

  // TestSupportVehicle.java:1057-1075: BAR rating & armor tech-rating max apply only to BAR armor.
  if (isBarArmor) {
    if (!barInRange) {
      errors.push('Armor must have a BAR between 2 and 10.');
    } else if (
      perPoint !== undefined &&
      techRatingName !== undefined &&
      perPoint < 0.001
    ) {
      errors.push(
        `BAR ${effectiveBar} exceeds maximum for armor tech rating ${techRatingName}.`,
      );
    }
  }

  // TestSupportVehicle.java:1291-1303: non-BAR armor and BAR armor > 0.05 t/point (50 kg/point)
  // require the Armored Chassis Mod (`ArmorType.getSVWeightPerPoint` returns 0.0 for non-BAR).
  if (!hasArmoredChassisMod(unit.equipment)) {
    if (!isBarArmor) {
      errors.push('Advanced armor requires the Armored Chassis Mod.');
    }
    if (
      perPoint !== undefined &&
      perPoint > HEAVY_ARMOR_WEIGHT_PER_POINT_THRESHOLD
    ) {
      errors.push(
        'Armor heavier than 50kg/point requires the Armored Chassis Mod.',
      );
    }
  }

  return errors;
}
