import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type {
  IVehicleArmorSource,
  IVehicleUnit,
} from '@/types/unit/VehicleInterfaces';

import {
  findBlkField,
  readBlkInteger,
} from '@/services/conversion/blkConstructionFields';
import { parseJavaInt } from '@/services/conversion/BlkParserService.helpers';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import {
  getJavaArmorTechProgression,
  JAVA_PATCHWORK_ARMOR_CODE,
} from '@/types/construction/ArmorType';
/**
 * Native loader facts and preconditions for the shared vehicle BV adapter.
 * Pinned MegaMek 48fcb2f64 BLKFile.java:484-525, SupportTank.java:61-81,
 * SupportVTOL.java:58-78 and LargeSupportTank.java:59. The initial BAR value
 * is zero when an ordinary armor source omits its rating.
 */
import {
  barArmorTypeCode,
  isSupportBarRating,
} from '@/types/construction/SupportArmorCodes';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { hasNativeBlkHeader } from '@/utils/construction/blkSourceMass';
import { resolveInstalledVehicleArmor } from '@/utils/construction/vehicle/installedVehicleArmor';
import { calculateVehicleBVFromUnit } from '@/utils/construction/vehicle/vehicleBVAdapter';

/**
 * BLKFile.java:484-532, SupportTank.java:61-81. A specified rating selects
 * the material only when armor_type is absent. Legacy sparse inputs without
 * either field predate native headers and use BAR 5.
 */
export function resolveSupportVehicleBarSource(
  document: IBlkDocument,
  rawTags: Record<string, string | string[]>,
): {
  readonly armorType: number;
  readonly barRating: number;
  readonly armorSourceError?: string;
} {
  const armorField = readBlkInteger(rawTags, 'armor_type', document.armorType);
  // A parsed document may already contain an edited material. Reject a
  // malformed source before honoring that typed edit (including Standard 0).
  const rawArmorType = document.armorType ?? armorField.value;
  if (
    armorField.present &&
    (armorField.value === undefined || !Number.isInteger(rawArmorType))
  ) {
    return {
      armorType: 0,
      barRating: 0,
      armorSourceError:
        'Invalid support vehicle <armor_type> block: expected an integer',
    };
  }
  if (rawArmorType === JAVA_PATCHWORK_ARMOR_CODE) {
    return { armorType: JAVA_PATCHWORK_ARMOR_CODE, barRating: 0 };
  }

  const barratingField = readBlkInteger(rawTags, 'barrating');
  const barField = barratingField.present
    ? barratingField
    : readBlkInteger(rawTags, 'bar');
  if (barField.present) {
    if (!isSupportBarRating(barField.value)) {
      return {
        armorType: rawArmorType ?? 0,
        barRating: barField.value ?? 0,
        armorSourceError:
          'Invalid support vehicle BAR rating: expected an integer between 2 and 10.',
      };
    }
    return {
      armorType: rawArmorType ?? barArmorTypeCode(barField.value),
      barRating: barField.value,
    };
  }

  if (rawArmorType === undefined) {
    if (!hasNativeBlkHeader(document)) {
      return { armorType: barArmorTypeCode(5), barRating: 5 };
    }
    return {
      armorType: 0,
      barRating: 0,
      armorSourceError:
        'Missing required support vehicle <armor_type> block (BLKFile.java:518)',
    };
  }

  return {
    armorType: rawArmorType,
    barRating: 0,
  };
}

function resolveCombatPatchworkLocationTech(
  rawTags: Readonly<Record<string, string | readonly string[]>>,
  prefix: string,
  chassisClan: boolean,
):
  | { readonly ok: true; readonly clan: boolean }
  | { readonly ok: false; readonly reason: string } {
  const levelLines = findBlkField(rawTags, `${prefix}_armor_tech_level`);
  if (levelLines !== undefined) {
    const parsed =
      levelLines[0] !== undefined ? parseJavaInt(levelLines[0]) : undefined;
    return parsed !== undefined
      ? { ok: true, clan: isClanTechLevel(parsed) }
      : {
          ok: false,
          reason: `Invalid patchwork armor tech level tag <${prefix}_armor_tech_level>: ${JSON.stringify(levelLines[0])}`,
        };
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
    if (parsed !== undefined)
      return { ok: true, clan: isClanTechLevel(parsed) };
    if (/^clan$/i.test(raw)) return { ok: true, clan: true };
    if (/^inner\s*sphere$/i.test(raw)) return { ok: true, clan: false };
    if (/^is\/clan$/i.test(raw)) return { ok: true, clan: chassisClan };
    return {
      ok: false,
      reason: `Invalid patchwork armor tech tag <${prefix}_armor_tech>: ${JSON.stringify(raw)}`,
    };
  }

  return { ok: true, clan: chassisClan };
}

/**
 * Extract per-location patchwork armor codes for combat `Tank` / `VTOL` BLKs
 * (`BLKTankFile.java:305-313`, `BLKVTOLFile.java:154-159`) without failing
 * `parse()` when `{ armorType: 7 }` is tested for mass unavailability.
 */
