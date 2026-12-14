/**
 * Native BLK input extraction & precondition guards for the advanced-aerospace
 * technology evaluator (`SmallCraft`, `DropShip`, `JumpShip`, `WarShip`,
 * `SpaceStation`).
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `BLKFile.java:192-214,654-742,1950-1995`
 *   - `BLKSmallCraftFile.java:154-270`, `BLKDropshipFile.java:137-315`,
 *     `BLKJumpshipFile.java:201-315`, `BLKWarshipFile.java:167-169,217-360`,
 *     `BLKSpaceStationFile.java:165-167,197-315`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import {
  findBlkField,
  readBlkArmorTechLevel,
  readBlkFieldLines,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { TechBase } from '@/types/enums/TechBase';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';

import type {
  AdvancedAerospaceTechFamily,
  AdvancedAerospaceTechVerifier,
  IAdvancedAerospaceTechOptions,
} from './advancedTechnology.types';
import type { Source } from './sourceWeight';

import { hasNativeBlkHeader } from '../blkSourceMass';
import {
  decodeBlkUnitTechnology,
  isCompoundTechLevel,
  toCompoundTechLevel,
  toSimpleRulesOrdinal,
  UnitTechnologyDecodeError,
  type CompoundTechLevel,
  type IUnitTechnologyIdentity,
  type SimpleRulesOrdinal,
} from '../unitTechnology';
import {
  hasOriginalBuildYear,
  resolveValidationYears,
} from '../validationYear';
import {
  resolveLargeAerospaceArmorFact,
  TA_NONE_STRUCTURE,
  TA_STANDARD_STRUCTURE,
  type IResolvedLargeAerospaceArmorFact,
  type ISystemTechComponentFact,
} from './advancedTechnologyFacts';
import { parseAerospaceBlkMountLine } from './aerospacePayloadTokens';
import {
  getAerospaceVerifierFamily,
  isAerospaceSourcePrimitive,
  isFighterAerospaceFamily,
  isFixedWingSupportSource,
  resolveAerospaceChassisFamily,
} from './sourceFamily';

/** Exact per-loader location order (including legacy BLK location names). */
const LOADER_EQUIPMENT_LOCATIONS: Readonly<
  Record<AdvancedAerospaceTechFamily, readonly string[]>
> = {
  smallCraft: ['Nose', 'Left Side', 'Right Side', 'Aft', 'Hull'],
  dropShip: ['Nose', 'Left Side', 'Right Side', 'Aft', 'Hull'],
  jumpShip: [
    'Nose',
    'Left Front Side',
    'Right Front Side',
    'Aft Left Side',
    'Aft Right Side',
    'Aft',
    'Hull',
    'Front Right Side',
    'Front Left Side',
  ],
  warShip: [
    'Nose',
    'Left Front Side',
    'Right Front Side',
    'Aft Left Side',
    'Aft Right Side',
    'Aft',
    'Hull',
    'Left Broadsides',
    'Right Broadsides',
    'Front Right Side',
    'Front Left Side',
    'Right Broadside',
    'Left Broadside',
  ],
  spaceStation: [
    'Nose',
    'Left Front Side',
    'Right Front Side',
    'Aft Left Side',
    'Aft Right Side',
    'Aft',
    'Hull',
    'Front Right Side',
    'Front Left Side',
  ],
};

export interface IExtractedMountLine {
  readonly location: string;
  readonly rawLine: string;
  readonly lookupToken: string;
  readonly isAmmoTokenHint: boolean;
  readonly ammoShots?: number;
}

export interface IExtractedAdvancedAerospaceInputs {
  readonly family: AdvancedAerospaceTechFamily;
  readonly verifier: AdvancedAerospaceTechVerifier;
  readonly unitYear: number;
  readonly tonnage: number;
  readonly identity: IUnitTechnologyIdentity;
  readonly isClan: boolean;
  readonly isMixedTech: boolean;
  readonly unitCompoundTechLevel: CompoundTechLevel;
  readonly unitTechLevelOrdinal: SimpleRulesOrdinal;
  readonly ammoTechLevel: CompoundTechLevel;
  readonly ammoRulesLevelOrdinal: SimpleRulesOrdinal;
  readonly validationYears: readonly number[];
  readonly usedOriginalBuildYear: boolean;
  readonly armor: IResolvedLargeAerospaceArmorFact;
  readonly structureFact: ISystemTechComponentFact;
  readonly collarType: number;
  readonly isModularOrKFAdapter: boolean;
  readonly isPrimitive: boolean;
  readonly mounts: readonly IExtractedMountLine[];
  readonly exemptedByIllegalDesignQuirk: boolean;
  readonly exemptedByCanonBuild: boolean;
}

