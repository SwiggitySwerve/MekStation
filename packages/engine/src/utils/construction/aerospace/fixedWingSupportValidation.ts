/**
 * Pure FixedWingSupport armor & chassis validation adapter.
 *
 * Delegates every rule to the existing single shared owners without duplicating
 * armor tables, over-allocation math, or Armored Chassis alias sets:
 * - Maximum armor points (`TestSupportVehicle.java:585-620,1040-1053`):
 *   `getSupportVehicleMaxTotalArmor` (`vehicle/armorLimits.ts`)
 * - Over-allocation, BAR 2..10 & tech-rating max, and non-BAR Armored Chassis
 *   Mod (`TestSupportVehicle.java:630-639,1055-1075,1291-1297`):
 *   `validateSupportVehicleArmorRules` (`vehicle/supportArmorRules.ts`)
 * - Patchwork extraction & armor density recognition:
 *   `extractSupportPatchworkArmor`, `supportPatchworkPointsPerTon`
 *   (`vehicle/supportPatchworkArmor.ts`)
 * - BLK armor/tech/equipment extraction:
 *   `fixedWingSupportBlk.ts`, `unitTechnology.ts`
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import {
  barArmorTypeCode,
  barRatingFromArmorCode,
  isSupportBarArmorCode,
  isSupportBarRating,
} from '@/types/construction/SupportArmorCodes';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceArc } from '@/types/unit/AerospaceInterfaces';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { itemAt } from '@/utils/indexed';

import type { VehicleSourceTechnologySlice } from '../vehicle/introYear';
import type {
  AerospaceEditorMassGapCode,
  AerospaceEditorMassState,
  AerospaceEditorSourceOnlyFacts,
} from './editorMassTypes';

import {
  decodeBlkUnitTechnology,
  UnitTechnologyDecodeError,
} from '../unitTechnology';
import { resolveVehicleClanArmor } from '../vehicle/armor';
import { getSupportVehicleMaxTotalArmor } from '../vehicle/armorLimits';
import { validateSupportVehicleArmorRules } from '../vehicle/supportArmorRules';
import { supportPatchworkPointsPerTon } from '../vehicle/supportPatchworkArmor';
import { projectAerospaceEditorMassDocument } from './editorMassDocument';
import {
  extractFwsEquipmentMounts,
  parseFwsTechRating,
  readFwsArmorHeader,
} from './fixedWingSupportBlk';
import {
  FWS_PATCHWORK_UNSUPPORTED_REASON,
  isFwsArmorStatePatchwork,
  isFwsBlkPatchwork,
} from './fwsArmorIdentity';
import { isFixedWingSupportSource } from './sourceFamily';

const FWS_ARMOR_ARCS = [
  AerospaceArc.NOSE,
  AerospaceArc.RIGHT_WING,
  AerospaceArc.LEFT_WING,
  AerospaceArc.AFT,
] as const;

const FWS_ARMOR_LOCATIONS = [
  AerospaceLocation.NOSE,
  AerospaceLocation.RIGHT_WING,
  AerospaceLocation.LEFT_WING,
  AerospaceLocation.AFT,
] as const;

const FWS_ARMOR_GAP_CODES = new Set<AerospaceEditorMassGapCode>([
  'unknown-mixed-chassis-tech-base',
  'missing-fws-bar-rating',
  'missing-fws-armor-tech-rating',
]);

const BAR_RANGE_ERROR = 'Armor must have a BAR between 2 and 10.';

function formatFwsMaxArmorErrors(
  totalArmorPoints: number,
  tonnage: number,
): string[] {
  if (!Number.isFinite(tonnage) || tonnage <= 0) return [];
  const maxArmorPoints = getFixedWingSupportMaxArmorPoints(tonnage);
  return totalArmorPoints > maxArmorPoints
    ? [`Total armor (${totalArmorPoints}) exceeds maximum (${maxArmorPoints})`]
    : [];
}

/** The total of whole, non-negative points; missing locations count as none. */
export function sumValidatedArmorPoints(
  points: readonly (number | undefined)[],
): { readonly ok: true; readonly total: number } | { readonly ok: false } {
  let total = 0;
  for (const value of points) {
    if (value === undefined) continue;
    if (!Number.isSafeInteger(value) || value < 0) return { ok: false };
    total += value;
  }
  return { ok: true, total };
}

