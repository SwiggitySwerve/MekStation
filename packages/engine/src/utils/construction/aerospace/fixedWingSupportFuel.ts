/**
 * Single shared pure owner for FixedWingSupport fuel requirement and
 * `kgPerFuelPoint` rules (`TestSupportVehicle.java:1025-1030`,
 * `FixedWingSupport.java:150-197`), consumed by direct source validation
 * (`validateFixedWingSupport`), `FixedWingSupportUnitHandler` and the editor.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSupportVehicle.java:1025-1030` (`FixedWingSupport` fuel allocation check)
 *   - `FixedWingSupport.java:150-197` (`hasPropChassisMod`, `KG_PER_FUEL_POINT`, `kgPerFuelPoint`, `requiresFuel`)
 *   - `BLKFixedWingSupportFile.java:83-107,154-175` (hardcoded `AERODYNE`, required `<fuel>`, default `FUSION`)
 *   - `EntityWeightClass.java:90-93,256-261` (FWS `100/200 t` vs Airship `300/1000 t`)
 *   - `Engine.java:214-219,245-253,352-374` (`SUPPORT_VEE_ENGINE`, `isFusion`, `isFission`, `isSolar`)
 *   - `MiscType.java:10576-10583` (`PropChassisMod` / `F_PROP`)
 *   - `Aero.java:232,1026-1028,1056-1059` (`getOriginalFuel`, `setFuel`)
 *   - `BuildingBlock.java:245-291` (`getDataAsInt`)
 * - `megameklab`: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 *   - `SVStructureTab.java:915-922` (`refreshFuel` zeroes FWS fuel iff `kgPerFuelPoint() == 0`)
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { AerospaceEngineType } from '@/types/unit/AerospaceInterfaces';

import {
  blkEngineName,
  encodeBlkEngine,
} from '@/services/conversion/blkEngineIdentity';
import { TechBase } from '@/types/enums/TechBase';
import { itemAt } from '@/utils/indexed';

import type { AerospaceEditorMassState } from './editorMassTypes';
import type { AerospaceValidationError } from './validationRules.types';

import {
  FIXED_WING_SUPPORT_MOTION,
  getSupportVehicleSizeIndex,
  isSmallSupportVehicle,
} from '../vehicle/engine';
import { supportEngineInfo } from '../vehicle/supportEngineIdentity';
import { roundSupportComponentWeight } from '../vehicle/supportRounding';
import { isSupportPropChassisMod } from '../vehicle/supportWeight';
import {
  engineTypeForAerospaceEngine,
  resolveAerospaceActiveEngineType,
} from './engineRating';
import {
  extractFwsEquipmentMounts,
  normalizeFwsEquipmentToken,
} from './fixedWingSupportBlk';
import {
  INVALID_FWS_FUEL_POINTS,
  isFwsFuelPointCount,
  resolveFwsBlkEngineCode,
  resolveFwsBlkFuelPoints,
} from './fixedWingSupportInputs';
import { isFixedWingSupportSource } from './sourceFamily';

/** Exact pinned diagnostic text (`TestSupportVehicle.java:1028`). */
export const FWS_FUEL_REQUIRED_ERROR =
  'Aerospace units must allocate some weight for fuel.';

/**
 * Mass in kg per fuel point by support size class (Small / Medium / Large)
 * and engine tech rating index A = 0 .. F = 5 (`FixedWingSupport.java:157-161`).
 */
const FWS_KG_PER_FUEL_POINT: readonly [
  readonly number[],
  readonly number[],
  readonly number[],
] = [
  [50, 30, 23, 15, 13, 10], // small (< 5 t)
  [63, 38, 25, 20, 18, 15], // medium (<= 100 t FWS, <= 300 t Airship)
  [83, 50, 35, 28, 23, 20], // large (> 100 t FWS, > 300 t Airship)
];

/** `EntityWeightClass.java:90-91` (`airshipSupportVehicleWeightLimits[13]`). */
const AIRSHIP_SUPPORT_MEDIUM_MAX_TONS = 300;

