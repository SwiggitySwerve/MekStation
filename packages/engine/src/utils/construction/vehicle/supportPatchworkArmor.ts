/**
 * Single shared owner for ground Support Vehicle (`SupportTank`, `SupportVTOL`,
 * `LargeSupportTank`) patchwork source armor extraction and weight calculation.
 * `FixedWingSupport` patchwork fails closed because pinned MegaMek BLK I/O
 * skips `Nose` (index `0`), iterates unarmored `Wings`/`Body` (`4..5`),
 * clobbers per-location tech side to `sv.isClan()`, and swaps wings on save/load.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `BLKFile.java:484-500,924-936,948-956` (`loadSVArmor`, `encode`)
 *   - `BLKSupportTankFile.java:107,119-126` (`Tank.java:178-181`)
 *   - `BLKSupportVTOLFile.java:107,119-125` (`VTOL.java:86`)
 *   - `BLKLargeSupportTankFile.java:110,122-129` (`LargeSupportTank.java:84-89`)
 *   - `BLKFixedWingSupportFile.java:63-66,108,120-129` (`FixedWingSupport.java:61-71`)
 *   - `TestSupportVehicle.java:756-775,1563`
 *   - `TestEntity.java:147-148,588-616,1017-1021` (`getWeightAllocatedArmor`)
 *   - `Entity.java:4600-4602,13133-13164,16327-16336` (`firstArmorIndex`, `getArmorWeight`, `hasPatchworkArmor`)
 *   - `ArmorType.java:70-98,226,301-335,1840-2064`
 *   - `TechConstants.java:375-399`
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 *   - `UnitVerifierOptions.xml:124` (`<tank><ceilWeight><armor>HALF_TON`)
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { decodeNativeArmorType } from '@/services/conversion/BlkArmorCodes';
import {
  findBlkField,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { parseJavaInt } from '@/services/conversion/BlkParserService.helpers';
import { resolveBlkVehicleArmor } from '@/services/conversion/blkVehicleArmorLayout';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import {
  ArmorTypeEnum,
  JAVA_PATCHWORK_ARMOR_CODE,
  getArmorDefinition,
} from '@/types/construction/ArmorType';
import {
  isSupportBarArmorCode,
  isSupportBarRating,
  barArmorTypeCode,
  barRatingFromArmorCode,
} from '@/types/construction/SupportArmorCodes';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import { fighterArmorMultiplier } from '@/utils/construction/aerospace/armor';
import { FWS_PATCHWORK_UNSUPPORTED_REASON } from '@/utils/construction/aerospace/fwsArmorIdentity';
import { isFixedWingSupportSource } from '@/utils/construction/aerospace/sourceFamily';
import { ceilComponentTons } from '@/utils/physical/weightUtils';

import { isSmallSupportVehicle } from './engine';

/**
 * Per-location patchwork armor fact for support vehicles and FixedWingSupport.
 * Structurally compatible with `VehiclePatchworkLocationArmor` in `introYear.ts`.
 */
export interface SupportPatchworkLocationArmor {
  /** Canonical location name (e.g. `Front`, `Turret`, `Rotor`, `Nose`, `Right Wing`). */
  readonly location: string;
  /** Allocated armor points at this location (non-negative integer). */
  readonly points: number;
  /** MegaMek `EquipmentType.T_ARMOR_*` code for this location (never `7`). */
  readonly armorCode: number;
  /** Numeric `TechConstants` armor tech level when explicitly supplied. */
  readonly armorTechLevel?: number;
  /** Resolved Clan vs Inner Sphere side for `ArmorType.of(armorCode, clan)`. */
  readonly clan: boolean;
  /** BAR rating (2..10) when this location uses support-vehicle BAR armor. */
  readonly barRating?: number;
}

export type SupportPatchworkExtractionResult =
  | {
      readonly ok: true;
      readonly locations: readonly SupportPatchworkLocationArmor[];
    }
  | { readonly ok: false; readonly reason: string };

export type SupportPatchworkArmorWeightResult =
  | {
      readonly ok: true;
      /** Unrounded sum of per-location raw tonnages (`points / pointsPerTon`). */
      readonly rawWeight: number;
      /**
       * Additive armor term in `TestSupportVehicle.calculateWeightExact()`
       * (`TestEntity.getWeightAllocatedArmor`, `TestEntity.java:600-616,1017-1018`):
       * always rounded up to `HALF_TON` (`UnitVerifierOptions.xml:124`), even on
       * small (`< 5 t`) support vehicles.
       */
      readonly allocatedWeight: number;
      /**
       * `Entity.getArmorWeight()` (`Entity.java:13145-13152`) / `RoundWeight.standard`:
       * rounds up to kilograms for small (`< 5 t`) support vehicles and half-tons
       * for medium/large (`>= 5 t`).
       */
      readonly entityArmorWeight: number;
    }
  | { readonly ok: false; readonly reason: string };