export function extractCombatVehiclePatchwork(
  document: IBlkDocument,
  layoutArmor: Readonly<Record<string, number>> | undefined,
): IVehicleArmorSource | undefined {
  if ((document.armorType || 0) !== JAVA_PATCHWORK_ARMOR_CODE) return undefined;
  if (!layoutArmor) {
    return {
      armorSourceError: `Invalid patchwork armor layout for ${document.unitType}`,
    };
  }

  const rawTags = document.rawTags ?? {};
  const chassisClan = isClanSourceChassis(document.type ?? '');
  const locations = Object.keys(layoutArmor);
  const hasDualTurret = locations.includes('Turret 2');
  const hasSingleTurret = !hasDualTurret && locations.includes('Turret');
  const armorTypeByLocation: Record<string, number> = {};

  for (const location of locations) {
    const prefixes =
      location === 'Turret' && hasDualTurret
        ? ['Rear Turret']
        : location === 'Turret 2' && hasDualTurret
          ? ['Front Turret']
          : location === 'Turret' && hasSingleTurret
            ? ['Turret', 'Rear Turret']
            : [location];
    const prefix = prefixes.find(
      (candidate) =>
        findBlkField(rawTags, `${candidate}_armor_type`) !== undefined,
    );
    if (prefix === undefined) {
      return {
        armorSourceError: `Missing required patchwork armor tag for ${location} (expected <${prefixes[0]}_armor_type>)`,
      };
    }

    const typeField = readBlkInteger(rawTags, `${prefix}_armor_type`);
    if (typeField.value === undefined) {
      return {
        armorSourceError: `Invalid patchwork armor type tag <${prefix}_armor_type>`,
      };
    }
    if (typeField.value === JAVA_PATCHWORK_ARMOR_CODE) {
      return {
        armorSourceError: `Nested patchwork armor_type (7) is invalid at ${location}`,
      };
    }

    const tech = resolveCombatPatchworkLocationTech(
      rawTags,
      prefix,
      chassisClan,
    );
    if (!tech.ok) return { armorSourceError: tech.reason };
    // ArmorType.java:70-82 falls back across IS/Clan lookup on mixed-tech files.
    if (getJavaArmorTechProgression(typeField.value, tech.clan) === undefined) {
      return {
        armorSourceError: `Unsupported patchwork armor_type ${typeField.value} at ${location}`,
      };
    }
    armorTypeByLocation[location] = typeField.value;
  }

  return { armorTypeByLocation };
}

function failBV(reason: string): never {
  throw new Error(`Vehicle BV unavailable: ${reason}`);
}

function buildInstalledArmorByLocation(
  unit: IVehicleUnit,
): Record<string, number> {
  const resolved = resolveInstalledVehicleArmor(unit);
  if (!resolved.ok) failBV(resolved.reason);
  return resolved.armorByLocation;
}

/**
 * Compute authoritative BV 2.0 for `VehicleUnitHandler`, `VTOLUnitHandler`, and
 * `SupportVehicleUnitHandler` via `calculateVehicleBVFromUnit`.
 */
export function calculateGroundVehicleHandlerBV(unit: IVehicleUnit): number {
  if (unit.armorSourceError) failBV(unit.armorSourceError);
  if (!Number.isFinite(unit.tonnage) || unit.tonnage <= 0) {
    failBV(`invalid tonnage ${String(unit.tonnage)}`);
  }
  const mv = unit.movement;
  if (
    !mv ||
    !Number.isFinite(mv.cruiseMP) ||
    mv.cruiseMP < 0 ||
    !Number.isFinite(mv.flankMP) ||
    mv.flankMP < 0 ||
    (mv.jumpMP !== undefined && (!Number.isFinite(mv.jumpMP) || mv.jumpMP < 0))
  ) {
    failBV('invalid movement profile');
  }
  if (unit.armorLayoutError) failBV(unit.armorLayoutError);
  if (!Number.isFinite(unit.totalArmorPoints) || unit.totalArmorPoints < 0) {
    failBV(`invalid totalArmorPoints ${String(unit.totalArmorPoints)}`);
  }
  if (!Array.isArray(unit.equipment)) failBV('missing equipment list');

  const installedArmorByLocation = buildInstalledArmorByLocation(unit);

  if (!Number.isInteger(unit.armorType) || unit.armorType < 0)
    failBV(`invalid armorType ${String(unit.armorType)}`);
  if (
    unit.unitType === UnitType.SUPPORT_VEHICLE &&
    (!Number.isInteger(unit.barRating) ||
      unit.barRating < 0 ||
      unit.barRating > 10)
  ) {
    failBV(`invalid BAR rating ${String(unit.barRating)}`);
  }
  return calculateVehicleBVFromUnit({
    ...unit,
    armorByLocation: installedArmorByLocation,
  }).final;
}
