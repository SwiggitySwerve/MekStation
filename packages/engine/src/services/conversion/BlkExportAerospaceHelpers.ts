/**
 * Pure formatting, location, cockpit, bay, and patchwork helpers for
 * Aerospace / Conventional Fighter / Fixed-Wing Support / Small Craft BLK
 * export (`BlkExportAerospace.ts`).
 */

import type { VehicleEngineType } from '@/types/construction/EngineType';
import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type {
  IAerospace,
  IAerospaceMountedEquipment,
  IConventionalFighter,
  ISmallCraft,
  ISmallCraftMountedEquipment,
} from '@/types/unit/AerospaceInterfaces';
import type { ITransportBay } from '@/types/unit/CapitalShipInterfaces';
import type { AerospaceState } from '@/unit-editor/aerospaceState';

import {
  barRatingFromArmorCode,
  isSupportBarRating,
  resolveBarMaterialRating,
} from '@/types/construction/SupportArmorCodes';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import cockpitCodes from '@/types/formats/blk-aerospace-cockpit.json';
import {
  AerospaceCockpitType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import {
  baysMatchRawTransporters,
  isQuartersTransporterLine,
} from '@/utils/construction/aerospace/editorMassMappings';
import {
  isClanAerospaceChassis,
  resolveAerospaceActiveEngineType,
} from '@/utils/construction/aerospace/engineRating';
import {
  isFwsStateUsingBarArmor,
  resolveFwsNonBarArmor,
} from '@/utils/construction/aerospace/fwsArmorIdentity';

import { readBlkInteger } from './blkConstructionFields';
import {
  barArmorTypeCode,
  validateBlkLine,
  validateSupportBarRating,
} from './BlkExportCommon';

export type ExportableAerospaceUnit =
  | AerospaceState
  | IAerospace
  | IConventionalFighter
  | ISmallCraft;

export const FIGHTER_BLOCK_ORDER = [
  'Nose',
  'Left Wing',
  'Right Wing',
  'Aft',
  'Wings',
  'Fuselage',
] as const;

export const FWS_BLOCK_ORDER = [
  'Nose',
  'Left Wing',
  'Right Wing',
  'Aft',
  'Wings',
  'Body',
] as const;

export const SMALL_CRAFT_BLOCK_ORDER = [
  'Nose',
  'Left Side',
  'Right Side',
  'Aft',
  'Hull',
] as const;

export const PATCHWORK_ARC_LABELS: Readonly<Record<string, string>> = {
  NOSE: 'Nose',
  RIGHT_WING: 'Right Wing',
  LEFT_WING: 'Left Wing',
  AFT: 'Aft',
  WINGS: 'Wings',
  FUSELAGE: 'Fuselage',
};

/**
 * The two fighter locations outside `<armor>` (Aero.java:91-93). MegaMek saves
 * an armor code for them too (BLKFile.java:924-936, MegaMek 48fcb2f64).
 */
export const UNARMORED_FIGHTER_ARCS: readonly string[] = ['WINGS', 'FUSELAGE'];

/**
 * The `<arc>_armor_tech` text MegaMek saves for a fighter arc it loaded from
 * armor code `code`: BLKAeroSpaceFighterFile.java:160-164 sets the arc's tech
 * level to that code and never reads the tech block, and BLKFile.java:924-930
 * saves `TechConstants.getTechName` of the level (TechConstants.java:375-392).
 * MegaMek 48fcb2f64.
 */
export function loadedPatchworkArcTechName(code: number): string {
  if ([2, 6, 8, 10].includes(code)) return 'Clan';
  return [0, 1, 5, 7, 9].includes(code)
    ? 'Inner Sphere'
    : '(Unknown Technology Base)';
}

const BAY_TYPE_TO_BLK_KIND: Readonly<Partial<Record<BayType, string>>> = {
  [BayType.CARGO]: 'cargobay',
  [BayType.LIQUID_CARGO]: 'liquidcargobay',
  [BayType.LIVESTOCK]: 'livestockcargobay',
  [BayType.MECH]: 'mekbay',
  [BayType.VEHICLE]: 'lightvehiclebay',
  [BayType.FIGHTER]: 'asfbay',
  [BayType.SMALL_CRAFT]: 'smallcraftbay',
  [BayType.BATTLE_ARMOR]: 'battlearmorbay',
  [BayType.INFANTRY]: 'infantrybay',
};

export function resolveAerospaceBlkUnitType(
  unit: ExportableAerospaceUnit,
): string {
  const isFws =
    'isFixedWingSupport' in unit && unit.isFixedWingSupport === true;
  if (isFws) return 'FixedWingSupport';
  if (
    unit.unitType === UnitType.SMALL_CRAFT ||
    ('aerospaceSubType' in unit &&
      unit.aerospaceSubType === AerospaceSubType.SMALL_CRAFT)
  ) {
    return 'SmallCraft';
  }
  if (
    unit.unitType === UnitType.CONVENTIONAL_FIGHTER ||
    ('aerospaceSubType' in unit &&
      unit.aerospaceSubType === AerospaceSubType.CONVENTIONAL_FIGHTER)
  ) {
    return 'ConvFighter';
  }
  return 'Aero';
}

/**
 * Delegate AerospaceState engine identity to the single `engineRating.ts` owner
 * (`resolveAerospaceActiveEngineType` + `isClanAerospaceChassis`).
 */
export function resolveAerospaceStateEngine(
  unit: AerospaceState,
): VehicleEngineType {
  return resolveAerospaceActiveEngineType(unit, isClanAerospaceChassis(unit));
}

export function resolveCockpitCode(
  cockpitType: AerospaceCockpitType,
  errors: string[],
): string | undefined {
  const enumKey = Object.entries(AerospaceCockpitType).find(
    ([, val]) => val === cockpitType,
  )?.[0];
  const code = enumKey
    ? Object.entries(cockpitCodes).find(([, name]) => name === enumKey)?.[0]
    : undefined;
  if (code === undefined) {
    errors.push(`Unsupported aerospace cockpit_type: ${cockpitType}`);
  }
  return code;
}

export function resolveAerospaceEquipmentBlock(
  location: string,
  blkUnitType: string,
): string | undefined {
  const normalized = location.trim().toLowerCase();
  if (blkUnitType === 'SmallCraft') {
    switch (normalized) {
      case 'nose':
        return 'Nose';
      case 'left wing':
      case 'left side':
        return 'Left Side';
      case 'right wing':
      case 'right side':
        return 'Right Side';
      case 'aft':
        return 'Aft';
      case 'fuselage':
      case 'hull':
        return 'Hull';
      default:
        return undefined;
    }
  }
  if (blkUnitType === 'FixedWingSupport') {
    switch (normalized) {
      case 'nose':
        return 'Nose';
      case 'left wing':
        return 'Left Wing';
      case 'right wing':
        return 'Right Wing';
      case 'aft':
        return 'Aft';
      case 'wings':
        return 'Wings';
      case 'fuselage':
      case 'body':
        return 'Body';
      default:
        return undefined;
    }
  }
  switch (normalized) {
    case 'nose':
      return 'Nose';
    case 'left wing':
      return 'Left Wing';
    case 'right wing':
      return 'Right Wing';
    case 'aft':
      return 'Aft';
    case 'wings':
      return 'Wings';
    case 'fuselage':
      return 'Fuselage';
    default:
      return undefined;
  }
}

export function formatAerospaceEquipmentLine(
  eq: IAerospaceMountedEquipment | ISmallCraftMountedEquipment,
): string {
  const isRear = 'isRearMounted' in eq && eq.isRearMounted === true;
  if (isRear && !/^\(R\)\s*/i.test(eq.name)) {
    return `(R) ${eq.name}`;
  }
  return eq.name;
}

export function getAerospaceArmorAllocation(
  unit: ExportableAerospaceUnit,
): Record<string, number> {
  if ('armorAllocation' in unit) {
    return unit.armorAllocation;
  }
  const byArc = unit.armorByArc;
  return {
    [AerospaceLocation.NOSE]: byArc.nose,
    [AerospaceLocation.LEFT_WING]:
      'leftWing' in byArc ? byArc.leftWing : byArc.leftSide,
    [AerospaceLocation.RIGHT_WING]:
      'rightWing' in byArc ? byArc.rightWing : byArc.rightSide,
    [AerospaceLocation.AFT]: byArc.aft,
  };
}

function serializeBays(
  bays: readonly ITransportBay[],
  errors: string[],
): string[] {
  const lines: string[] = [];
  for (const bay of bays) {
    const kind = BAY_TYPE_TO_BLK_KIND[bay.type];
    if (!kind) {
      errors.push(
        `Unsupported aerospace transport bay type for BLK export: ${bay.type}`,
      );
      continue;
    }
    const doors = Number.isFinite(bay.doors) && bay.doors >= 0 ? bay.doors : 1;
    const bayNum =
      Number.isFinite(bay.bayNumber) && bay.bayNumber >= 0 ? bay.bayNumber : -1;
    const platoonSuffix = kind === 'infantrybay' ? 'foot' : '';
    lines.push(
      `${kind}:${bay.capacity}:${doors}:${bayNum}:${platoonSuffix}:-1:0`,
    );
  }
  return lines;
}

export function resolveTransporters(
  unit: ExportableAerospaceUnit,
  nativeDoc: IBlkDocument | undefined,
  errors: string[],
): string[] {
  const liveTransporters =
    'transporters' in unit ? unit.transporters : undefined;
  const liveBays = 'bays' in unit ? unit.bays : undefined;

  if (liveTransporters !== undefined && liveTransporters.length > 0) {
    const rawQuartersLines = liveTransporters.filter(isQuartersTransporterLine);
    const rawBayLines = liveTransporters.filter(
      (line) => !isQuartersTransporterLine(line),
    );
    const baysUnchanged =
      liveBays === undefined || baysMatchRawTransporters(liveBays, rawBayLines);

    if (baysUnchanged) {
      for (const line of liveTransporters) {
        validateBlkLine(line, 'Aerospace transporter', errors);
      }
      return [...liveTransporters];
    }

    // Bays were edited: exclude stale raw bay lines while preserving still-live quarters.
    for (const line of rawQuartersLines) {
      validateBlkLine(line, 'Aerospace transporter', errors);
    }
    return [...rawQuartersLines, ...serializeBays(liveBays, errors)];
  }

  if (liveBays !== undefined && liveBays.length > 0) {
    return serializeBays(liveBays, errors);
  }
  if (nativeDoc?.transporters && nativeDoc.transporters.length > 0) {
    for (const line of nativeDoc.transporters) {
      validateBlkLine(line, 'Aerospace transporter', errors);
    }
    return [...nativeDoc.transporters];
  }
  return [];
}

export function resolvePatchworkArcCode(
  armorTypeByArc: Readonly<Record<string, number>>,
  arcKey: string,
  label: string,
): number | undefined {
  return armorTypeByArc[arcKey] ?? armorTypeByArc[label];
}

export interface ResolvedFwsExportArmor {
  readonly armorTypeCode?: number;
  readonly armorTechLevel?: number;
  readonly barRating?: number;
  readonly nativeArmorUnchanged: boolean;
}

/** Resolve uniform FixedWingSupport armor code, side, and BAR for BLK export. */
export function resolveFwsExportArmor(
  unit: ExportableAerospaceUnit,
  nativeDoc: IBlkDocument | undefined,
  errors: string[],
): ResolvedFwsExportArmor {
  if (typeof unit.armorType === 'number') {
    const nativeArmorField =
      nativeDoc !== undefined
        ? readBlkInteger(nativeDoc.rawTags, 'armor_type', nativeDoc.armorType)
        : undefined;
    const nativeBarField =
      nativeDoc !== undefined
        ? readBlkInteger(nativeDoc.rawTags, 'barrating', nativeDoc.barRating)
        : undefined;
    const nativeArmorUnchanged =
      nativeDoc !== undefined &&
      (nativeArmorField?.present
        ? unit.armorType === nativeArmorField.value
        : unit.armorType === 0 && nativeBarField?.present === true);
    if (nativeArmorUnchanged && nativeDoc !== undefined) {
      if (!nativeArmorField?.present && nativeBarField?.present) {
        if (
          nativeBarField.value === undefined ||
          !isSupportBarRating(nativeBarField.value)
        ) {
          errors.push(
            `Unsupported support BAR rating: expected integer 2..10, got ${String(nativeBarField.value)}`,
          );
          return { nativeArmorUnchanged };
        }
        return {
          armorTypeCode: barArmorTypeCode(nativeBarField.value),
          barRating: nativeBarField.value,
          nativeArmorUnchanged,
        };
      }
      let barRating: number | undefined;
      if (nativeBarField?.present) {
        if (nativeBarField.value === undefined) {
          errors.push('Unsupported support BAR rating: expected integer 2..10');
        } else {
          validateSupportBarRating(nativeBarField.value, errors);
          barRating = nativeBarField.value;
        }
      }
      return {
        armorTypeCode: unit.armorType,
        barRating,
        nativeArmorUnchanged,
      };
    }
    return {
      armorTypeCode: unit.armorType,
      barRating: barRatingFromArmorCode(unit.armorType),
      nativeArmorUnchanged: false,
    };
  }

  const usesBar = isFwsStateUsingBarArmor(unit);
  const stateBar = unit.barRating;
  const stateMaterialBar = unit.barMaterialRating;
  if (usesBar) {
    if (stateBar !== undefined) validateSupportBarRating(stateBar, errors);
    if (stateMaterialBar !== undefined) {
      validateSupportBarRating(stateMaterialBar, errors);
    }
    const materialBar = resolveBarMaterialRating({
      barMaterialRating: stateMaterialBar,
      barRating: stateBar,
    });
    if (
      materialBar === undefined &&
      stateBar === undefined &&
      stateMaterialBar === undefined
    ) {
      errors.push(
        'FixedWingSupport BAR armor requires a valid barRating or barMaterialRating (2..10)',
      );
    }
    return {
      armorTypeCode:
        materialBar !== undefined ? barArmorTypeCode(materialBar) : undefined,
      barRating: stateBar,
      nativeArmorUnchanged: false,
    };
  }

  if (stateMaterialBar !== undefined) {
    errors.push(
      'FixedWingSupport non-BAR armor cannot carry barMaterialRating',
    );
  }
  if (stateBar !== undefined) validateSupportBarRating(stateBar, errors);
  const armorSpec = resolveFwsNonBarArmor(unit.armorType);
  return {
    armorTypeCode: armorSpec.code,
    armorTechLevel: armorSpec.techLevel,
    barRating: stateBar,
    nativeArmorUnchanged: false,
  };
}
