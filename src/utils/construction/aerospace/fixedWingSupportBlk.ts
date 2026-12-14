/**
 * FixedWingSupport BLK header, armor, and equipment extraction.
 *
 * Authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * (`BLKFixedWingSupportFile.java:73-285`, `BLKFile.java:484-532`).
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import {
  readSupportArmorTechLevel,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import {
  blkEngineName,
  decodeBlkVehicleEngine,
} from '@/services/conversion/blkEngineIdentity';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import {
  barArmorTypeCode,
  barRatingFromArmorCode,
  isSupportBarRating,
} from '@/types/construction/SupportArmorCodes';
import { TechBase } from '@/types/enums/TechBase';

import type { SupportPatchworkLocationArmor } from '../vehicle/supportPatchworkArmor';
import type { SupportPayloadMountInput } from '../vehicle/supportPayload';

import { getSupportVehicleBarArmorWeight } from '../vehicle/armor';
import { isSupportedSupportEngineType } from '../vehicle/engine';
import {
  resolveFwsBlkEngineCode,
  resolveFwsBlkFuelPoints,
} from './fixedWingSupportInputs';
import {
  FWS_PATCHWORK_UNSUPPORTED_REASON,
  isFwsBlkPatchwork,
} from './fwsArmorIdentity';
import { isFixedWingSupportSource } from './sourceFamily';

/** BLKFixedWingSupportFile.java:154-158 equipment block load order. */
const FWS_EQUIPMENT_LOCATIONS = [
  ['nose', 'Nose'],
  ['right wing', 'Right Wing'],
  ['left wing', 'Left Wing'],
  ['aft', 'Aft'],
  ['body', 'Body'],
] as const;

export type FwsBlkTagMap = Readonly<Record<string, string | readonly string[]>>;

export interface ParsedFixedWingSupportArmorHeader {
  readonly armorTypeField: ReturnType<typeof readBlkInteger>;
  readonly rawArmorType?: number;
  readonly barField: ReturnType<typeof readBlkInteger>;
  readonly rawBarRating?: number;
  readonly armorTechField: ReturnType<typeof readSupportArmorTechLevel>;
}

export interface ParsedFixedWingSupportBlk {
  readonly tonnage: number;
  readonly safeThrust: number;
  readonly fuelPoints: number;
  readonly structuralTechRating: number;
  readonly armorTechRating: number;
  readonly engineTechRating: number;
  readonly engineCode: number;
  readonly armorType: number;
  readonly armorTechLevel?: number;
  readonly barRating: number;
  readonly totalArmorPoints: number;
  readonly patchworkArmors?: readonly SupportPatchworkLocationArmor[];
  readonly baseChassisFireConWeight?: number;
  readonly equipment: readonly SupportPayloadMountInput[];
  readonly transporters: readonly string[];
  readonly techBase: TechBase;
  readonly year: number;
}

export type FixedWingSupportBlkParseResult =
  | { readonly ok: true; readonly data: ParsedFixedWingSupportBlk }
  | { readonly ok: false; readonly reason: string };

function readTagLines(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  const lines = typeof value === 'string' ? value.split(/\r?\n/) : value;
  return lines.map((line) => line.trim()).filter((line) => line.length > 0);
}

function parseTagInt(
  rawTag: string | readonly string[] | undefined,
  fallback?: number,
): number | undefined {
  const first = readTagLines(rawTag)[0];
  if (first !== undefined) {
    if (!/^-?\d+$/.test(first)) return undefined;
    const parsed = Number(first);
    return Number.isSafeInteger(parsed) ? parsed : undefined;
  }
  return fallback !== undefined && Number.isSafeInteger(fallback)
    ? fallback
    : undefined;
}

export function parseFwsTechRating(
  rawTags: FwsBlkTagMap,
  key: string,
  fallback?: number,
): number | string {
  const raw = rawTags[key];
  if (raw === undefined) {
    return fallback ?? `Missing required FixedWingSupport ${key} tag`;
  }
  const value = parseTagInt(raw);
  return value !== undefined && value >= 0 && value <= 5
    ? value
    : `Invalid FixedWingSupport ${key} tag: ${JSON.stringify(raw)}`;
}