interface PatchworkLocationSlot {
  readonly location: string;
  readonly points: number;
  readonly tagPrefixes: readonly string[];
}

const STANDARD_POINTS_PER_TON =
  getArmorDefinition(ArmorTypeEnum.STANDARD)?.pointsPerTon ?? 16;

/**
 * Resolve points per ton for a single patchwork armor location by delegating
 * exclusively to the existing density owners (`ArmorType.ts`, `BlkArmorCodes.ts`,
 * `aerospace/armor.ts`).
 *
 * Pinned MegaMek (`ArmorType.java:226,301-335,1840-2064`, `TestEntity.java:588-594`,
 * `Entity.java:13133-13137`): SV BAR codes `43..51` leave `pptMultiplier = 1.0`
 * (16 pts/t) under patchwork; uniform BAR uses `getSupportVehicleBarArmorWeight`.
 */
export function supportPatchworkPointsPerTon(
  armorCode: number,
  clan: boolean,
): number | undefined {
  if (!Number.isInteger(armorCode) || armorCode === JAVA_PATCHWORK_ARMOR_CODE) {
    return undefined;
  }
  if (isSupportBarArmorCode(armorCode)) {
    return STANDARD_POINTS_PER_TON;
  }
  const nativeType = decodeNativeArmorType(armorCode, clan);
  if (nativeType !== undefined) {
    const def = getArmorDefinition(nativeType);
    if (def !== undefined) return def.pointsPerTon;
  }
  const fighterMult = fighterArmorMultiplier(armorCode, clan);
  if (fighterMult !== undefined) {
    return STANDARD_POINTS_PER_TON * fighterMult;
  }
  return undefined;
}

/**
 * Build ordered armored location slots for a ground support vehicle BLK.
 * Ground layouts delegate length/order validation to `resolveBlkVehicleArmor`;
 * FixedWingSupport fails closed via `FWS_PATCHWORK_UNSUPPORTED_REASON`.
 */
function buildPatchworkSlots(
  document: Pick<IBlkDocument, 'unitType' | 'motionType' | 'tonnage' | 'armor'>,
):
  | { readonly ok: true; readonly slots: readonly PatchworkLocationSlot[] }
  | { readonly ok: false; readonly reason: string } {
  if (isFixedWingSupportSource(document.unitType)) {
    return {
      ok: false,
      reason: FWS_PATCHWORK_UNSUPPORTED_REASON,
    };
  }

  const armor = document.armor;
  if (!Array.isArray(armor)) {
    return {
      ok: false,
      reason: `Missing armor array for ${document.unitType} patchwork armor`,
    };
  }
  for (const pts of armor) {
    if (!Number.isSafeInteger(pts) || pts < 0) {
      return {
        ok: false,
        reason: `Invalid patchwork armor point allocation: ${String(pts)}`,
      };
    }
  }

  const normalizedType = document.unitType.trim();
  if (
    normalizedType !== 'SupportTank' &&
    normalizedType !== 'SupportVTOL' &&
    normalizedType !== 'LargeSupportTank'
  ) {
    return {
      ok: false,
      reason: `Unsupported unitType for support patchwork armor: ${document.unitType}`,
    };
  }

  const layout = resolveBlkVehicleArmor(
    normalizedType,
    document.motionType,
    document.tonnage,
    armor,
  );
  if (!layout) {
    return {
      ok: false,
      reason: `Invalid ${normalizedType} patchwork armor array length (${armor.length})`,
    };
  }

  const entries = Object.entries(layout);
  const hasDualTurret =
    (normalizedType === 'SupportTank' && armor.length === 6) ||
    (normalizedType === 'LargeSupportTank' && armor.length === 8);
  const hasSingleTankTurret =
    (normalizedType === 'SupportTank' && armor.length === 5) ||
    (normalizedType === 'LargeSupportTank' && armor.length === 7);

  const slots: PatchworkLocationSlot[] = entries.map(([location, points]) => {
    if (location === 'Turret' && hasDualTurret) {
      return { location, points, tagPrefixes: ['Rear Turret'] };
    }
    if (location === 'Turret 2' && hasDualTurret) {
      return { location, points, tagPrefixes: ['Front Turret'] };
    }
    if (location === 'Turret' && hasSingleTankTurret) {
      // Genuine single-turret BLK tag is `Turret_*` (BLKFile.java:928);
      // fallback `Rear Turret_*` matches BLKSupportTankFile.java:107 pre-flag load.
      return { location, points, tagPrefixes: ['Turret', 'Rear Turret'] };
    }
    return { location, points, tagPrefixes: [location] };
  });

  return { ok: true, slots };
}

