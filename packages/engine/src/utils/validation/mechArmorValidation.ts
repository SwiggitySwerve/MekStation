/**
 * Shared BattleMech armor maximum and over-allocation validation owner.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - mm-data: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 *
 * Java citations (`megamek/src/megamek/common/...` at `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `verifier/TestMek.java:757-759`: calls `correctArmor(stringBuffer)` when `showCorrectArmor()`.
 * - `verifier/TestXMLOption.java:73-74,183-185`: `showCorrectArmor` defaults to `true`.
 * - `verifier/TestMek.java:682-712` (`correctArmor`):
 *   - `:685-692` Head max is `9` (`!mek.isSuperHeavy()`) or `12` (`mek.isSuperHeavy()`, `units/Mek.java:7167-7169`).
 *   - `:694-702` Non-head max is `front + (hasRearArmor ? rear : 0) <= 2 * getOInternal(loc)`.
 *     - Rear armor locations: `units/Mek.java:2547-2549` (CT, RT, LT).
 *     - Biped/LAM: `units/BipedMek.java:233-242`, `units/LandAirMek.java:72`.
 *     - Quad/QuadVee front legs use leg IS: `units/QuadMek.java:306-315`, `units/QuadVee.java:58`.
 *     - Tripod center leg uses leg IS: `units/TripodMek.java:263-273,381-383`.
 *     - FrankenMek per-location donor IS: `units/Mek.java:655-657,676,1062-1135,3202-3205`.
 *   - `:705-709` Non-patchwork over-allocation: `!hasPatchworkArmor() && getLabTotalArmorPoints() < getTotalOArmor()`.
 *     - `units/Entity.java:17139-17147`: `Math.floor(armor.getPointsPerTon(this) * armorTonnage)`.
 *     - `units/Entity.java:4632-4643`: `getTotalOArmor()` sums positive front + rear points.
 *     - `equipment/ArmorType.java:301-331`: `BASE_POINTS_PER_TON * pptMultiplier` for Mechs.
 *
 * @spec openspec/specs/unit-validation-framework/spec.md
 */

import type { ISerializedStructure } from '@/types/unit/UnitSerialization';
import type { IArmorByLocation } from '@/types/validation/UnitValidationInterfaces';

import {
  ARMOR_DEFINITIONS,
  ArmorTypeEnum,
  getArmorDefinition,
  getUniformArmorMassType,
} from '@/types/construction/ArmorType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import {
  calculateArmorPoints,
  getMaxArmorForLocation,
  getMaxHeadArmor,
  MAX_HEAD_ARMOR,
  SUPERHEAVY_MAX_HEAD_ARMOR,
} from '@/utils/construction/armorCalculations';

export interface IBattleMechArmorLocationIssue {
  readonly kind: 'location-max';
  readonly locationKey: string;
  readonly displayName: string;
  readonly actual: number;
  readonly front?: number;
  readonly rear?: number;
  readonly max: number;
  readonly message: string;
}

export interface IBattleMechArmorOverAllocationIssue {
  readonly kind: 'over-allocation';
  readonly allocatedPoints: number;
  readonly availablePoints: number;
  readonly armorTonnage: number;
  readonly armorType: ArmorTypeEnum;
  readonly message: string;
}

export type BattleMechArmorIssue =
  | IBattleMechArmorLocationIssue
  | IBattleMechArmorOverAllocationIssue;

export interface IBattleMechArmorValidationInput {
  readonly tonnage?: number;
  readonly configuration?: MechConfiguration;
  readonly frankenStructure?: Pick<ISerializedStructure, 'locationTonnage'>;
  /** Explicit per-location internal structure points (used by legacy structure-map rules). */
  readonly structurePoints?: Readonly<Record<string, number>>;
  /** Flat armor point map (e.g. `centerTorso`, `centerTorsoRear`, `MechLocation.*`). */
  readonly armorAllocation?: Readonly<Record<string, number>>;
  /** Projected per-location armor map (from `buildArmorByLocation`). */
  readonly armorByLocation?: IArmorByLocation;
  readonly totalArmorPoints?: number;
  readonly armorTonnage?: number;
  readonly armorType?: string;
  readonly sourceArmorType?: string;
  readonly hasPatchworkArmor?: boolean;
}