/**
 * Engines exempt from fuel allocation on Prop-driven or Airship FWS
 * (`FixedWingSupport.java:194-196`, `Engine.java:352-374`).
 */
const FWS_PROP_AIRSHIP_EXEMPT_ENGINE_NAMES = new Set<string>([
  'FUSION',
  'FISSION',
  'SOLAR',
]);

export { resolveFwsBlkFuelPoints } from './fixedWingSupportInputs';

export type FwsEquipmentItem = string | { readonly equipmentId: string };

export interface FixedWingSupportRequiresFuelInput {
  /** Serialized BLK `engine_type` code (`BLKFile.java:80-93`). */
  readonly engineCode: number;
  readonly hasPropChassisMod: boolean;
  /** `EntityMovementMode.AIRSHIP` (`FixedWingSupport.java:175,194`). */
  readonly isAirship?: boolean;
  /** `Entity.hasEngine()` (`FixedWingSupport.java:195`, defaults to `true`). */
  readonly hasEngine?: boolean;
}

export interface FixedWingSupportKgPerFuelPointInput extends FixedWingSupportRequiresFuelInput {
  readonly tonnage: number;
  /** Engine tech rating index A = 0 .. F = 5. */
  readonly engineTechRating?: number;
}

export interface FixedWingSupportFuelInput extends FixedWingSupportKgPerFuelPointInput {
  readonly fuelPoints: number;
}

export interface FixedWingSupportFuelRuleInput {
  readonly fuelPoints?: number;
  /** Serialized BLK `engine_type` code (`BLKFile.java:80-93`). */
  readonly engineCode?: number;
  /** Mounted equipment for `PropChassisMod` detection when `hasPropChassisMod` is omitted. */
  readonly equipment?: readonly FwsEquipmentItem[];
  readonly hasPropChassisMod?: boolean;
  readonly isAirship?: boolean;
  readonly hasEngine?: boolean;
}

/** The FWS native engine is not Clan-sided (BLKFixedWingSupportFile.java:96-106). */
export function resolveFwsEditorEngineCode(
  state: Pick<AerospaceEditorMassState, 'engineType' | 'aerospaceEngineType'>,
): number {
  return Number(
    encodeBlkEngine(resolveAerospaceActiveEngineType(state, false)),
  );
}

export interface FixedWingSupportEditorFuelInput {
  readonly fuelPoints?: number;
  readonly fuelTons?: number;
  readonly engineCode?: number;
  readonly engineType?: AerospaceEngineType;
  readonly equipment?: readonly FwsEquipmentItem[];
  readonly hasPropChassisMod?: boolean;
  readonly motionType?: string;
  readonly isAirship?: boolean;
  readonly hasEngine?: boolean;
}

function resolveSupportEngineName(engineCode: number): string | undefined {
  if (!Number.isInteger(engineCode)) return undefined;
  let engineName: string;
  try {
    engineName = blkEngineName(engineCode);
  } catch {
    return undefined;
  }
  return supportEngineInfo(engineName) ? engineName : undefined;
}

export function equipmentHasPropChassisMod(
  equipment: readonly FwsEquipmentItem[],
): boolean {
  return equipment.some((item) => {
    const token = typeof item === 'string' ? item : item.equipmentId;
    const parsed = normalizeFwsEquipmentToken(token);
    return parsed.ok && isSupportPropChassisMod(parsed.baseName);
  });
}

/**
 * Pure `FixedWingSupport.requiresFuel()` (`FixedWingSupport.java:193-197`,
 * `Engine.java:245-253,352-374`).
 *
 * Returns `undefined` when `engineCode` is unknown or not a valid
 * `Engine.SUPPORT_VEE_ENGINE` identity so callers never guess.
 */
export function fixedWingSupportRequiresFuel(
  input: FixedWingSupportRequiresFuelInput,
): boolean | undefined {
  const engineName = resolveSupportEngineName(input.engineCode);
  if (engineName === undefined) return undefined;
  const hasEngine = input.hasEngine ?? true;
  if (!hasEngine) return true;
  const isPropOrAirship = input.hasPropChassisMod || input.isAirship === true;
  return !(
    isPropOrAirship && FWS_PROP_AIRSHIP_EXEMPT_ENGINE_NAMES.has(engineName)
  );
}

