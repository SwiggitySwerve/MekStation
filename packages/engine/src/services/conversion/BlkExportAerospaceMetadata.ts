/**
 * Validated metadata resolution and BLK tag emission for FixedWingSupport,
 * ConventionalFighter, Omni Aerospace, and SmallCraft BLK export.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:922,1060-1068,1285-1287,1307-1318,1371-1373`
 * - `BLKAeroSpaceFighterFile.java:96-98,212`
 * - `BLKConvFighterFile.java:165-167,174`
 * - `BLKFixedWingSupportFile.java:132-147,168,170-172`
 * - `BLKSmallCraftFile.java:68-70,102-108,200-204`
 * - `SmallCraft.java:783-796`; `Entity.java:351,17917-17922`; `Aero.java:437-439`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { ISmallCraft } from '@/types/unit/AerospaceInterfaces';
import type { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

import { mapAerospaceArmorType } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper.helpers';
import { TechBase } from '@/types/enums/TechBase';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import armorCodes from '@/types/formats/blk-armor-codes.json';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { usesSmallCraftStandardArmor } from '@/utils/construction/aerospace/aerospaceArmorIdentity';
import {
  computeInstalledAerospaceArmorTonnage,
  hasMeaningfulAerospacePaidArmorDivergence,
  isUniformPaidArmorAerospace,
  serializeAerospacePaidArmorFields,
  sumAerospaceArmorAllocation,
} from '@/utils/construction/aerospace/aerospacePaidArmorIdentity';
import { DEFAULT_SUPPORT_ENGINE_TECH_RATING } from '@/utils/construction/vehicle/engine';

import type { ExportableAerospaceUnit } from './BlkExportAerospaceHelpers';

import {
  readBlkArmorTechLevel,
  readBlkFieldLines,
  readBlkInteger,
} from './blkConstructionFields';
import { validateSupportTechRating } from './BlkExportCommon';
import { tag } from './BlkExportServiceCore.writers';
import {
  resolveSmallCraftUnitPaidTonnage,
  validateSmallCraftArmorTonnage,
} from './smallCraftArmorWeight';
import { isClanSourceChassis } from './ValueMappings';

export interface ResolvedAerospaceExportMetadata {
  readonly structuralTechRating?: number;
  readonly engineTechRating?: number;
  readonly armorTechRating?: number;
  readonly baseChassisFireConWeight?: number;
  readonly originalBuildYear?: number;
  readonly omniPodHeatSinks?: number;
  readonly smallCraftDesignType?: 0 | 1;
  readonly smallCraftLifeBoats?: number;
  readonly smallCraftEscapePods?: number;
  readonly smallCraftArmorWeight?: number;
}

function pushOptionalTag(
  lines: string[],
  name: string,
  value: number | undefined,
): void {
  if (value !== undefined) lines.push(tag(name, value.toString()));
}

function validateNonNegativeInt(
  value: number | undefined,
  label: string,
  errors: string[],
): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 0) {
    errors.push(`Invalid ${label}: ${value}`);
    return undefined;
  }
  return value;
}

/**
 * Compare a parsed Small Craft paid `<armorWeight>` against installed
 * allocation via the single pure `aerospacePaidArmorIdentity` owner
 * (`BLKSmallCraftFile.java:200-204`, `BLKFile.java:1371-1373`, `SmallCraft.java:783-796`).
 */