/**
 * BLKFixedWingSupportFile.java:199-234: strip `:OMNI`, rear `(R) `, and VGL
 * facing suffixes while retaining `:SIZE:<n>` for variable-size equipment.
 */
export function normalizeFwsEquipmentToken(
  rawLine: string,
):
  | { ok: true; token: string; baseName: string }
  | { ok: false; reason: string } {
  let text = rawLine.trim().replace(/:OMNI/gi, '');
  let sizeSuffix = '';
  const sizeIndex = text.toUpperCase().indexOf(':SIZE:');
  if (sizeIndex > 0) {
    const sizeText = text.slice(sizeIndex + 6).trim();
    const size = Number(sizeText);
    if (!Number.isFinite(size) || size < 0) {
      return {
        ok: false,
        reason: `Invalid :SIZE: qualifier on FixedWingSupport equipment line "${rawLine}"`,
      };
    }
    sizeSuffix = `:SIZE:${sizeText}`;
    text = text.slice(0, sizeIndex).trim();
  }
  if (text.startsWith('(R) ')) text = text.slice(4).trim();
  if (/\((?:FL|FR|RL|RR)\)$/i.test(text)) text = text.slice(0, -4).trim();
  return { ok: true, token: `${text}${sizeSuffix}`, baseName: text };
}

/**
 * BLKFile.java:484-532 reads support armor material, protection and level
 * separately. Per-location patchwork is resolved before uniform validation.
 */
export function readFwsArmorHeader(
  document: Pick<
    IBlkDocument,
    'rawTags' | 'armorType' | 'barRating' | 'armorTech'
  >,
): ParsedFixedWingSupportArmorHeader {
  const rawTags = document.rawTags ?? {};
  const armorTypeField = readBlkInteger(
    rawTags,
    'armor_type',
    document.armorType,
  );
  const rawArmorType = document.armorType ?? armorTypeField.value;
  const barField = readBlkInteger(rawTags, 'barrating', document.barRating);
  const rawBarRating = document.barRating ?? barField.value;
  const armorTechField = readSupportArmorTechLevel(rawTags);
  return {
    armorTypeField,
    rawArmorType,
    barField,
    rawBarRating,
    armorTechField,
  };
}

/**
 * Extract normalized FWS equipment mounts in `BLKFixedWingSupportFile.java:154-158`
 * location order (`Nose`, `Right Wing`, `Left Wing`, `Aft`, `Body`).
 */
export function extractFwsEquipmentMounts(
  document: Pick<IBlkDocument, 'equipmentByLocation'>,
):
  | {
      readonly ok: true;
      readonly equipment: readonly SupportPayloadMountInput[];
    }
  | { readonly ok: false; readonly reason: string } {
  const equipByLocLower = new Map<string, readonly string[]>();
  for (const [key, lines] of Object.entries(
    document.equipmentByLocation ?? {},
  )) {
    equipByLocLower.set(key.trim().toLowerCase(), lines);
  }

  const equipment: SupportPayloadMountInput[] = [];
  for (const [lowerKey, location] of FWS_EQUIPMENT_LOCATIONS) {
    for (const rawLine of equipByLocLower.get(lowerKey) ?? []) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      const normalized = normalizeFwsEquipmentToken(trimmed);
      if (!normalized.ok) return normalized;
      equipment.push({
        equipmentId: normalized.token,
        name: trimmed,
        location,
        isSponsonMounted: false,
      });
    }
  }
  return { ok: true, equipment };
}

/**
 * BLKFile.java:484-532 (loadSVArmor)
 * and FixedWingSupport.java:65-114: patchwork, BAR 2-10, or ordinary non-BAR
 * uniform armor with authored `armor_tech_level` and independent material vs
 * protection (`armor_type` vs `barrating`).
 */