export interface IResolvedBattleMechArmorType {
  readonly armorType?: ArmorTypeEnum;
  readonly isPatchwork: boolean;
}

const ARMOR_TYPE_ENUM_VALUES = new Set<string>(Object.values(ArmorTypeEnum));

const REAR_TO_FRONT_KEY: Readonly<Record<string, string>> = {
  centerTorsoRear: 'centerTorso',
  leftTorsoRear: 'leftTorso',
  rightTorsoRear: 'rightTorso',
};

const TORSO_BASE_KEYS = new Set<string>([
  'centertorso',
  'lefttorso',
  'righttorso',
]);

const DEFAULT_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  head: 'Head',
  centerTorso: 'Center Torso',
  leftTorso: 'Left Torso',
  rightTorso: 'Right Torso',
  leftArm: 'Left Arm',
  rightArm: 'Right Arm',
  leftLeg: 'Left Leg',
  rightLeg: 'Right Leg',
  centerLeg: 'Center Leg',
  frontLeftLeg: 'Front Left Leg',
  frontRightLeg: 'Front Right Leg',
  rearLeftLeg: 'Rear Left Leg',
  rearRightLeg: 'Rear Right Leg',
  [MechLocation.HEAD]: 'Head',
  [MechLocation.CENTER_TORSO]: 'Center Torso',
  [MechLocation.LEFT_TORSO]: 'Left Torso',
  [MechLocation.RIGHT_TORSO]: 'Right Torso',
  [MechLocation.LEFT_ARM]: 'Left Arm',
  [MechLocation.RIGHT_ARM]: 'Right Arm',
  [MechLocation.LEFT_LEG]: 'Left Leg',
  [MechLocation.RIGHT_LEG]: 'Right Leg',
  [MechLocation.CENTER_LEG]: 'Center Leg',
  [MechLocation.FRONT_LEFT_LEG]: 'Front Left Leg',
  [MechLocation.FRONT_RIGHT_LEG]: 'Front Right Leg',
  [MechLocation.REAR_LEFT_LEG]: 'Rear Left Leg',
  [MechLocation.REAR_RIGHT_LEG]: 'Rear Right Leg',
};

function isHeadKey(key: string): boolean {
  const token = key.toLowerCase().replace(/[^a-z]/g, '');
  return token === 'head' || token === 'hd';
}

function isTorsoBaseKey(key: string): boolean {
  const token = key.toLowerCase().replace(/[^a-z]/g, '');
  return TORSO_BASE_KEYS.has(token);
}

function extractRearBaseKey(
  key: string,
  presentKeys: ReadonlySet<string>,
): string | undefined {
  const mapped = REAR_TO_FRONT_KEY[key];
  if (mapped !== undefined) {
    if (presentKeys.has(mapped)) return mapped;
    // Handle MechLocation enum keys ("Center Torso") paired with camelCase rear keys.
    const mechKey = Object.values(MechLocation).find(
      (loc) =>
        loc.toLowerCase().replace(/[^a-z]/g, '') === mapped.toLowerCase() &&
        presentKeys.has(loc),
    );
    return mechKey ?? mapped;
  }
  if (/rear$/i.test(key)) {
    return key.replace(/rear$/i, '');
  }
  return undefined;
}

/**
 * Resolve a unit's effective BattleMech armor identity without inventing defaults
 * for missing or unrecognized armor types.
 */
export function resolveEffectiveBattleMechArmorType(
  armorType?: string,
  sourceArmorType?: string,
): IResolvedBattleMechArmorType {
  const normalizedSource = sourceArmorType?.trim().toUpperCase();
  if (
    armorType === ArmorTypeEnum.PATCHWORK ||
    armorType?.trim().toUpperCase() === 'PATCHWORK' ||
    normalizedSource === 'PATCHWORK'
  ) {
    return { isPatchwork: true };
  }

  if (armorType && ARMOR_TYPE_ENUM_VALUES.has(armorType)) {
    const selected = armorType as ArmorTypeEnum;
    return {
      armorType: getUniformArmorMassType(selected, sourceArmorType),
      isPatchwork: false,
    };
  }

  const candidate = (armorType ?? sourceArmorType)?.trim();
  if (!candidate) {
    return { isPatchwork: false };
  }

  const upper = candidate.toUpperCase();
  const definition = ARMOR_DEFINITIONS.find(
    (def) =>
      def.sourceTag === upper ||
      def.name.toUpperCase() === upper ||
      def.type.toUpperCase() === upper,
  );
  return { armorType: definition?.type, isPatchwork: false };
}

