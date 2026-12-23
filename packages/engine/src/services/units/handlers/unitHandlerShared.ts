import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type {
  IBaseUnit,
  IAerospaceMovement,
} from '@/types/unit/BaseUnitInterfaces';
import type { IUnitValidateResult } from '@/types/unit/UnitTypeHandler';

import { Era, TechBase, RulesLevel, WeightClass } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  UNOFFICIAL_RULES_LEVEL,
  UnitTechnologyDecodeError,
  decodeBlkUnitTechnology,
  decodeMtfUnitTechnology,
  type IUnitTechnologyIdentity,
} from '@/utils/construction/unitTechnology';

export interface UnitFieldParseMessages {
  readonly errors: string[];
  readonly warnings: string[];
}

export interface UnitValidationMessages extends UnitFieldParseMessages {
  readonly infos: string[];
}

export function createParseMessages(): UnitFieldParseMessages {
  return { errors: [], warnings: [] };
}

export function createValidationMessages(): UnitValidationMessages {
  return { errors: [], warnings: [], infos: [] };
}

/** Structural numeric checks for source loading, not construction. */
export function pushSourceLoadNumberErrors(
  errors: string[],
  document: IBlkDocument,
  movementField: 'cruiseMP' | 'safeThrust' | 'jumpingMP',
): void {
  const tags = document.rawTags ?? {};
  const movementTag =
    movementField === 'safeThrust' ? 'SafeThrust' : movementField;
  const fields = [
    ['tonnage', document.tonnage, tags['Tonnage'] ?? tags['tonnage']],
    [movementField, document[movementField], tags[movementTag]],
  ] as const;
  for (const [field, value, raw] of fields) {
    const scalar = Array.isArray(raw)
      ? raw.length === 1
        ? raw[0]
        : undefined
      : raw;
    const validRaw =
      raw === undefined ||
      (typeof scalar === 'string' &&
        scalar.trim() !== '' &&
        Number(scalar) === value);
    const validMovement =
      field === 'tonnage' ||
      (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
    if (!Number.isFinite(value) || !validMovement || !validRaw) {
      errors.push(
        `Invalid source field ${field}: expected finite ${
          field === 'tonnage' ? 'tonnage' : 'non-negative integer movement'
        }`,
      );
    }
  }
}

/** Keep source-loaded units consistent with their existing construction validator. */
export function withConstructionDiagnostics<T extends IBaseUnit>(
  unit: T,
  validation: IUnitValidateResult,
): T {
  return {
    ...unit,
    isValid: validation.isValid,
    validationErrors: validation.errors,
  };
}

interface CommonFieldSource {
  readonly chassis: string;
  readonly model: string;
  readonly tonnage: number;
  readonly techBase: string;
  readonly technology: IBlkHeaderTechnology;
  readonly era: string;
  readonly year: number;
  readonly source?: string;
  readonly role?: string;
}

interface CommonUnitFieldOptions {
  readonly commonFields: CommonFieldSource;
  readonly idPrefix: string;
  readonly unitType: UnitType;
  readonly weightClass: WeightClass;
  readonly tonnage?: number;
  readonly totalWeight?: number;
}

interface CombinedCommonUnitFieldOptions extends CommonUnitFieldOptions {
  readonly typeSpecificFields: object;
}

interface CommonUnitFields {
  readonly id: string;
  readonly name: string;
  readonly unitType: UnitType;
  readonly tonnage: number;
  readonly weightClass: WeightClass;
  readonly techBase: TechBase;
  readonly era: Era;
  readonly rulesLevel: RulesLevel;
  readonly metadata: {
    readonly chassis: string;
    readonly model: string;
    readonly year: number;
    readonly rulesLevel: RulesLevel;
    readonly techBase: TechBase;
    readonly role?: string;
  };
  readonly source?: string;
  readonly role?: string;
  readonly bv: number;
  readonly cost: number;
  readonly totalWeight: number;
  readonly remainingTonnage: number;
  readonly isValid: boolean;
  readonly validationErrors: readonly string[];
}

export interface AerospaceUnitCoreFields {
  readonly movement: IAerospaceMovement;
  readonly fuel: number;
  readonly structuralIntegrity: number;
  readonly heatSinks: number;
  readonly heatSinkType: number;
}

export function buildCommonUnitFields({
  commonFields,
  idPrefix,
  unitType,
  weightClass,
  tonnage = commonFields.tonnage,
  totalWeight = tonnage,
}: CommonUnitFieldOptions): CommonUnitFields {
  const { techBase, rulesLevel } = commonFields.technology;
  return {
    id: `${idPrefix}-${Date.now()}`,
    name: `${commonFields.chassis} ${commonFields.model}`.trim(),
    unitType,
    tonnage,
    weightClass,
    techBase,
    era: commonFields.era as Era,
    rulesLevel,
    metadata: {
      chassis: commonFields.chassis,
      model: commonFields.model,
      year: commonFields.year,
      rulesLevel,
      techBase,
      role: commonFields.role,
    },
    source: commonFields.source,
    role: commonFields.role,
    bv: 0,
    cost: 0,
    totalWeight,
    remainingTonnage: 0,
    isValid: true,
    validationErrors: [],
  };
}

export function combineCommonUnitFields<TUnit>({
  commonFields,
  typeSpecificFields,
  ...options
}: CombinedCommonUnitFieldOptions): TUnit {
  return {
    ...buildCommonUnitFields({
      commonFields,
      ...options,
    }),
    ...typeSpecificFields,
  } as TUnit;
}

export { pushTonnageRangeErrors } from '@/utils/validation/unitTonnage';

export function serializeConfigurationWithRulesLevel(
  configuration: string,
  rulesLevel: unknown,
): { readonly configuration: string; readonly rulesLevel: string } {
  return {
    configuration,
    rulesLevel: String(rulesLevel),
  };
}

interface SafeThrustStructuralIntegrityUnit {
  readonly movement: {
    readonly safeThrust: number;
  };
  readonly structuralIntegrity: number;
}

export function pushSafeThrustAndStructureErrors(
  errors: string[],
  unit: SafeThrustStructuralIntegrityUnit,
  safeThrustMessage: string,
  structuralIntegrityMessage: string,
): void {
  if (unit.movement.safeThrust < 1) {
    errors.push(safeThrustMessage);
  }
  if (unit.structuralIntegrity < 1) {
    errors.push(structuralIntegrityMessage);
  }
}

interface EquipmentMapContext<TLocation> {
  readonly mountId: number;
  readonly item: string;
  readonly locationKey: string;
  readonly location: TLocation;
}

export function mapLocationEquipment<TLocation, TEquipment>(
  equipmentByLocation: Record<string, readonly string[]>,
  normalizeLocation: (locationKey: string) => TLocation,
  buildMount: (context: EquipmentMapContext<TLocation>) => TEquipment,
): readonly TEquipment[] {
  const equipment: TEquipment[] = [];
  let mountId = 0;

  for (const [locationKey, items] of Object.entries(equipmentByLocation)) {
    const location = normalizeLocation(locationKey);

    for (const item of items) {
      equipment.push(
        buildMount({ mountId: mountId++, item, locationKey, location }),
      );
    }
  }

  return equipment;
}

export function getRawTagString(
  rawTags: Record<string, string | string[]>,
  key: string,
): string | undefined {
  const value = rawTags[key];
  return Array.isArray(value) ? value[0] : value;
}

export function getRawTagBoolean(
  rawTags: Record<string, string | string[]>,
  key: string,
): boolean {
  const value = getRawTagString(rawTags, key);
  return value?.toLowerCase() === 'true' || value === '1';
}

export function getOptionalRawTagBoolean(
  rawTags: Record<string, string | string[]>,
  key: string,
): boolean | undefined {
  if (rawTags[key] === undefined) return undefined;
  return getRawTagBoolean(rawTags, key);
}

export function getRawTagNumber(
  rawTags: Record<string, string | string[]>,
  key: string,
): number {
  const value = getRawTagString(rawTags, key);
  return value ? parseFloat(value) || 0 : 0;
}

/** Binary source facts; unit Mixed mode is outside this import contract. */
export interface IBlkHeaderTechnology {
  readonly techBase: TechBase;
  readonly rulesLevel: RulesLevel;
}

export class UnsupportedBlkTechnologyError extends Error {}

const CANONICAL_BLK_DECODE_YEAR = 3050;
const BARE_BLK_TECH_TYPES: ReadonlySet<string> = new Set(['IS', 'Clan']);
const QUALIFIED_MIXED_VARIANT_PATTERN =
  /^\s*mixed\s*\((is|clan) chassis\)(?:\s*(advanced|experimental|unofficial))?\s*$/i;
const MIXED_SUFFIX_CANONICAL: Readonly<Record<string, string>> = {
  advanced: ' Advanced',
  experimental: ' Experimental',
  unofficial: ' Unofficial',
};

function tryDecodeCanonicalBlkTechnology(
  type: string,
): IUnitTechnologyIdentity | undefined {
  try {
    return decodeBlkUnitTechnology(type, CANONICAL_BLK_DECODE_YEAR);
  } catch (error) {
    if (error instanceof UnitTechnologyDecodeError) return undefined;
    throw error;
  }
}

function tryDecodeQualifiedMixedVariant(
  type: string,
): IUnitTechnologyIdentity | undefined {
  const match = QUALIFIED_MIXED_VARIANT_PATTERN.exec(type);
  if (!match) return undefined;
  const chassis = match[1].toLowerCase() === 'clan' ? 'Clan' : 'IS';
  const suffixKey = match[2]?.toLowerCase();
  const suffix = suffixKey ? (MIXED_SUFFIX_CANONICAL[suffixKey] ?? '') : '';
  return decodeBlkUnitTechnology(
    `Mixed (${chassis} Chassis)${suffix}`,
    CANONICAL_BLK_DECODE_YEAR,
  );
}

function readLegacyRulesLevel(lower: string): RulesLevel | undefined {
  if (lower.includes('level 1') || lower.includes('introductory')) {
    return RulesLevel.INTRODUCTORY;
  }
  if (lower.includes('level 2') || lower.includes('standard')) {
    return RulesLevel.STANDARD;
  }
  if (lower.includes('level 3') || lower.includes('advanced')) {
    return RulesLevel.ADVANCED;
  }
  if (lower.includes('level 4') || lower.includes('experimental')) {
    return RulesLevel.EXPERIMENTAL;
  }
  return undefined;
}

/** Preserve the existing pure-source family policies, including Level 5 fallback. */
function pureRulesPolicy(unitType: UnitType) {
  const fallback =
    unitType === UnitType.INFANTRY
      ? RulesLevel.INTRODUCTORY
      : unitType === UnitType.PROTOMECH
        ? RulesLevel.ADVANCED
        : RulesLevel.STANDARD;
  const experimental = ![
    UnitType.BATTLE_ARMOR,
    UnitType.CONVENTIONAL_FIGHTER,
    UnitType.SMALL_CRAFT,
    UnitType.DROPSHIP,
    UnitType.JUMPSHIP,
    UnitType.WARSHIP,
    UnitType.SPACE_STATION,
    UnitType.INFANTRY,
  ].includes(unitType);
  return { fallback, experimental };
}

/** @spec openspec/changes/establish-all-unit-data-parity/specs/serialization-formats/spec.md */
export function decodeBlkTechnologyHeader(
  type: string,
  unitType: UnitType,
): IBlkHeaderTechnology {
  const canonical =
    tryDecodeCanonicalBlkTechnology(type) ??
    tryDecodeQualifiedMixedVariant(type);
  // BLKFile.java:704-735: qualified Mixed headers carry a chassis family and
  // a rules level independently of any explicit component technology flags.
  if (canonical?.isMixedTech) {
    if (canonical.rulesLevel === UNOFFICIAL_RULES_LEVEL) {
      throw new UnsupportedBlkTechnologyError(
        'Unsupported BLK rules level Unofficial: RulesLevel has no matching value',
      );
    }
    return {
      techBase: canonical.chassisTechBase,
      rulesLevel: canonical.rulesLevel,
    };
  }
  const policy = pureRulesPolicy(unitType);
  if (canonical) {
    const trimmed = type.trim();
    const level =
      BARE_BLK_TECH_TYPES.has(trimmed) ||
      canonical.rulesLevel === UNOFFICIAL_RULES_LEVEL ||
      (canonical.rulesLevel === RulesLevel.EXPERIMENTAL && !policy.experimental)
        ? undefined
        : canonical.rulesLevel;
    return {
      techBase: canonical.chassisTechBase,
      rulesLevel: level ?? policy.fallback,
    };
  }
  const lower = type.toLowerCase();
  const clan =
    unitType === UnitType.BATTLE_ARMOR
      ? /^clan\b/i.test(type)
      : lower.includes('clan') && !lower.includes('mixed');
  const legacyLevel = readLegacyRulesLevel(lower);
  const level =
    legacyLevel === RulesLevel.EXPERIMENTAL && !policy.experimental
      ? undefined
      : legacyLevel;
  return {
    techBase: clan ? TechBase.CLAN : TechBase.INNER_SPHERE,
    rulesLevel: level ?? policy.fallback,
  };
}

/** Native chassis family only; explicit component flags take precedence at callers. */
export function isClanSourceChassis(type: string): boolean {
  const canonical =
    tryDecodeCanonicalBlkTechnology(type) ??
    tryDecodeQualifiedMixedVariant(type);
  if (canonical) {
    return canonical.chassisTechBase === TechBase.CLAN;
  }
  try {
    return decodeMtfUnitTechnology(type, '2').chassisTechBase === TechBase.CLAN;
  } catch (error) {
    if (!(error instanceof UnitTechnologyDecodeError)) throw error;
  }
  return /^clan\b/i.test(type) || /mixed\s*\(clan chassis\)/i.test(type);
}