function resolveFwsArmor(
  document: IBlkDocument,
  rawTags: FwsBlkTagMap,
  armorTechRating: number,
  totalArmorPoints: number,
):
  | {
      ok: true;
      armorType: number;
      armorTechLevel?: number;
      barRating: number;
    }
  | { ok: false; reason: string } {
  const {
    armorTypeField: armorField,
    rawArmorType,
    barField,
    rawBarRating,
    armorTechField,
  } = readFwsArmorHeader(document);
  if (
    armorField.present &&
    (armorField.value === undefined || !Number.isInteger(rawArmorType))
  ) {
    return {
      ok: false,
      reason: `Invalid FixedWingSupport armor_type tag: ${JSON.stringify(rawTags.armor_type ?? document.armorType)}`,
    };
  }

  if (isFwsBlkPatchwork({ rawTags, armorType: document.armorType })) {
    return { ok: false, reason: FWS_PATCHWORK_UNSUPPORTED_REASON };
  }

  let barRating = 0;
  if (barField.present) {
    if (barField.value === undefined || !isSupportBarRating(rawBarRating)) {
      return {
        ok: false,
        reason: `Invalid FixedWingSupport barrating tag: ${JSON.stringify(rawTags.barrating ?? document.barRating)}`,
      };
    }
    barRating = rawBarRating;
  }

  // BLKFile.java:501-525: barrating selects BAR material only when armor_type is absent.
  const armorType =
    rawArmorType ??
    (barField.present ? barArmorTypeCode(barRating) : undefined);
  if (armorType === undefined) {
    return {
      ok: false,
      reason: 'Missing FixedWingSupport barrating and armor_type tags',
    };
  }

  // BLKFile.java:508-525 reads only the explicit armor_tech_level.
  if (armorTechField.present && armorTechField.value === undefined) {
    return {
      ok: false,
      reason: `Invalid FixedWingSupport armor_tech_level tag: ${JSON.stringify(
        rawTags.armor_tech_level,
      )}`,
    };
  }

  // TestSupportVehicle.java:1057-1075: BAR tech-rating table applies to installed BAR material.
  const materialBar = barRatingFromArmorCode(armorType);
  if (
    materialBar !== undefined &&
    totalArmorPoints > 0 &&
    getSupportVehicleBarArmorWeight(1, materialBar, armorTechRating, true) === 0
  ) {
    return {
      ok: false,
      reason: `Unsupported FixedWingSupport BAR ${materialBar} armor at armor_tech_rating ${armorTechRating}`,
    };
  }

  return {
    ok: true,
    armorType,
    ...(armorTechField.value !== undefined
      ? { armorTechLevel: armorTechField.value }
      : {}),
    barRating,
  };
}