/**
 * Available BattleMech armor points for purchased armor tonnage (`Entity.java:17139-17147`).
 * Returns `undefined` when tonnage is invalid or the armor type has no uniform definition.
 */
export function getBattleMechAvailableArmorPoints(
  armorTonnage: number,
  armorType: ArmorTypeEnum,
): number | undefined {
  if (!Number.isFinite(armorTonnage) || armorTonnage < 0) {
    return undefined;
  }
  if (!getArmorDefinition(armorType)) {
    return undefined;
  }
  return calculateArmorPoints(armorTonnage, armorType);
}

interface ILocationAggregate {
  readonly locationKey: string;
  readonly displayName: string;
  front: number;
  rear?: number;
  fallbackMax?: number;
}

function collectLocationAggregates(
  input: IBattleMechArmorValidationInput,
): ILocationAggregate[] {
  const rawEntries: Array<{
    key: string;
    current: number;
    displayName?: string;
    max?: number;
  }> = [];

  if (input.armorByLocation) {
    for (const [key, entry] of Object.entries(input.armorByLocation)) {
      rawEntries.push({
        key,
        current: entry.current,
        displayName: entry.displayName,
        max: entry.max,
      });
    }
  } else if (input.armorAllocation) {
    for (const [key, value] of Object.entries(input.armorAllocation)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        rawEntries.push({ key, current: value });
      }
    }
  }

  const presentKeys = new Set(rawEntries.map((entry) => entry.key));
  const aggregates = new Map<string, ILocationAggregate>();

  for (const entry of rawEntries) {
    const rearBase = extractRearBaseKey(entry.key, presentKeys);
    if (rearBase !== undefined) {
      const existing = aggregates.get(rearBase);
      if (existing) {
        existing.rear = (existing.rear ?? 0) + entry.current;
      } else {
        aggregates.set(rearBase, {
          locationKey: rearBase,
          displayName: DEFAULT_DISPLAY_NAMES[rearBase] ?? rearBase,
          front: 0,
          rear: entry.current,
        });
      }
      continue;
    }

    const existing = aggregates.get(entry.key);
    if (existing) {
      existing.front += entry.current;
      if (entry.max !== undefined) {
        existing.fallbackMax = entry.max;
      }
    } else {
      aggregates.set(entry.key, {
        locationKey: entry.key,
        displayName:
          entry.displayName ?? DEFAULT_DISPLAY_NAMES[entry.key] ?? entry.key,
        front: entry.current,
        fallbackMax: entry.max,
      });
    }
  }

  return Array.from(aggregates.values());
}

function lookupStructurePoint(
  structurePoints: Readonly<Record<string, number>> | undefined,
  locationKey: string,
): number | undefined {
  if (!structurePoints) return undefined;
  if (locationKey in structurePoints) {
    return structurePoints[locationKey];
  }
  const normalizedTarget = locationKey.toLowerCase().replace(/[^a-z]/g, '');
  for (const [key, value] of Object.entries(structurePoints)) {
    if (key.toLowerCase().replace(/[^a-z]/g, '') === normalizedTarget) {
      return value;
    }
  }
  return undefined;
}