function resolveLocationTechSide(
  rawTags: Readonly<Record<string, string | readonly string[]>>,
  prefix: string,
  chassisClan: boolean,
):
  | {
      readonly ok: true;
      readonly clan: boolean;
      readonly armorTechLevel?: number;
    }
  | { readonly ok: false; readonly reason: string } {
  const levelLines = findBlkField(rawTags, `${prefix}_armor_tech_level`);
  if (levelLines !== undefined) {
    const raw = levelLines[0];
    const parsed = raw !== undefined ? parseJavaInt(raw) : undefined;
    if (parsed === undefined) {
      return {
        ok: false,
        reason: `Invalid patchwork armor tech level tag <${prefix}_armor_tech_level>: ${JSON.stringify(raw)}`,
      };
    }
    return { ok: true, clan: isClanTechLevel(parsed), armorTechLevel: parsed };
  }

  const techLines = findBlkField(rawTags, `${prefix}_armor_tech`);
  if (techLines !== undefined) {
    const raw = techLines[0];
    if (raw === undefined) {
      return {
        ok: false,
        reason: `Empty patchwork armor tech tag <${prefix}_armor_tech>`,
      };
    }
    const parsed = parseJavaInt(raw);
    if (parsed !== undefined) {
      return {
        ok: true,
        clan: isClanTechLevel(parsed),
        armorTechLevel: parsed,
      };
    }
    if (/^clan$/i.test(raw)) {
      return { ok: true, clan: true, armorTechLevel: 2 };
    }
    if (/^inner\s*sphere$/i.test(raw)) {
      return { ok: true, clan: false, armorTechLevel: 1 };
    }
    if (/^is\/clan$/i.test(raw)) {
      return { ok: true, clan: chassisClan };
    }
    return {
      ok: false,
      reason: `Invalid patchwork armor tech tag <${prefix}_armor_tech>: ${JSON.stringify(raw)}`,
    };
  }

  return { ok: true, clan: chassisClan };
}

function parseSlotPatchworkArmor(
  rawTags: Readonly<Record<string, string | readonly string[]>>,
  slot: PatchworkLocationSlot,
  chassisClan: boolean,
):
  | { readonly ok: true; readonly entry: SupportPatchworkLocationArmor }
  | { readonly ok: false; readonly reason: string } {
  const prefix = slot.tagPrefixes.find(
    (candidate) =>
      findBlkField(rawTags, `${candidate}_barrating`) !== undefined ||
      findBlkField(rawTags, `${candidate}_armor_type`) !== undefined,
  );
  if (prefix === undefined) {
    return {
      ok: false,
      reason: `Missing required patchwork armor tag for ${slot.location} (expected <${slot.tagPrefixes[0]}_armor_type> or <${slot.tagPrefixes[0]}_barrating>)`,
    };
  }

  const barField = readBlkInteger(rawTags, `${prefix}_barrating`);
  const typeField = readBlkInteger(rawTags, `${prefix}_armor_type`);

  if (barField.present) {
    const bar = barField.value;
    if (!isSupportBarRating(bar)) {
      return {
        ok: false,
        reason: `Invalid patchwork BAR tag <${prefix}_barrating>: expected integer 2..10`,
      };
    }
    const expectedCode = barArmorTypeCode(bar);
    if (typeField.present && typeField.value !== expectedCode) {
      return {
        ok: false,
        reason: `Contradictory patchwork tags at ${slot.location}: <${prefix}_barrating>=${bar} disagrees with <${prefix}_armor_type>=${String(typeField.value)}`,
      };
    }
    return {
      ok: true,
      entry: {
        location: slot.location,
        points: slot.points,
        armorCode: expectedCode,
        clan: false,
        barRating: bar,
      },
    };
  }

  const armorCode = typeField.value;
  if (armorCode === undefined) {
    return {
      ok: false,
      reason: `Invalid patchwork armor type tag <${prefix}_armor_type>`,
    };
  }
  if (armorCode === JAVA_PATCHWORK_ARMOR_CODE) {
    return {
      ok: false,
      reason: `Nested patchwork armor_type (7) is invalid at ${slot.location}`,
    };
  }

  const tech = resolveLocationTechSide(rawTags, prefix, chassisClan);
  if (!tech.ok) return tech;

  const isBarCode = isSupportBarArmorCode(armorCode);
  const clan = isBarCode ? false : tech.clan;
  if (supportPatchworkPointsPerTon(armorCode, clan) === undefined) {
    return {
      ok: false,
      reason: `Unsupported patchwork armor_type ${armorCode} at ${slot.location}`,
    };
  }

  return {
    ok: true,
    entry: {
      location: slot.location,
      points: slot.points,
      armorCode,
      ...(tech.armorTechLevel !== undefined
        ? { armorTechLevel: tech.armorTechLevel }
        : {}),
      clan,
      ...(isBarCode ? { barRating: barRatingFromArmorCode(armorCode) } : {}),
    },
  };
}