/**
 * Pure `FixedWingSupport.kgPerFuelPoint()` (`FixedWingSupport.java:157-179`,
 * `EntityWeightClass.java:90-93,256-261`).
 *
 * Returns `0` when `!requiresFuel()`, positive integer kg/pt otherwise, or
 * `undefined` when tonnage, engine tech rating, or engine code is invalid.
 */
export function computeFixedWingSupportKgPerFuelPoint(
  input: FixedWingSupportKgPerFuelPointInput,
): number | undefined {
  const {
    tonnage,
    engineTechRating,
    hasPropChassisMod,
    isAirship = false,
  } = input;
  // FixedWingSupport.java:169-175 skips the table entirely for exempt engines.
  const required = fixedWingSupportRequiresFuel(input);
  if (required === undefined) return undefined;
  if (!required) return 0;
  if (
    !Number.isFinite(tonnage) ||
    tonnage <= 0 ||
    engineTechRating === undefined ||
    !Number.isInteger(engineTechRating) ||
    engineTechRating < 0 ||
    engineTechRating > 5
  ) {
    return undefined;
  }

  const sizeIndex = isAirship
    ? isSmallSupportVehicle(tonnage)
      ? 0
      : tonnage > AIRSHIP_SUPPORT_MEDIUM_MAX_TONS
        ? 2
        : 1
    : getSupportVehicleSizeIndex(tonnage, FIXED_WING_SUPPORT_MOTION);

  let kg = itemAt(FWS_KG_PER_FUEL_POINT[sizeIndex], engineTechRating);
  if (hasPropChassisMod || isAirship) {
    kg = Math.ceil(kg * 0.75);
  }
  return kg;
}

/**
 * FixedWingSupport fuel tonnage (`FixedWingSupport.java:157-200`,
 * `RoundWeight.java:62-68` at MegaMek 48fcb2f64a1b).
 *
 * Returns `undefined` when required inputs are invalid or out of range.
 */
export function computeFixedWingSupportFuelTonnage(
  input: FixedWingSupportFuelInput,
): number | undefined {
  return fixedWingSupportFuelMetrics(input).fuelTons;
}

/** The native charge is derived from the original point count, never the reverse. */
export function fixedWingSupportFuelMetrics(input: FixedWingSupportFuelInput): {
  readonly kgPerPoint: number | undefined;
  readonly fuelTons: number | undefined;
} {
  const kgPerPoint = computeFixedWingSupportKgPerFuelPoint(input);
  const fuelTons =
    kgPerPoint === undefined || !isFwsFuelPointCount(input.fuelPoints)
      ? undefined
      : roundSupportComponentWeight(
          (input.fuelPoints * kgPerPoint) / 1000,
          input.tonnage,
        );
  return { kgPerPoint, fuelTons };
}

/**
 * Pure `TestSupportVehicle.java:1025-1030` fuel check for FixedWingSupport:
 *
 * - Absent partial input (`fuelPoints === undefined`): abstain (`[]`).
 * - Malformed/negative input (`!Number.isFinite(fuelPoints) || fuelPoints < 0`):
 *   abstain here so invalid fuel fails closed on mass/editor validation rather
 *   than masquerading as authoritative zero.
 * - Positive allocation (`fuelPoints > 0`): valid (`[]`).
 * - Authoritative zero (`fuelPoints === 0`): fail with `FWS_FUEL_REQUIRED_ERROR`
 *   iff `fixedWingSupportRequiresFuel(...) === true` (equivalently
 *   `kgPerFuelPoint() > 0`, because every entry in `FWS_KG_PER_FUEL_POINT` is
 *   strictly positive after `Math.ceil(kg * 0.75)`).
 */