function resolveLocationMax(
  aggregate: ILocationAggregate,
  input: IBattleMechArmorValidationInput,
): number | undefined {
  const head = isHeadKey(aggregate.locationKey);
  const explicitStructure = lookupStructurePoint(
    input.structurePoints,
    aggregate.locationKey,
  );

  if (head) {
    if (input.tonnage !== undefined && input.tonnage > 0) {
      return getMaxHeadArmor(input.tonnage);
    }
    if (explicitStructure !== undefined) {
      return explicitStructure >= 4
        ? SUPERHEAVY_MAX_HEAD_ARMOR
        : MAX_HEAD_ARMOR;
    }
    return aggregate.fallbackMax !== undefined && aggregate.fallbackMax > 0
      ? aggregate.fallbackMax
      : undefined;
  }

  if (explicitStructure !== undefined) {
    return explicitStructure * 2;
  }

  if (input.tonnage !== undefined && input.tonnage > 0) {
    const computed = getMaxArmorForLocation(
      input.tonnage,
      aggregate.locationKey,
      {
        configuration: input.configuration,
        frankenStructure: input.frankenStructure,
      },
    );
    return computed > 0 ? computed : undefined;
  }

  if (!isTorsoBaseKey(aggregate.locationKey) && aggregate.rear === undefined) {
    return aggregate.fallbackMax !== undefined && aggregate.fallbackMax > 0
      ? aggregate.fallbackMax
      : undefined;
  }

  return undefined;
}

function resolveTotalAllocatedPoints(
  input: IBattleMechArmorValidationInput,
  aggregates: readonly ILocationAggregate[],
): number | undefined {
  if (
    input.totalArmorPoints !== undefined &&
    Number.isFinite(input.totalArmorPoints)
  ) {
    return input.totalArmorPoints;
  }
  if (aggregates.length === 0) {
    return undefined;
  }
  // Entity.java:4632-4643 sums positive front and rear armor values.
  let total = 0;
  for (const entry of aggregates) {
    if (entry.front > 0) total += entry.front;
    if (entry.rear !== undefined && entry.rear > 0) total += entry.rear;
  }
  return total;
}

/**
 * Validate BattleMech per-location armor maxima and non-patchwork armor-tonnage
 * over-allocation (`TestMek.java:682-712`).
 *
 * Strictly uses supplied inputs; never invents missing tonnage, armor type, or
 * structure data.
 */
export function validateBattleMechArmorLimits(
  input: IBattleMechArmorValidationInput,
): readonly BattleMechArmorIssue[] {
  const issues: BattleMechArmorIssue[] = [];
  const aggregates = collectLocationAggregates(input);

  for (const aggregate of aggregates) {
    const max = resolveLocationMax(aggregate, input);
    if (max === undefined) continue;

    const hasRear =
      aggregate.rear !== undefined || isTorsoBaseKey(aggregate.locationKey);
    const rear = aggregate.rear ?? 0;
    const actual = hasRear ? aggregate.front + rear : aggregate.front;

    if (actual > max) {
      const message =
        hasRear && aggregate.rear !== undefined
          ? `${aggregate.displayName} total armor (${actual}: ${aggregate.front} front + ${rear} rear) exceeds maximum (${max})`
          : `${aggregate.displayName} armor (${actual}) exceeds maximum (${max})`;
      issues.push({
        kind: 'location-max',
        locationKey: aggregate.locationKey,
        displayName: aggregate.displayName,
        actual,
        ...(hasRear ? { front: aggregate.front, rear } : {}),
        max,
        message,
      });
    }
  }

  const resolvedArmor = resolveEffectiveBattleMechArmorType(
    input.armorType,
    input.sourceArmorType,
  );
  const isPatchwork =
    input.hasPatchworkArmor === true || resolvedArmor.isPatchwork;

  if (
    !isPatchwork &&
    input.armorTonnage !== undefined &&
    resolvedArmor.armorType !== undefined
  ) {
    const availablePoints = getBattleMechAvailableArmorPoints(
      input.armorTonnage,
      resolvedArmor.armorType,
    );
    const allocatedPoints = resolveTotalAllocatedPoints(input, aggregates);
    if (
      availablePoints !== undefined &&
      allocatedPoints !== undefined &&
      allocatedPoints > availablePoints
    ) {
      issues.push({
        kind: 'over-allocation',
        allocatedPoints,
        availablePoints,
        armorTonnage: input.armorTonnage,
        armorType: resolvedArmor.armorType,
        message: `Too many armor points allocated (${allocatedPoints} allocated, ${availablePoints} available for ${input.armorTonnage}t ${resolvedArmor.armorType} armor)`,
      });
    }
  }

  return issues;
}