/**
 * Extract per-location patchwork armor facts from a support vehicle or
 * FixedWingSupport BLK document (`armor_type === 7`). Fails closed whenever
 * any armored location is missing or carries malformed/unsupported tags.
 */
export function extractSupportPatchworkArmor(
  document: Pick<
    IBlkDocument,
    'unitType' | 'motionType' | 'tonnage' | 'type' | 'armor' | 'rawTags'
  >,
): SupportPatchworkExtractionResult {
  const slotsResult = buildPatchworkSlots(document);
  if (!slotsResult.ok) return slotsResult;

  const rawTags = document.rawTags ?? {};
  const chassisClan = isClanSourceChassis(document.type ?? '');
  const locations: SupportPatchworkLocationArmor[] = [];

  for (const slot of slotsResult.slots) {
    const parsed = parseSlotPatchworkArmor(rawTags, slot, chassisClan);
    if (!parsed.ok) return parsed;
    locations.push(parsed.entry);
  }

  return { ok: true, locations };
}

/**
 * Compute patchwork armor mass for support vehicles and FixedWingSupport.
 * Sums unrounded per-location tonnages before ceiling; fails closed on
 * empty, invalid, unsupported, or point-total-mismatched inputs.
 */
export function computeSupportPatchworkArmorWeight(
  locations: readonly SupportPatchworkLocationArmor[],
  expectedTotalPoints: number,
  tonnage: number,
): SupportPatchworkArmorWeightResult {
  if (!Array.isArray(locations) || locations.length === 0) {
    return {
      ok: false,
      reason:
        'Incomplete patchwork armor: missing per-location armor specifications',
    };
  }
  if (!Number.isFinite(tonnage) || tonnage <= 0) {
    return {
      ok: false,
      reason: `Invalid support tonnage for patchwork armor: ${tonnage}`,
    };
  }
  if (!Number.isSafeInteger(expectedTotalPoints) || expectedTotalPoints < 0) {
    return {
      ok: false,
      reason: `Invalid totalArmorPoints for patchwork armor: ${expectedTotalPoints}`,
    };
  }

  let sumPoints = 0;
  let rawWeight = 0;
  for (const loc of locations) {
    if (!Number.isSafeInteger(loc.points) || loc.points < 0) {
      return {
        ok: false,
        reason: `Invalid patchwork armor points at ${loc.location}: ${String(loc.points)}`,
      };
    }
    const ppt = supportPatchworkPointsPerTon(loc.armorCode, loc.clan);
    if (ppt === undefined || !Number.isFinite(ppt) || ppt <= 0) {
      return {
        ok: false,
        reason: `Unsupported patchwork armor_type ${loc.armorCode} at ${loc.location}`,
      };
    }
    sumPoints += loc.points;
    rawWeight += loc.points / ppt;
  }

  if (sumPoints !== expectedTotalPoints) {
    return {
      ok: false,
      reason: `Incomplete patchwork armor: per-location sum (${sumPoints}) does not match totalArmorPoints (${expectedTotalPoints})`,
    };
  }
  if (!Number.isFinite(rawWeight)) {
    return {
      ok: false,
      reason: 'Non-finite patchwork armor tonnage',
    };
  }

  // TestEntity.java:600-616,1017-1018 + UnitVerifierOptions.xml:124:
  // TestSupportVehicle.calculateWeightExact() uses getWeightAllocatedArmor()
  // (HALF_TON via ceilMaxHalf for all tonnages, including small < 5 t SVs).
  const allocatedWeight =
    rawWeight === 0 ? 0 : ceilComponentTons(rawWeight, 'half-ton');
  // Entity.java:13145-13152 -> RoundWeight.standard: kg for < 5 t, half-ton >= 5 t.
  const entityArmorWeight =
    rawWeight === 0
      ? 0
      : ceilComponentTons(
          rawWeight,
          isSmallSupportVehicle(tonnage) ? 'kilogram' : 'half-ton',
        );

  if (
    !Number.isFinite(allocatedWeight) ||
    !Number.isFinite(entityArmorWeight)
  ) {
    return {
      ok: false,
      reason: 'Non-finite rounded patchwork armor tonnage',
    };
  }

  return {
    ok: true,
    rawWeight,
    allocatedWeight,
    entityArmorWeight,
  };
}