/**
 * Validate FWS per-arc allocation values and total armor point ceiling
 * (`TestSupportVehicle.maxArmorFactor`) when only arc armor and tonnage are known.
 * Never fabricates missing material, BAR, tech-rating, or equipment facts.
 */
export function validateFixedWingSupportArcArmorTotals(
  arcArmor: Partial<Record<AerospaceArc, number>>,
  tonnage: number,
): string[] {
  const summed = sumValidatedArmorPoints(
    FWS_ARMOR_ARCS.map((arc) => arcArmor[arc]),
  );
  if (!summed.ok) {
    return ['Armor allocation must be non-negative whole points'];
  }
  return formatFwsMaxArmorErrors(summed.total, tonnage);
}

/**
 * Validate live editor FixedWingSupport armor through the shared FWS source
 * projection (`projectAerospaceEditorMassDocument`) and source armor owner
 * (`validateFixedWingSupportSourceArmor`), preserving mixed tech, separate
 * protection, BAR material, and armor side without fabricating missing facts.
 */
export function validateFixedWingSupportEditorArmor(
  state: AerospaceEditorMassState,
  sourceOnly?: AerospaceEditorSourceOnlyFacts,
): string[] {
  const errors: string[] = [];
  const summed = sumValidatedArmorPoints(
    FWS_ARMOR_LOCATIONS.map((loc) => state.armorAllocation[loc]),
  );
  if (!summed.ok) {
    errors.push('Armor allocation must be non-negative whole points');
  }

  const fwsState =
    state.isFixedWingSupport === true
      ? state
      : { ...state, isFixedWingSupport: true };
  const isPatchwork = isFwsArmorStatePatchwork(fwsState, sourceOnly);
  const projected = projectAerospaceEditorMassDocument(fwsState, sourceOnly);
  const armorGaps = projected.gaps.filter((gap) =>
    FWS_ARMOR_GAP_CODES.has(gap.code),
  );

  if (!projected.document) {
    if (summed.ok) {
      errors.push(...formatFwsMaxArmorErrors(summed.total, fwsState.tonnage));
    }
    if (isPatchwork) {
      errors.push(FWS_PATCHWORK_UNSUPPORTED_REASON);
    }
    for (const gap of armorGaps) errors.push(gap.message);
    return Array.from(new Set(errors));
  }
  if (!summed.ok && isPatchwork) {
    errors.push(FWS_PATCHWORK_UNSUPPORTED_REASON);
  }

  const doc = projected.document;
  const hasInvalidBarMaterialGap =
    doc.armorType === undefined &&
    armorGaps.some(
      (gap) =>
        gap.code === 'missing-fws-bar-rating' &&
        gap.field === 'barMaterialRating',
    );
  const hasArmorTechRatingGap = armorGaps.some(
    (gap) => gap.code === 'missing-fws-armor-tech-rating',
  );
  const isBarDoc =
    doc.armorType !== undefined && isSupportBarArmorCode(doc.armorType);

  let sourceErrors: string[] = [];
  if (hasInvalidBarMaterialGap) {
    // Do not let validateFixedWingSupportSourceArmor infer BAR material from
    // barrating when an explicit barMaterialRating was invalid.
    const { barrating: _omitBar, ...restTags } = doc.rawTags;
    const { barRating: _omitBarField, ...restDoc } = doc;
    sourceErrors = validateFixedWingSupportSourceArmor({
      ...restDoc,
      rawTags: restTags,
    });
  } else if (hasArmorTechRatingGap && isBarDoc) {
    // Keep max armor and BAR 2..10 range via the single owners without letting
    // missing/invalid armorTechRating fall back to Tech F or structural rating.
    if (summed.ok) {
      errors.push(...formatFwsMaxArmorErrors(summed.total, fwsState.tonnage));
    }
    const {
      armor_tech_rating: _omitArmorTech,
      structural_tech_rating: _omitStructTech,
      ...restTags
    } = doc.rawTags;
    sourceErrors = validateFixedWingSupportSourceArmor({
      ...doc,
      armor: [0, 0, 0, 0],
      rawTags: restTags,
    });
  } else {
    sourceErrors = validateFixedWingSupportSourceArmor(doc);
  }

  errors.push(...sourceErrors);
  const hasOwnerBarRangeError = sourceErrors.includes(BAR_RANGE_ERROR);
  for (const gap of armorGaps) {
    if (
      gap.code === 'missing-fws-bar-rating' &&
      gap.field === 'barRating' &&
      hasOwnerBarRangeError
    ) {
      continue;
    }
    errors.push(gap.message);
  }

  return Array.from(new Set(errors));
}