export function parseFixedWingSupportBlk(
  document: IBlkDocument,
): FixedWingSupportBlkParseResult {
  if (!isFixedWingSupportSource(document.unitType)) {
    return {
      ok: false,
      reason: `Expected FixedWingSupport BLK document, got "${document.unitType}"`,
    };
  }
  const rawTags = document.rawTags ?? {};
  if (!Number.isFinite(document.tonnage) || document.tonnage <= 0) {
    return {
      ok: false,
      reason: `Missing or non-positive FixedWingSupport tonnage: ${document.tonnage}`,
    };
  }

  const safeThrust = parseTagInt(rawTags.SafeThrust, document.safeThrust);
  if (safeThrust === undefined || safeThrust < 0) {
    return {
      ok: false,
      reason: 'Missing or invalid FixedWingSupport SafeThrust tag',
    };
  }
  const fuel = resolveFwsBlkFuelPoints(document);
  if (fuel.status !== 'present') {
    return {
      ok: false,
      reason: 'Missing or invalid FixedWingSupport fuel tag',
    };
  }

  // BLKFixedWingSupportFile.java:132-147: structural rating required; armor/engine default to it.
  const structuralTechRating = parseFwsTechRating(
    rawTags,
    'structural_tech_rating',
  );
  if (typeof structuralTechRating === 'string') {
    return { ok: false, reason: structuralTechRating };
  }
  const armorTechRating = parseFwsTechRating(
    rawTags,
    'armor_tech_rating',
    structuralTechRating,
  );
  if (typeof armorTechRating === 'string') {
    return { ok: false, reason: armorTechRating };
  }
  const engineTechRating = parseFwsTechRating(
    rawTags,
    'engine_tech_rating',
    structuralTechRating,
  );
  if (typeof engineTechRating === 'string') {
    return { ok: false, reason: engineTechRating };
  }

  // BLKFixedWingSupportFile.java:96-99: engine_type defaults to FUSION (0).
  const engineCode = resolveFwsBlkEngineCode(document);
  if (engineCode === undefined) {
    return {
      ok: false,
      reason: 'Missing or invalid FixedWingSupport engine_type tag',
    };
  }
  try {
    if (
      !isSupportedSupportEngineType(decodeBlkVehicleEngine(engineCode, false))
    )
      return {
        ok: false,
        reason: `Unsupported FixedWingSupport engine_type: ${engineCode} (${blkEngineName(engineCode)})`,
      };
  } catch {
    return {
      ok: false,
      reason: `Unsupported FixedWingSupport engine_type: ${engineCode}`,
    };
  }

  // BLKFixedWingSupportFile.java:116-127: 4 armor arcs [Nose, RW, LW, Aft].
  if (
    !Array.isArray(document.armor) ||
    document.armor.length !== 4 ||
    document.armor.some((points) => !Number.isSafeInteger(points) || points < 0)
  ) {
    return {
      ok: false,
      reason: `Invalid FixedWingSupport armor array (expected 4 non-negative integers, got ${document.armor?.length ?? 0})`,
    };
  }
  const totalArmorPoints = document.armor.reduce((sum, val) => sum + val, 0);
  const armorSpec = resolveFwsArmor(
    document,
    rawTags,
    armorTechRating,
    totalArmorPoints,
  );
  if (!armorSpec.ok) return armorSpec;

  // BLKFixedWingSupportFile.java:170-175: optional Omni fire-control weight; refuse slotless items.
  let baseChassisFireConWeight: number | undefined;
  if (rawTags.baseChassisFireConWeight !== undefined) {
    const first = readTagLines(rawTags.baseChassisFireConWeight)[0];
    const parsed = first !== undefined ? Number(first) : NaN;
    if (!Number.isFinite(parsed) || parsed < 0) {
      return {
        ok: false,
        reason: `Invalid FixedWingSupport baseChassisFireConWeight tag: ${JSON.stringify(rawTags.baseChassisFireConWeight)}`,
      };
    }
    baseChassisFireConWeight = parsed;
  }
  if (readTagLines(rawTags.slotless_equipment).length > 0) {
    return {
      ok: false,
      reason:
        'Slotless equipment is unsupported for FixedWingSupport additive weight',
    };
  }

  const extractedEquipment = extractFwsEquipmentMounts(document);
  if (!extractedEquipment.ok) return extractedEquipment;
  const equipment = extractedEquipment.equipment;

  return {
    ok: true,
    data: {
      tonnage: document.tonnage,
      safeThrust,
      fuelPoints: fuel.fuelPoints,
      structuralTechRating,
      armorTechRating,
      engineTechRating,
      engineCode,
      armorType: armorSpec.armorType,
      ...(armorSpec.armorTechLevel !== undefined
        ? { armorTechLevel: armorSpec.armorTechLevel }
        : {}),
      barRating: armorSpec.barRating,
      totalArmorPoints,
      baseChassisFireConWeight,
      equipment,
      transporters: document.transporters ?? [],
      techBase: isClanSourceChassis(document.type ?? '')
        ? TechBase.CLAN
        : TechBase.INNER_SPHERE,
      year: document.year,
    },
  };
}
