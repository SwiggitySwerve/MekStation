/**
 * Source BLK armor adapter for TestAero, TestSmallCraft, and TestAdvancedAerospace.
 * Delegates density, rounding, patchwork, and limit rules to `./armor`.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - BLKFile.java:1950-1995; BLKAeroSpaceFighterFile.java:63-66,147-189; BLKConvFighterFile.java:124-149
 * - BLKSmallCraftFile.java:154-203; BLKDropshipFile.java:165-223
 * - BLKJumpshipFile.java:201-263; BLKWarshipFile.java:167-168,217-297; BLKSpaceStationFile.java:196-254
 * - ConstructionReference.java:85,92,103 (getWeightArmor vs getWeightAllocatedArmor)
 */
import type { IBlkDocument } from '@/types/formats/BlkFormat';

import {
  findBlkField,
  readBlkFieldLines,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { parseJavaInt } from '@/services/conversion/BlkParserService.helpers';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import armorOrder from '@/types/formats/blk-aerospace-armor.json';
import { entryAt, itemAt } from '@/utils/indexed';

import {
  aerospaceArmorPointsForTonnage,
  aerospaceArmorProfile,
  aerospaceArmorTonnageForPoints,
  aerospaceFighterMaxArmorPoints,
  aerospacePatchworkArmorWeight,
  fighterArmorMultiplier,
  type IAerospacePatchworkLocation,
} from './armor';
import { PATCHWORK_TAG_BY_ARC } from './editorMassMappings';
import { parseStrictArmorWeightLines } from './sourceArmorWeight';
import {
  isFixedWingSupportSource,
  resolveAerospaceChassisFamily,
  getAerospaceVerifierFamily,
  isAerospaceSourcePrimitive,
  type AerospaceVerifierFamily,
} from './sourceFamily';

/** Narrow BLK source pick accepted by the aerospace armor source adapter. */
export type AerospaceArmorSource = Pick<
  IBlkDocument,
  'unitType' | 'tonnage' | 'type' | 'armor' | 'rawTags'
> &
  Partial<
    Pick<
      IBlkDocument,
      'armorType' | 'armorTech' | 'structuralIntegrity' | 'motionType'
    >
  >;

export type AerospaceArmorVerifier = AerospaceVerifierFamily;

export type AerospaceArmorTermKey =
  | 'getWeightArmor'
  | 'getWeightAllocatedArmor';

export interface IAerospaceSourceArmorLimits {
  readonly maximumTonnage: number | null;
  readonly maximumPoints: number;
  readonly availablePoints: number | null;
}

export interface IAerospaceSourceArmorResult {
  readonly supported: true;
  readonly verifier: AerospaceArmorVerifier;
  readonly termKey: AerospaceArmorTermKey;
  /** Charged armor term (`getWeightArmor` = paid lab tonnage when present, else installed; `getWeightAllocatedArmor` for patchwork). */
  readonly weight: number;
  /** Installed/allocated armor tonnage required by `allocatedPoints` (`Entity.getArmorWeight` / `TestEntity.getWeightAllocatedArmor`), independent of paid `armorWeight`. */
  readonly allocatedWeight: number;
  readonly allocatedPoints: number;
  readonly isPatchwork: boolean;
  readonly isPrimitiveLargeCraft: boolean;
  readonly pointsPerTon: number | null;
  readonly limits: IAerospaceSourceArmorLimits;
}

export interface IAerospaceSourceArmorUnsupported {
  readonly supported: false;
  readonly reason: string;
}

export type AerospaceSourceArmorResolution =
  | IAerospaceSourceArmorResult
  | IAerospaceSourceArmorUnsupported;

const T_ARMOR_PATCHWORK = 7;

/** Map blk-aerospace-armor.json fighter keys to MegaMek BLK location names (Aero.java:147). */
const PATCHWORK_LOCATION_LABEL: Readonly<Record<string, string>> =
  Object.fromEntries(PATCHWORK_TAG_BY_ARC);

const fail = (reason: string): IAerospaceSourceArmorUnsupported => ({
  supported: false,
  reason,
});

export function readTagString(
  rawTags: Record<string, string | string[]>,
  key: string,
): string | undefined {
  return readBlkFieldLines(rawTags, key)[0];
}

function parseTagInt(raw: string | undefined): number | undefined {
  return raw === undefined ? undefined : parseJavaInt(raw);
}

function parseExplicitArmorWeight(
  rawTags: Record<string, string | string[]>,
):
  | { readonly ok: true; readonly weight: number | undefined }
  | { readonly ok: false; readonly reason: string } {
  const parsed = parseStrictArmorWeightLines(
    findBlkField(rawTags, 'armorWeight'),
  );
  if (!parsed.ok) {
    return { ok: false, reason: `Invalid armorWeight tag: ${parsed.raw}` };
  }
  return { ok: true, weight: parsed.value };
}

/** Whether the unit's uniform armor is Clan-made: its armor tags, then its chassis. */
export function resolveUniformArmorClan(
  source: Pick<AerospaceArmorSource, 'type' | 'armorTech' | 'rawTags'>,
):
  | { readonly ok: true; readonly clan: boolean }
  | { readonly ok: false; readonly reason: string } {
  const rawLevel = readTagString(source.rawTags, 'armor_tech_level');
  if (rawLevel !== undefined) {
    const level = parseTagInt(rawLevel);
    return level === undefined
      ? { ok: false, reason: `Invalid armor_tech_level tag: ${rawLevel}` }
      : { ok: true, clan: isClanTechLevel(level) };
  }
  if (source.armorTech !== undefined) {
    return Number.isInteger(source.armorTech)
      ? { ok: true, clan: isClanTechLevel(source.armorTech) }
      : { ok: false, reason: `Invalid armorTech value: ${source.armorTech}` };
  }
  const rawTech = readTagString(source.rawTags, 'armor_tech');
  if (rawTech !== undefined) {
    const level = parseTagInt(rawTech);
    return level === undefined
      ? { ok: false, reason: `Invalid armor_tech tag: ${rawTech}` }
      : { ok: true, clan: isClanTechLevel(level) };
  }
  return { ok: true, clan: isClanSourceChassis(source.type) };
}

/**
 * Resolve per-arc patchwork tech side. MegaMek BLKAeroSpaceFighterFile.java:163
 * copies `<Loc>_armor_type` into armorTechLevel; honor explicit `<Loc>_armor_tech*`
 * ("Clan" / "Inner Sphere" / numeric) and fall back to `isClanTechLevel(code)`.
 */
export function resolvePatchworkArcClan(
  rawTags: Record<string, string | string[]>,
  label: string,
  armorCode: number,
): boolean {
  const parsedLevel = parseTagInt(
    readTagString(rawTags, `${label}_armor_tech_level`),
  );
  if (parsedLevel !== undefined) return isClanTechLevel(parsedLevel);

  const rawTech = readTagString(rawTags, `${label}_armor_tech`);
  if (rawTech !== undefined) {
    const numeric = parseTagInt(rawTech);
    if (numeric !== undefined) return isClanTechLevel(numeric);
    if (/^clan$/i.test(rawTech)) return true;
    if (/^inner\s*sphere$/i.test(rawTech)) return false;
  }
  return isClanTechLevel(armorCode);
}

function resolvePatchworkFighterArmor(
  source: AerospaceArmorSource,
  allocatedPoints: number,
): AerospaceSourceArmorResolution {
  const locations: IAerospacePatchworkLocation[] = [];
  for (const [i, location] of armorOrder.fighter.entries()) {
    const label = entryAt(PATCHWORK_LOCATION_LABEL, location);
    const tagKey = `${label}_armor_type`;
    const code = parseTagInt(readTagString(source.rawTags, tagKey));
    if (code === undefined) {
      return fail(`Missing or invalid patchwork armor type tag <${tagKey}>`);
    }
    const clan = resolvePatchworkArcClan(source.rawTags, label, code);
    if (
      code === T_ARMOR_PATCHWORK ||
      fighterArmorMultiplier(code, clan) === undefined
    ) {
      return fail(`Unsupported patchwork armor_type ${code} at ${label}`);
    }
    locations.push({ points: itemAt(source.armor, i), armorCode: code, clan });
  }
  const weight = aerospacePatchworkArmorWeight(locations);
  if (weight === undefined) {
    return fail('Unable to compute patchwork fighter armor weight');
  }
  return {
    supported: true,
    verifier: 'TestAero',
    termKey: 'getWeightAllocatedArmor',
    weight,
    allocatedWeight: weight,
    allocatedPoints,
    isPatchwork: true,
    isPrimitiveLargeCraft: false,
    pointsPerTon: null,
    limits: {
      maximumTonnage: null,
      maximumPoints: aerospaceFighterMaxArmorPoints(source.tonnage, false),
      availablePoints: null,
    },
  };
}

/**
 * Compute additive armor weight term and armor limits from a BLK source document
 * for TestAero, TestSmallCraft, and TestAdvancedAerospace.
 */
export function resolveAerospaceSourceArmor(
  source: AerospaceArmorSource,
): AerospaceSourceArmorResolution {
  if (isFixedWingSupportSource(source.unitType)) {
    return fail(
      'FixedWingSupport uses TestSupportVehicle BAR armor (owned by vehicle/armor.ts)',
    );
  }
  const family = resolveAerospaceChassisFamily(source.unitType);
  if (!family) {
    return fail(`Unsupported unitType for aerospace armor: ${source.unitType}`);
  }
  const verifier = getAerospaceVerifierFamily(family);
  const conventional = family === 'conventionalFighter';
  if (!Number.isFinite(source.tonnage) || source.tonnage <= 0) {
    return fail(`Invalid tonnage for aerospace armor: ${source.tonnage}`);
  }

  const expectedArcs = verifier === 'TestAdvancedAerospace' ? 6 : 4;
  if (source.armor.length !== expectedArcs) {
    return fail(
      `Expected ${expectedArcs} armor locations for ${verifier}, found ${source.armor.length}`,
    );
  }
  let allocatedPoints = 0;
  for (const pts of source.armor) {
    if (!Number.isInteger(pts) || pts < 0) {
      return fail(`Invalid armor allocation value: ${pts}`);
    }
    allocatedPoints += pts;
  }

  const rawArmorType = source.armorType ?? (verifier === 'TestAero' ? 0 : 41);
  if (!Number.isInteger(rawArmorType)) {
    return fail(`Invalid armor_type: ${rawArmorType}`);
  }

  if (rawArmorType === T_ARMOR_PATCHWORK) {
    if (verifier !== 'TestAero' || conventional) {
      return fail(
        'Patchwork armor (armor_type 7) is only supported for AeroSpaceFighter (BLKAeroSpaceFighterFile.java:148-165)',
      );
    }
    return resolvePatchworkFighterArmor(source, allocatedPoints);
  }

  const clanResult = resolveUniformArmorClan(source);
  if (!clanResult.ok) return fail(clanResult.reason);

  if (verifier === 'TestAero') {
    const explicitWeightResult = parseExplicitArmorWeight(source.rawTags);
    if (!explicitWeightResult.ok) {
      return fail(explicitWeightResult.reason);
    }
    const profile = aerospaceArmorProfile({
      armorCode: rawArmorType,
      clan: clanResult.clan,
      structuralIntegrity: 0,
      spheroid: false,
      large: false,
      advanced: false,
      tonnage: source.tonnage,
    });
    if (!profile) {
      return fail(`Unsupported TestAero armor_type ${rawArmorType}`);
    }
    // TestAero.java:1108 / TestEntity.java:584-586: uniform getWeightArmor()
    // returns paid labArmorTonnage when present, else installed allocatedWeight.
    const allocatedWeight = aerospaceArmorTonnageForPoints(
      profile,
      allocatedPoints,
    );
    const weight = explicitWeightResult.weight ?? allocatedWeight;
    const maximumPoints = aerospaceFighterMaxArmorPoints(
      source.tonnage,
      conventional,
    );
    return {
      supported: true,
      verifier: 'TestAero',
      termKey: 'getWeightArmor',
      weight,
      allocatedWeight,
      allocatedPoints,
      isPatchwork: false,
      isPrimitiveLargeCraft: false,
      pointsPerTon: profile.pointsPerTon,
      limits: {
        maximumTonnage: null,
        maximumPoints,
        availablePoints: Math.min(
          aerospaceArmorPointsForTonnage(profile, weight),
          maximumPoints,
        ),
      },
    };
  }

  const si = source.structuralIntegrity;
  if (si === undefined || !Number.isInteger(si) || si < 0) {
    return fail(`Missing or invalid structural_integrity for ${verifier}`);
  }

  const explicitWeightResult = parseExplicitArmorWeight(source.rawTags);
  if (!explicitWeightResult.ok) {
    return fail(explicitWeightResult.reason);
  }
  const explicitWeight = explicitWeightResult.weight;

  const armorCode = rawArmorType === 0 ? 41 : rawArmorType;
  if (family === 'warShip') {
    const core = readBlkInteger(source.rawTags, 'kf_core');
    if (core.present && core.value === undefined)
      return fail('Invalid kf_core tag on Warship');
  }
  const isPrimitiveLargeCraft = isAerospaceSourcePrimitive(source);
  const advancedKind =
    family === 'warShip'
      ? 'warship'
      : family === 'spaceStation' || family === 'jumpShip'
        ? family
        : undefined;

  const profile = aerospaceArmorProfile({
    armorCode,
    clan: clanResult.clan,
    structuralIntegrity: si,
    spheroid: source.motionType?.toLowerCase() === 'spheroid',
    large: verifier === 'TestSmallCraft',
    advanced: verifier === 'TestAdvancedAerospace',
    tonnage: source.tonnage,
    primitive: isPrimitiveLargeCraft,
    ...(verifier === 'TestAdvancedAerospace' ? { advancedKind } : {}),
  });
  if (!profile) {
    return fail(`Unsupported ${verifier} armor_type ${rawArmorType}`);
  }

  const allocatedWeight = aerospaceArmorTonnageForPoints(
    profile,
    allocatedPoints,
  );
  const weight = explicitWeight ?? allocatedWeight;
  const maximumPoints = aerospaceArmorPointsForTonnage(
    profile,
    profile.maximumTonnage,
  );
  return {
    supported: true,
    verifier,
    termKey: 'getWeightArmor',
    weight,
    allocatedWeight,
    allocatedPoints,
    isPatchwork: false,
    isPrimitiveLargeCraft,
    pointsPerTon: profile.pointsPerTon,
    limits: {
      maximumTonnage: profile.maximumTonnage,
      maximumPoints,
      availablePoints: Math.min(
        aerospaceArmorPointsForTonnage(profile, weight),
        maximumPoints,
      ),
    },
  };
}