export type AdvancedAerospaceInputExtraction =
  | { readonly kind: 'ok'; readonly inputs: IExtractedAdvancedAerospaceInputs }
  | { readonly kind: 'not-applicable'; readonly reason: string }
  | {
      readonly kind: 'unsupported';
      readonly family?: AdvancedAerospaceTechFamily;
      readonly reasons: readonly string[];
    };

export function resolveAdvancedAerospaceFamily(
  unitType: string,
): AdvancedAerospaceTechFamily | undefined {
  if (isFixedWingSupportSource(unitType)) return undefined;
  const family = resolveAerospaceChassisFamily(unitType);
  if (!family || isFighterAerospaceFamily(family)) {
    return undefined;
  }
  return family;
}

/**
 * True iff `source` is a full native BLK document (not a partial catalog-view
 * projection) for `SmallCraft`, `DropShip`, `JumpShip`, `WarShip`, or `SpaceStation`.
 */
export function isNativeAdvancedAerospaceSource(
  source: Source,
): source is IBlkDocument {
  if (!resolveAdvancedAerospaceFamily(source.unitType)) return false;
  return source.mappedUnitType !== undefined && hasNativeBlkHeader(source);
}

function collectLocationLines(
  source: IBlkDocument,
  family: AdvancedAerospaceTechFamily,
):
  | { readonly ok: true; readonly mounts: readonly IExtractedMountLine[] }
  | { readonly ok: false; readonly reasons: readonly string[] } {
  const locations = LOADER_EQUIPMENT_LOCATIONS[family];
  const hasAnyRawEquipmentBlock = Object.keys(source.rawTags).some((key) =>
    /equipment$/i.test(key),
  );
  const mounts: IExtractedMountLine[] = [];
  const parseErrors: string[] = [];

  const pushRawLines = (location: string, rawLines: readonly string[]) => {
    for (const rawLine of rawLines) {
      const parsed = parseAerospaceBlkMountLine(rawLine);
      if (!parsed) continue;
      if (!parsed.ok) {
        parseErrors.push(
          `Unsupported equipment line syntax in ${location}: ${parsed.message}`,
        );
        continue;
      }
      mounts.push({
        location,
        rawLine: parsed.rawToken,
        lookupToken: parsed.lookupToken,
        isAmmoTokenHint: parsed.ammoShots !== undefined,
        ...(parsed.ammoShots !== undefined
          ? { ammoShots: parsed.ammoShots }
          : {}),
      });
    }
  };

  for (const location of locations) {
    // BLKDropshipFile.java:237-245: LongTomIIICannon transporter injects Nose mounts.
    if (family === 'dropShip' && location === 'Nose') {
      const transporters =
        findBlkField(source.rawTags, 'transporters') ??
        source.transporters ??
        [];
      if (transporters.some((t) => t === 'LongTomIIICannon')) {
        pushRawLines('Nose', ['ISLongTom', 'ISLongTomAmmo:125']);
      }
    }

    if (hasAnyRawEquipmentBlock) {
      const tagLines = findBlkField(source.rawTags, `${location} Equipment`);
      if (tagLines) pushRawLines(location, tagLines);
    } else if (source.equipmentByLocation) {
      const targetLower = location.toLowerCase();
      for (const [key, value] of Object.entries(source.equipmentByLocation)) {
        const norm = key
          .trim()
          .replace(/\s+equipment$/i, '')
          .toLowerCase();
        if (norm === targetLower) {
          pushRawLines(location, value);
        }
      }
    }
  }

  return parseErrors.length > 0
    ? { ok: false, reasons: parseErrors }
    : { ok: true, mounts };
}