export function resolveSmallCraftBlkArmorWeightDivergence(input: {
  readonly paidTonnage: number;
  readonly tonnage: number;
  readonly techBase: TechBase;
  readonly chassisTechBase: TechBase;
  readonly effectiveArmorTechBase: TechBase;
  readonly motionType: AerospaceMotionType;
  readonly structuralIntegrity: number;
  readonly armorTypeTag: string;
  readonly armorTypeByArc?: Readonly<Record<string, number>>;
  readonly armorByArc: Readonly<Record<string, number>>;
}): number | undefined {
  const { paidTonnage, armorTypeTag, effectiveArmorTechBase, armorByArc } =
    input;
  const paid = paidTonnage === 0 ? 0 : paidTonnage;
  const armorType = mapAerospaceArmorType(armorTypeTag, effectiveArmorTechBase);
  const { armorTypeByArc } = input;
  if (
    armorTypeTag === 'BAR' ||
    !isUniformPaidArmorAerospace({
      isFixedWingSupport: false,
      armorType,
      armorTypeByArc,
    })
  ) {
    return undefined;
  }
  const armorPoints = sumAerospaceArmorAllocation(armorByArc);
  if (!Number.isFinite(armorPoints)) {
    throw new RangeError('Invalid SmallCraft armor allocation for armorWeight');
  }
  const installed = computeInstalledAerospaceArmorTonnage({
    ...input,
    aerospaceSubType: AerospaceSubType.SMALL_CRAFT,
    armorType,
    smallCraftArmorType: armorTypeTag,
    smallCraftArmorTechBase: usesSmallCraftStandardArmor(armorTypeTag)
      ? effectiveArmorTechBase
      : undefined,
    armorPoints,
  });
  return hasMeaningfulAerospacePaidArmorDivergence(paid, installed)
    ? paid
    : undefined;
}

/**
 * Resolve native `ISmallCraft` `<armorWeight>` from explicit `unit.armorTonnage`
 * or unedited `nativeDoc`, dropping stale imported mass on armor-affecting
 * edits where no new explicit budget is supplied and emitting only when paid
 * weight diverges from installed allocation (`BLKFile.java:1371-1373`,
 * `BLKSmallCraftFile.java:200-204`).
 */
function resolveNativeSmallCraftArmorWeight(
  unit: ISmallCraft,
  nativeDoc: IBlkDocument | undefined,
  isClanChassis: boolean | undefined,
  errors: string[],
): number | undefined {
  const resolvedPaid = resolveSmallCraftUnitPaidTonnage(
    unit,
    nativeDoc,
    isClanChassis,
  );
  if (!resolvedPaid.ok) {
    errors.push(resolvedPaid.error);
    return undefined;
  }
  if (resolvedPaid.value === undefined) return undefined;

  const normalizedCode = unit.armorType === 0 ? 41 : unit.armorType;
  const armorTypeTag = Object.entries(armorCodes).find(
    ([key]) => Number(key) === normalizedCode,
  )?.[1];
  if (armorTypeTag === undefined) {
    errors.push(`Unsupported SmallCraft armor_type: ${unit.armorType}`);
    return undefined;
  }
  const chassisTechBase =
    (isClanChassis ??
    (nativeDoc !== undefined
      ? isClanSourceChassis(nativeDoc.type)
      : unit.techBase === TechBase.CLAN))
      ? TechBase.CLAN
      : TechBase.INNER_SPHERE;
  const nativeArmorTypeUnchanged =
    nativeDoc !== undefined && unit.armorType === (nativeDoc.armorType ?? 0);
  const armorTech = nativeArmorTypeUnchanged
    ? readBlkArmorTechLevel(nativeDoc.rawTags, nativeDoc.armorTech)
    : undefined;
  const effectiveArmorTechBase =
    armorTech?.present && armorTech.value !== undefined
      ? isClanTechLevel(armorTech.value)
        ? TechBase.CLAN
        : TechBase.INNER_SPHERE
      : chassisTechBase;
  try {
    return resolveSmallCraftBlkArmorWeightDivergence({
      ...unit,
      paidTonnage: resolvedPaid.value,
      chassisTechBase,
      effectiveArmorTechBase,
      armorTypeTag,
    });
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
    return undefined;
  }
}

