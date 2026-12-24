/**
 * Guarded source-fact readers and armor/engine tech-side helpers for
 * `aerospaceDefinitionMapper.ts`.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKAeroSpaceFighterFile.java:96-98,117-123`
 * - `BLKConvFighterFile.java:108-114,165-167`
 * - `BLKFixedWingSupportFile.java:132-147,170-172`
 * - `BLKSmallCraftFile.java:68-70,102-108`
 * - `BLKFile.java:501-525,1308,1547-1580,1950-1958`; `Entity.java:351,17850-17875,17917-17929`
 * - `Aero.java:437-439`; `ArmorType.java:96-101,565-664,783-784,822-851,887-917,1130-1131`
 * - `BVCalculator.java:1489-1498`
 */

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { sourceQuirkFields } from '@/utils/serialization/designQuirks';

import type { UnitDefinitionForFamily } from './definitionTypes';

import {
  isSideDependentArmorTag,
  resolveBlkArmorIdentity,
  resolveDefinitionComponentTechBase,
} from './componentMappers';
import { UnsupportedUnitConfigurationError } from './movementConfiguration';

type AerospaceDefinition = UnitDefinitionForFamily<'aerospace'>;

/** Integer tech rating index A=0..F=5 (Entity.java:17860-17884). */
function readTechRating(value: unknown): number | undefined {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 5
    ? value
    : undefined;
}

function readNonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function readNonNegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : undefined;
}

/** Positive year only; MegaMek uses -1 for unspecified originalBuildYear (Entity.java:351,17918). */
function readPositiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : undefined;
}

/** SmallCraft CIVILIAN (0) vs MILITARY (1) design type (Aero.java:437-439). */
function readDesignType(value: unknown): 0 | 1 | undefined {
  return value === 0 || value === 1 ? value : undefined;
}

/**
 * Cloned raw BLK transporter lines.
 * Absent, non-array, and all-invalid arrays stay `undefined`. When
 * `preserveEmpty` is true (Small Craft), an explicit empty `[]` stays `[]`
 * so zero-transporter craft stay distinct from absent facts across reopen.
 */
function readTransporters(
  value: unknown,
  options?: { readonly preserveEmpty?: boolean },
): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  if (value.length === 0) {
    return options?.preserveEmpty ? [] : undefined;
  }
  const lines = value.filter(
    (entry): entry is string => typeof entry === 'string' && entry.length > 0,
  );
  return lines.length > 0 ? lines : undefined;
}

/**
 * Resolve the engine technology side for an aerospace definition:
 * explicit `clanEngine` wins (`BLKAeroSpaceFighterFile.java:117-123`),
 * then stated `componentTechBases.engine` or pure unit tech base, then chassis.
 */
export function resolveAerospaceEngineTechBase(
  definition: AerospaceDefinition,
  unitTechBase: TechBase,
  chassisTechBase: TechBase | undefined,
): TechBase {
  if (definition.clanEngine === true) return TechBase.CLAN;
  if (definition.clanEngine === false) return TechBase.INNER_SPHERE;
  return (
    resolveDefinitionComponentTechBase(definition, 'engine') ??
    chassisTechBase ??
    unitTechBase
  );
}

/**
 * Map aerospace contract armor tags to their typed `ArmorTypeEnum` counterparts
 * while preserving exact fighter density/mass (`ArmorType.java:565-664,783-784`)
 * and uniform BLK Reactive/Reflective tech side (`BLKFile.java:1950-1958`,
 * `ArmorType.java:96-101,822-851,887-917`; native BV alias normalization lives
 * in `BattleValue.ts` per `BVCalculator.java:1489-1498`).
 */
export function mapAerospaceArmorType(
  rawTag: string | undefined,
  armorTechBase: TechBase,
): ArmorTypeEnum {
  const tag = rawTag ?? 'STANDARD';
  const normalized = tag.trim().toUpperCase();
  switch (normalized) {
    case 'FERRO_ALUMINUM':
      return armorTechBase === TechBase.CLAN
        ? ArmorTypeEnum.FERRO_FIBROUS_CLAN
        : ArmorTypeEnum.FERRO_FIBROUS_IS;
    case 'HEAVY_FERRO_ALUMINUM':
      return ArmorTypeEnum.HEAVY_FERRO;
    case 'LIGHT_FERRO_ALUMINUM':
      return ArmorTypeEnum.LIGHT_FERRO;
    case 'FERRO_ALUMINUM_PROTO':
      return ArmorTypeEnum.FERRO_FIBROUS_PROTO;
    case 'PRIMITIVE':
      return ArmorTypeEnum.PRIMITIVE;
    case 'ANTI_PENETRATIVE_ABLATION':
      return ArmorTypeEnum.ANTI_PENETRATIVE_ABLATION;
    default:
      return (
        resolveBlkArmorIdentity(tag, armorTechBase) ?? ArmorTypeEnum.STANDARD
      );
  }
}

/**
 * True when an FWS contract armor tag encodes a side-dependent armor whose
 * density or identity depends on Inner Sphere vs Clan (`ArmorType.java:96-102`).
 */