/**
 * Maximum total armor points for a FixedWingSupport unit
 * (`TestSupportVehicle.java:149-151,585-620`, `TestEntity.java:1196-1197`):
 * `SVType.FIXED_WING` shares `factor = 1.0` (`4 + trunc(tonnage * 1.0)`) with
 * `SVType.HOVERCRAFT` and `SVType.VTOL` in the single shared owner.
 */
export function getFixedWingSupportMaxArmorPoints(tonnage: number): number {
  if (!Number.isFinite(tonnage) || tonnage <= 0) return 0;
  return getSupportVehicleMaxTotalArmor(GroundMotionType.VTOL, tonnage);
}

/**
 * BLKFile.java:501-525: explicit `armor_type` takes priority over `barrating`;
 * `barrating` selects SV BAR armor (`43..51`) only when `armor_type` is absent.
 */
export function resolveFwsArmorTypeCode(
  document: Pick<
    IBlkDocument,
    'rawTags' | 'armorType' | 'barRating' | 'armorTech'
  >,
): number | undefined {
  const header = readFwsArmorHeader(document);
  if (header.armorTypeField.present) {
    return header.armorTypeField.value !== undefined &&
      Number.isInteger(header.rawArmorType)
      ? header.rawArmorType
      : undefined;
  }
  if (
    header.barField.present &&
    header.barField.value !== undefined &&
    isSupportBarRating(header.rawBarRating)
  ) {
    return barArmorTypeCode(header.rawBarRating);
  }
  return undefined;
}

function resolveFwsTechnology(document: IBlkDocument): {
  readonly techBase: TechBase;
  readonly sourceTechnology?: VehicleSourceTechnologySlice;
} {
  const decodeYear = Number.isInteger(document.year) ? document.year : 3025;
  try {
    const decoded = decodeBlkUnitTechnology(document.type, decodeYear);
    return {
      techBase: decoded.chassisTechBase,
      sourceTechnology: decoded,
    };
  } catch (error) {
    if (!(error instanceof UnitTechnologyDecodeError)) throw error;
    return {
      techBase: isClanSourceChassis(document.type ?? '')
        ? TechBase.CLAN
        : TechBase.INNER_SPHERE,
    };
  }
}

function resolveFwsArmorTechRating(
  rawTags: IBlkDocument['rawTags'],
): number | undefined {
  const tags = rawTags ?? {};
  const structural = parseFwsTechRating(tags, 'structural_tech_rating');
  const structuralFallback =
    typeof structural === 'number' ? structural : undefined;
  const armor = parseFwsTechRating(
    tags,
    'armor_tech_rating',
    structuralFallback,
  );
  return typeof armor === 'number' ? armor : undefined;
}

function resolveFwsEquipmentForArmorRules(
  document: IBlkDocument,
): readonly { readonly equipmentId: string }[] {
  const extracted = extractFwsEquipmentMounts(document);
  if (extracted.ok && extracted.equipment.length > 0) {
    return extracted.equipment;
  }
  return Object.entries(document.rawTags ?? {})
    .filter(([key]) => /equipment$/i.test(key))
    .flatMap(([, value]) =>
      Array.isArray(value) ? value : value.split(/\r?\n/),
    )
    .map((line) =>
      itemAt(
        line
          .trim()
          .replace(/:OMNI$/i, '')
          .split(':'),
        0,
      ).trim(),
    )
    .filter((id) => id.length > 0)
    .map((equipmentId) => ({ equipmentId }));
}