// MegaMek 48fcb2f64, Entity.java:183-191. BLKFile.java:201-214 ignores
// unrecognized tokens and uses case-sensitive enum names.
const INVALID_SOURCE_BUILD_REASONS = new Set([
  'UNIT_OLDER_THAN_EQUIPMENT_INTRO_YEAR',
  'NOT_ENOUGH_SLOT_COUNT',
  'UNIT_OVERWEIGHT',
  'INVALID_OR_OUTDATED_BUILD',
  'INCOMPLETE_BUILD',
  'INVALID_ENGINE',
  'INVALID_CREW',
]);

/** Entity.java:3496-3500,19205-19210, BLKFile.java:141-156,
 * MtfFile.java:197 and MekFileParser.java:210-215,817. */
function canonUnitWithInvalidBuild(
  source: IBlkDocument,
  canonUnitNames: ReadonlySet<string> | undefined,
): boolean {
  if (!canonUnitNames?.size) return false;
  const shortName = source.model?.trim()
    ? `${source.name} ${source.model}`
    : source.name;
  if (!canonUnitNames.has(shortName)) return false;
  const mulId = readBlkInteger(source.rawTags, 'mul id:', source.mulId).value;
  return (
    mulId !== undefined &&
    mulId >= 0 &&
    readBlkFieldLines(source.rawTags, 'invalidSourceBuildReasons').some(
      (reason) => INVALID_SOURCE_BUILD_REASONS.has(reason),
    )
  );
}

function hasIllegalDesignQuirk(source: IBlkDocument): boolean {
  const fromField = source.quirks ?? [];
  const fromTags = readBlkFieldLines(source.rawTags, 'quirks');
  return [...fromField, ...fromTags].some(
    (q) => q.trim().toLowerCase() === 'illegal_design',
  );
}

/**
 * Validate and extract all deterministic BLK technology inputs for a native
 * large/advanced aerospace document, failing closed on partial projections
 * or malformed construction tags.
 */