export function resolveAerospaceExportMetadata(
  unit: ExportableAerospaceUnit,
  nativeDoc: IBlkDocument | undefined,
  options: {
    readonly isFws: boolean;
    readonly isSmallCraft: boolean;
    readonly isClanChassis?: boolean;
  },
  errors: string[],
): ResolvedAerospaceExportMetadata {
  let structuralTechRating: number | undefined;
  let engineTechRating: number | undefined;
  let armorTechRating: number | undefined;
  let baseChassisFireConWeight: number | undefined;

  if (options.isFws) {
    const liveStruct =
      'structuralTechRating' in unit ? unit.structuralTechRating : undefined;
    const liveEngine =
      'engineTechRating' in unit ? unit.engineTechRating : undefined;
    const liveArmor =
      'armorTechRating' in unit ? unit.armorTechRating : undefined;
    structuralTechRating =
      liveStruct ??
      readBlkInteger(nativeDoc?.rawTags, 'structural_tech_rating').value ??
      DEFAULT_SUPPORT_ENGINE_TECH_RATING;
    engineTechRating =
      liveEngine ??
      readBlkInteger(nativeDoc?.rawTags, 'engine_tech_rating').value ??
      structuralTechRating;
    armorTechRating =
      liveArmor ??
      (nativeDoc !== undefined
        ? (readBlkInteger(nativeDoc.rawTags, 'armor_tech_rating').value ??
          structuralTechRating)
        : undefined);
    validateSupportTechRating(
      structuralTechRating,
      'structural_tech_rating',
      errors,
    );
    validateSupportTechRating(engineTechRating, 'engine_tech_rating', errors);
    if (armorTechRating !== undefined) {
      validateSupportTechRating(armorTechRating, 'armor_tech_rating', errors);
    }

    if ('baseChassisFireConWeight' in unit) {
      if (unit.baseChassisFireConWeight !== undefined) {
        if (
          !Number.isFinite(unit.baseChassisFireConWeight) ||
          unit.baseChassisFireConWeight < 0
        ) {
          errors.push(
            `Invalid FixedWingSupport baseChassisFireConWeight: ${unit.baseChassisFireConWeight}`,
          );
        } else {
          baseChassisFireConWeight = unit.baseChassisFireConWeight;
        }
      }
    } else {
      const rawFireCon = readBlkFieldLines(
        nativeDoc?.rawTags,
        'baseChassisFireConWeight',
      )[0];
      if (rawFireCon !== undefined) {
        const parsedFireCon = Number(rawFireCon);
        if (Number.isFinite(parsedFireCon) && parsedFireCon >= 0) {
          baseChassisFireConWeight = parsedFireCon;
        }
      }
    }
  }

  let originalBuildYear: number | undefined;
  if ('originalBuildYear' in unit) {
    if (unit.originalBuildYear !== undefined) {
      if (
        !Number.isInteger(unit.originalBuildYear) ||
        unit.originalBuildYear <= 0
      ) {
        errors.push(`Invalid originalBuildYear: ${unit.originalBuildYear}`);
      } else {
        originalBuildYear = unit.originalBuildYear;
      }
    }
  } else if (
    nativeDoc?.originalBuildYear !== undefined &&
    Number.isInteger(nativeDoc.originalBuildYear) &&
    nativeDoc.originalBuildYear > 0
  ) {
    originalBuildYear = nativeDoc.originalBuildYear;
  }

  const omniPodHeatSinks =
    'isOmni' in unit && unit.isOmni && 'omniPodHeatSinks' in unit
      ? validateNonNegativeInt(
          unit.omniPodHeatSinks,
          'omniPodHeatSinks',
          errors,
        )
      : undefined;

  let smallCraftDesignType: 0 | 1 | undefined;
  let smallCraftLifeBoats: number | undefined;
  let smallCraftEscapePods: number | undefined;
  let smallCraftArmorWeight: number | undefined;
  if (options.isSmallCraft) {
    if ('passengers' in unit) {
      smallCraftArmorWeight = resolveNativeSmallCraftArmorWeight(
        unit,
        nativeDoc,
        options.isClanChassis,
        errors,
      );
    } else if ('armorAllocation' in unit) {
      if ('designType' in unit && unit.designType !== undefined) {
        if (unit.designType !== 0 && unit.designType !== 1) {
          errors.push(`Invalid SmallCraft designtype: ${unit.designType}`);
        } else {
          smallCraftDesignType = unit.designType;
        }
      }
      smallCraftLifeBoats =
        'lifeBoats' in unit
          ? validateNonNegativeInt(
              unit.lifeBoats,
              'SmallCraft life_boat',
              errors,
            )
          : undefined;
      smallCraftEscapePods =
        'escapePods' in unit
          ? validateNonNegativeInt(
              unit.escapePods,
              'SmallCraft escape_pod',
              errors,
            )
          : undefined;
      const validatedArmorTonnage = validateSmallCraftArmorTonnage(
        unit.armorTonnage,
      );
      if (!validatedArmorTonnage.ok) {
        errors.push(validatedArmorTonnage.error);
      } else {
        smallCraftArmorWeight = serializeAerospacePaidArmorFields({
          ...unit,
          aerospaceSubType: AerospaceSubType.SMALL_CRAFT,
        }).paidTonnage;
      }
    }
  }

  return {
    structuralTechRating,
    engineTechRating,
    armorTechRating,
    baseChassisFireConWeight,
    originalBuildYear,
    omniPodHeatSinks,
    smallCraftDesignType,
    smallCraftLifeBoats,
    smallCraftEscapePods,
    smallCraftArmorWeight,
  };
}