export function isFwsSideDependentArmorTag(
  rawTag: string | undefined,
): boolean {
  if (!rawTag) return false;
  const normalized = rawTag.trim().toUpperCase();
  return isSideDependentArmorTag(normalized) || normalized === 'FERRO_ALUMINUM';
}

/**
 * Map FixedWingSupport contract armor tags to `ArmorTypeEnum`, preserving
 * explicit non-BAR support materials (including native-only Industrial,
 * Heat-Dissipating, Impact-Resistant, and Clan Reactive/Reflective) and
 * refusing unrecognized non-BAR tags instead of folding to Standard.
 */
export function mapFwsArmorType(
  rawTag: string | undefined,
  armorTechBase: TechBase,
): ArmorTypeEnum {
  const normalized = (rawTag ?? 'STANDARD').trim().toUpperCase();
  switch (normalized) {
    case 'BAR':
      return ArmorTypeEnum.STANDARD;
    case 'PATCHWORK':
      return ArmorTypeEnum.PATCHWORK;
    case 'INDUSTRIAL':
      return ArmorTypeEnum.INDUSTRIAL;
    case 'HEAVY_INDUSTRIAL':
      return ArmorTypeEnum.HEAVY_INDUSTRIAL;
    case 'HEAT_DISSIPATING':
      return ArmorTypeEnum.HEAT_DISSIPATING;
    case 'IMPACT_RESISTANT':
      return ArmorTypeEnum.IMPACT_RESISTANT;
    default: {
      const mapped = mapAerospaceArmorType(rawTag, armorTechBase);
      if (
        rawTag !== undefined &&
        normalized !== 'STANDARD' &&
        mapped === ArmorTypeEnum.STANDARD
      ) {
        throw new UnsupportedUnitConfigurationError(
          `The aerospace editor cannot open Fixed-Wing Support units with ${normalized.toLowerCase().replace(/_/g, ' ')} armor yet.`,
        );
      }
      return mapped;
    }
  }
}

export type AerospaceOptionalSourceFacts = Pick<
  AerospaceState,
  | 'structuralTechRating'
  | 'engineTechRating'
  | 'armorTechRating'
  | 'baseChassisFireConWeight'
  | 'omniPodHeatSinks'
  | 'vstol'
  | 'originalBuildYear'
  | 'designType'
  | 'transporters'
  | 'lifeBoats'
  | 'escapePods'
  | 'quirks'
  | 'weaponQuirks'
>;

/**
 * Extract guarded optional aerospace source facts onto `AerospaceState`,
 * omitting absent keys so legacy drafts and untouched saves keep clean shapes.
 */
export function mapAerospaceSourceFacts(
  definition: AerospaceDefinition,
  context: {
    readonly isFixedWingSupport: boolean;
    readonly isConventional: boolean;
    readonly isSmallCraft: boolean;
    readonly hasEditor: boolean;
  },
): AerospaceOptionalSourceFacts {
  const facts: Partial<AerospaceOptionalSourceFacts> =
    sourceQuirkFields(definition);

  if (context.isFixedWingSupport) {
    const structuralTechRating = readTechRating(
      definition.structuralTechRating,
    );
    // Entity.java:17850-17875 falls back to structuralTechRating on canonical/BLK sources;
    // custom editor saves keep explicit undefined when a user clears a rating.
    const engineTechRating =
      readTechRating(definition.engineTechRating) ??
      (context.hasEditor ? undefined : structuralTechRating);
    const armorTechRating =
      readTechRating(definition.armorTechRating) ??
      (context.hasEditor ? undefined : structuralTechRating);
    const baseChassisFireConWeight = readNonNegativeNumber(
      definition.baseChassisFireConWeight,
    );
    if (structuralTechRating !== undefined) {
      facts.structuralTechRating = structuralTechRating;
    }
    if (engineTechRating !== undefined) {
      facts.engineTechRating = engineTechRating;
    }
    if (armorTechRating !== undefined) {
      facts.armorTechRating = armorTechRating;
    }
    if (baseChassisFireConWeight !== undefined) {
      facts.baseChassisFireConWeight = baseChassisFireConWeight;
    }
  }

  if (context.isSmallCraft) {
    const lifeBoats = readNonNegativeInt(definition.lifeBoats);
    const escapePods = readNonNegativeInt(definition.escapePods);
    const originalBuildYear = readPositiveInt(definition.originalBuildYear);
    const designType = readDesignType(definition.designType);
    if (lifeBoats !== undefined) facts.lifeBoats = lifeBoats;
    if (escapePods !== undefined) facts.escapePods = escapePods;
    if (originalBuildYear !== undefined) {
      facts.originalBuildYear = originalBuildYear;
    }
    if (designType !== undefined) facts.designType = designType;
  }

  if (context.isConventional && typeof definition.vstol === 'boolean') {
    facts.vstol = definition.vstol;
  }

  const omniPodHeatSinks = readNonNegativeInt(definition.omniPodHeatSinks);
  if (omniPodHeatSinks !== undefined) {
    facts.omniPodHeatSinks = omniPodHeatSinks;
  }

  const transporters = readTransporters(definition.transporters, {
    preserveEmpty: context.isSmallCraft,
  });
  if (transporters !== undefined) {
    facts.transporters = transporters;
  }

  return facts;
}