/**
 * Validate FixedWingSupport armor limits, uniform over-allocation, BAR 2..10 &
 * tech-rating bounds, and non-BAR Armored Chassis Mod via the shared
 * `TestSupportVehicle` owners (`armorLimits.ts`, `supportArmorRules.ts`).
 */
export function validateFixedWingSupportSourceArmor(
  document: IBlkDocument,
): string[] {
  if (!isFixedWingSupportSource(document.unitType)) return [];
  if (!Number.isFinite(document.tonnage) || document.tonnage <= 0) return [];
  if (
    !Array.isArray(document.armor) ||
    document.armor.length !== 4 ||
    document.armor.some((points) => !Number.isSafeInteger(points) || points < 0)
  ) {
    return [];
  }

  const totalArmorPoints = document.armor.reduce((sum, val) => sum + val, 0);
  const maxArmorPoints = getFixedWingSupportMaxArmorPoints(document.tonnage);
  const errors = formatFwsMaxArmorErrors(totalArmorPoints, document.tonnage);

  const header = readFwsArmorHeader(document);
  if (
    header.armorTypeField.present &&
    (header.armorTypeField.value === undefined ||
      !Number.isInteger(header.rawArmorType))
  ) {
    return errors;
  }

  if (
    isFwsBlkPatchwork({
      rawTags: document.rawTags,
      armorType: document.armorType,
    })
  ) {
    errors.push(FWS_PATCHWORK_UNSUPPORTED_REASON);
    return errors;
  }

  const { techBase, sourceTechnology } = resolveFwsTechnology(document);
  const armorTechRating = resolveFwsArmorTechRating(document.rawTags);
  const equipment = resolveFwsEquipmentForArmorRules(document);

  if (header.barField.present && header.barField.value === undefined) {
    return errors;
  }
  if (
    header.armorTechField.present &&
    header.armorTechField.value === undefined
  ) {
    return errors;
  }

  const armorTechLevel = header.armorTechField.value;
  let armorType: number;
  let barRating: number;
  let usesBarArmor: boolean | undefined;

  if (header.rawArmorType !== undefined) {
    const materialBar = barRatingFromArmorCode(header.rawArmorType);
    if (materialBar === undefined) {
      const clanArmor = resolveVehicleClanArmor(
        armorTechLevel,
        techBase === TechBase.CLAN,
      );
      if (
        supportPatchworkPointsPerTon(header.rawArmorType, clanArmor) ===
        undefined
      ) {
        // Unsupported uniform armor_type already fails closed on the mass path.
        return errors;
      }
    }
    armorType = header.rawArmorType;
    // FixedWingSupport.java:70: omitted barrating stays 0.
    barRating =
      header.barField.present && header.rawBarRating !== undefined
        ? header.rawBarRating
        : 0;
  } else if (header.barField.present && header.rawBarRating !== undefined) {
    // BLKFile.java:501-513: barrating selects BAR material when armor_type is absent;
    // preserve BAR classification even when out-of-range so supportArmorRules reports BAR 2..10.
    barRating = header.rawBarRating;
    armorType = isSupportBarRating(header.rawBarRating)
      ? barArmorTypeCode(header.rawBarRating)
      : 0;
    usesBarArmor = true;
  } else {
    // Missing both armor_type and barrating already fails closed on the mass path.
    return errors;
  }

  errors.push(
    ...validateSupportVehicleArmorRules({
      armorType,
      ...(armorTechLevel !== undefined ? { armorTechLevel } : {}),
      techBase,
      ...(sourceTechnology !== undefined ? { sourceTechnology } : {}),
      barRating,
      ...(usesBarArmor !== undefined ? { usesBarArmor } : {}),
      ...(armorTechRating !== undefined ? { armorTechRating } : {}),
      equipment,
      totalArmorPoints,
      maxArmorPoints,
      tonnage: document.tonnage,
    }),
  );

  return errors;
}