export function extractAdvancedAerospaceTechInputs(
  source: Source,
  options?: IAdvancedAerospaceTechOptions,
): AdvancedAerospaceInputExtraction {
  const family = resolveAdvancedAerospaceFamily(source.unitType);
  if (!family) {
    return {
      kind: 'not-applicable',
      reason: `Unit type "${source.unitType}" is outside TestSmallCraft / TestAdvancedAerospace advanced technology checks`,
    };
  }
  const fail = (...reasons: string[]): AdvancedAerospaceInputExtraction => ({
    kind: 'unsupported',
    family,
    reasons,
  });

  if (!isNativeAdvancedAerospaceSource(source)) {
    return fail(
      `Non-native "${source.unitType}" projection lacks full BLK tags (UnitType/mappedUnitType) required for TestEntity.hasIllegalTechLevels`,
    );
  }
  if (
    options?.validationYear !== undefined &&
    !Number.isFinite(options.validationYear)
  ) {
    return fail(
      `Invalid non-finite validationYear: ${String(options.validationYear)}`,
    );
  }
  if (!Number.isInteger(source.year) || source.year <= 0) {
    return fail(`Missing or non-positive BLK <year>: ${String(source.year)}`);
  }

  let identity: IUnitTechnologyIdentity;
  try {
    identity = decodeBlkUnitTechnology(source.type, source.year);
  } catch (error) {
    if (error instanceof UnitTechnologyDecodeError) {
      return fail(error.message);
    }
    throw error;
  }

  const unitCompoundTechLevel = toCompoundTechLevel(identity);
  const unitTechLevelOrdinal = toSimpleRulesOrdinal(unitCompoundTechLevel);
  const ammoTechLevel: CompoundTechLevel =
    options?.ammoTechLevel ?? unitCompoundTechLevel;
  if (!isCompoundTechLevel(ammoTechLevel)) {
    return fail(`Unsupported ammoTechLevel: ${String(ammoTechLevel)}`);
  }
  const ammoRulesLevelOrdinal = toSimpleRulesOrdinal(ammoTechLevel);
  const isClan = identity.chassisTechBase === TechBase.CLAN;
  const isMixedTech = identity.isMixedTech;

  const origBuildField = readBlkInteger(
    source.rawTags,
    'originalBuildYear',
    source.originalBuildYear,
  );
  if (origBuildField.present && origBuildField.value === undefined) {
    return fail('Malformed <originalBuildYear> tag');
  }
  const originalBuildYear = origBuildField.value;
  const validationYears = resolveValidationYears(
    source.year,
    originalBuildYear,
    options?.validationYear,
  );
  const usedOriginalBuildYear =
    hasOriginalBuildYear(source.year, originalBuildYear) &&
    validationYears.length > 1;

  const armorTypeField = readBlkInteger(
    source.rawTags,
    'armor_type',
    source.armorType,
  );
  if (armorTypeField.present && armorTypeField.value === undefined) {
    return fail('Malformed <armor_type> tag');
  }
  const armorTechField = readBlkArmorTechLevel(
    source.rawTags,
    source.armorTech,
  );
  if (armorTechField.present && armorTechField.value === undefined) {
    return fail('Malformed <armor_tech_level> / <armor_tech> tag');
  }
  const rawArmorClan =
    armorTechField.present && armorTechField.value !== undefined
      ? isClanTechLevel(armorTechField.value)
      : isClan;

  const armorResolution = resolveLargeAerospaceArmorFact({
    rawArmorCode: armorTypeField.value ?? 41,
    rawArmorClan,
    unitClan: isClan,
    isMixedTech,
  });
  if (!armorResolution.ok) return fail(armorResolution.reason);

  if (family === 'warShip') {
    const kfCore = readBlkInteger(source.rawTags, 'kf_core');
    if (kfCore.present && kfCore.value === undefined) {
      return fail('Malformed <kf_core> tag on WarShip');
    }
  }

  const structureField = readBlkInteger(
    source.rawTags,
    'internal_type',
    source.internalType,
  );
  if (structureField.present && structureField.value === undefined) {
    return fail('Malformed <internal_type> tag');
  }
  const structureCode = structureField.value ?? 0;
  if (structureCode !== 0 && structureCode !== -1) {
    return fail(
      `Unsupported large-aerospace <internal_type> code ${structureCode} (only 0 Standard and -1 None are proved)`,
    );
  }

  let collarType = 0;
  if (family === 'dropShip') {
    const collarField = readBlkInteger(source.rawTags, 'collartype');
    if (collarField.present && collarField.value === undefined) {
      return fail('Malformed <collartype> tag on DropShip');
    }
    collarType = collarField.value ?? 0;
  }

  const isModularOrKFAdapter =
    family === 'spaceStation' &&
    findBlkField(source.rawTags, 'modular') !== undefined;
  if (
    isModularOrKFAdapter &&
    (!Number.isFinite(source.tonnage) || source.tonnage <= 0)
  ) {
    return fail(
      'Modular SpaceStation requires positive finite tonnage to distinguish K-F adapter (<=100kt) vs modular (>100kt)',
    );
  }

  const collected = collectLocationLines(source, family);
  if (!collected.ok) return fail(...collected.reasons);

  const verifier = getAerospaceVerifierFamily(
    family,
  ) as AdvancedAerospaceTechVerifier;
  const isPrimitive = isAerospaceSourcePrimitive({
    ...source,
    armorType: armorResolution.armor.armorCode,
  });

  return {
    kind: 'ok',
    inputs: {
      family,
      verifier,
      unitYear: source.year,
      tonnage: source.tonnage,
      identity,
      isClan,
      isMixedTech,
      unitCompoundTechLevel,
      unitTechLevelOrdinal,
      ammoTechLevel,
      ammoRulesLevelOrdinal,
      validationYears,
      usedOriginalBuildYear,
      armor: armorResolution.armor,
      structureFact:
        structureCode === -1 ? TA_NONE_STRUCTURE : TA_STANDARD_STRUCTURE,
      collarType,
      isModularOrKFAdapter,
      isPrimitive,
      mounts: collected.mounts,
      exemptedByIllegalDesignQuirk: hasIllegalDesignQuirk(source),
      exemptedByCanonBuild: canonUnitWithInvalidBuild(
        source,
        options?.canonUnitNames,
      ),
    },
  };
}