export function validateFixedWingSupportFuel(
  input: FixedWingSupportFuelRuleInput,
): string[] {
  if (input.fuelPoints === undefined) return [];
  if (!Number.isFinite(input.fuelPoints) || input.fuelPoints < 0) return [];
  if (input.fuelPoints > 0) return [];
  if (input.engineCode === undefined) return [];

  const engineName = resolveSupportEngineName(input.engineCode);
  if (engineName === undefined) return [];

  const isAirship = input.isAirship === true;
  const hasEngine = input.hasEngine ?? true;

  // If engine is exemptible by PropChassisMod and caller omitted both explicit
  // flag and equipment list (partial input), abstain rather than guessing.
  const propKnown =
    input.hasPropChassisMod !== undefined || input.equipment !== undefined;
  if (
    !propKnown &&
    !isAirship &&
    hasEngine &&
    FWS_PROP_AIRSHIP_EXEMPT_ENGINE_NAMES.has(engineName)
  ) {
    return [];
  }

  const hasPropChassisMod =
    input.hasPropChassisMod ??
    (input.equipment !== undefined
      ? equipmentHasPropChassisMod(input.equipment)
      : false);

  const required = fixedWingSupportRequiresFuel({
    engineCode: input.engineCode,
    hasPropChassisMod,
    isAirship,
    hasEngine,
  });
  return required === true ? [FWS_FUEL_REQUIRED_ERROR] : [];
}

/**
 * Validate FixedWingSupport BLK `<fuel>` allocation (`TestSupportVehicle.java:1025-1030`).
 *
 * `BLKFixedWingSupportFile.java:83-85` hardcodes `EntityMovementMode.AERODYNE`
 * and ignores `<motion_type>`, so native BLK evaluation always passes
 * `isAirship: false`.
 */
export function validateFixedWingSupportSourceFuel(
  document: IBlkDocument,
): string[] {
  if (!isFixedWingSupportSource(document.unitType)) return [];
  const resolvedFuel = resolveFwsBlkFuelPoints(document);
  if (resolvedFuel.status !== 'present') return [];

  const engineCode = resolveFwsBlkEngineCode(document);
  if (engineCode === undefined) return [];
  // BLKFixedWingSupportFile.java:154-158 only loads the five FWS locations.
  const mounts = extractFwsEquipmentMounts(document);

  return validateFixedWingSupportFuel({
    fuelPoints: resolvedFuel.fuelPoints,
    engineCode,
    equipment: mounts.ok ? mounts.equipment : undefined,
    isAirship: false,
  });
}

/**
 * Live-editor `VAL-AERO-FUEL` adapter for FixedWingSupport (`validationRules.ts`
 * / `AerospaceStructureTab.tsx`), replacing the ConventionalFighter 2-ton floor
 * with pinned `TestSupportVehicle.java:1025-1030` semantics while preserving
 * strict partial vs zero vs malformed distinction.
 */
export function validateFixedWingSupportEditorFuel(
  input: FixedWingSupportEditorFuelInput,
): AerospaceValidationError[] {
  if (
    input.fuelPoints !== undefined &&
    !isFwsFuelPointCount(input.fuelPoints)
  ) {
    return [{ ruleId: 'VAL-AERO-FUEL', message: INVALID_FWS_FUEL_POINTS }];
  }
  const fuelValue =
    input.fuelPoints !== undefined ? input.fuelPoints : input.fuelTons;
  if (fuelValue === undefined) return [];

  if (!Number.isFinite(fuelValue) || fuelValue < 0) {
    return [
      {
        ruleId: 'VAL-AERO-FUEL',
        message: 'Fuel allocation must be a non-negative number.',
      },
    ];
  }
  if (fuelValue > 0) return [];

  const engineCode =
    input.engineCode ??
    (input.engineType !== undefined
      ? Number(
          encodeBlkEngine(
            engineTypeForAerospaceEngine(input.engineType, {
              techBase: TechBase.INNER_SPHERE,
            }),
          ),
        )
      : undefined);
  const isAirship =
    input.isAirship ?? input.motionType?.trim().toLowerCase() === 'airship';

  return validateFixedWingSupportFuel({
    fuelPoints: 0,
    engineCode,
    equipment: input.equipment,
    hasPropChassisMod: input.hasPropChassisMod,
    isAirship,
    hasEngine: input.hasEngine,
  }).map((message) => ({
    ruleId: 'VAL-AERO-FUEL',
    message,
  }));
}