function appendSmallCraftTrailingMetadataTags(
  lines: string[],
  unit: ExportableAerospaceUnit,
  nativeDoc: IBlkDocument | undefined,
  meta: ResolvedAerospaceExportMetadata,
): void {
  if ('passengers' in unit) {
    lines.push(tag('crew', unit.crew.toString()));
    lines.push(tag('passengers', unit.passengers.toString()));
    lines.push(tag('life_boat', unit.lifeBoats.toString()));
    lines.push(tag('escape_pod', unit.escapePods.toString()));
    pushOptionalTag(lines, 'marines', nativeDoc?.marines);
    pushOptionalTag(lines, 'officers', nativeDoc?.officers);
    pushOptionalTag(lines, 'gunners', nativeDoc?.gunners);
    pushOptionalTag(lines, 'designtype', nativeDoc?.designType);
  } else {
    pushOptionalTag(lines, 'designtype', meta.smallCraftDesignType);
    if ('crew' in unit && unit.crew !== null) {
      lines.push(tag('crew', unit.crew.crew.toString()));
      lines.push(tag('passengers', unit.crew.passengers.toString()));
      if (unit.crew.marines > 0) {
        lines.push(tag('marines', unit.crew.marines.toString()));
      }
    }
    pushOptionalTag(lines, 'life_boat', meta.smallCraftLifeBoats);
    pushOptionalTag(lines, 'escape_pod', meta.smallCraftEscapePods);
  }
  // BLKFile.java:1371-1373: write <armorWeight> only when paid diverges from installed.
  pushOptionalTag(lines, 'armorWeight', meta.smallCraftArmorWeight);
}

export function appendAerospaceTrailingMetadataTags(
  lines: string[],
  unit: ExportableAerospaceUnit,
  nativeDoc: IBlkDocument | undefined,
  meta: ResolvedAerospaceExportMetadata,
  options: {
    readonly blkUnitType: string;
    readonly isFws: boolean;
    readonly isSmallCraft: boolean;
    readonly barRating?: number;
  },
): void {
  if (options.isFws) {
    pushOptionalTag(lines, 'barrating', options.barRating);
    pushOptionalTag(lines, 'structural_tech_rating', meta.structuralTechRating);
    pushOptionalTag(lines, 'engine_tech_rating', meta.engineTechRating);
    pushOptionalTag(
      lines,
      'baseChassisFireConWeight',
      meta.baseChassisFireConWeight,
    );
  }

  if (
    options.blkUnitType === 'ConvFighter' &&
    (('vstol' in unit && unit.vstol === true) ||
      (!('vstol' in unit) &&
        nativeDoc !== undefined &&
        readBlkFieldLines(nativeDoc.rawTags, 'vstol').length > 0))
  ) {
    lines.push(tag('vstol', '1'));
  }

  if ('isOmni' in unit && unit.isOmni) {
    lines.push(tag('omni', '1'));
    pushOptionalTag(lines, 'omnipodheatsinks', meta.omniPodHeatSinks);
  }

  pushOptionalTag(lines, 'originalBuildYear', meta.originalBuildYear);

  if (!options.isSmallCraft) return;
  appendSmallCraftTrailingMetadataTags(lines, unit, nativeDoc, meta);
}
