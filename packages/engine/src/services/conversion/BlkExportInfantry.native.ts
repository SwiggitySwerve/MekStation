/**
 * Native `IInfantry` handler BLK export resolution and shared BLK export helpers
 * for `BlkExportInfantry.ts`.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:784-785,852-856,981-1041,1167-1247`
 * - `BLKInfantryFile.java:78-116,181-260,264-339,357-388`
 * - `ConvInfantry.java:102-125,1238-1328,1980-2105,2200-2209,2886-2893`
 * - `EntityMovementMode.java:256-305`
 */

import type { IInfantry } from '@/types/unit/PersonnelInterfaces';

import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import { findFieldGunCatalogEntry } from '@/utils/construction/infantry/fieldGuns';
import {
  isScubaMotionDeclaration,
  MISSING_INFANTRY_BEAST_REASON,
  AMBIGUOUS_INFANTRY_MECHANIZED_REASON,
} from '@/utils/construction/infantry/infantryMotionFacts';
import { parseInfantryMount } from '@/utils/construction/infantry/infantryMounts';
import {
  infantryEditedEquipment,
  isAntiMekGearName,
} from '@/utils/construction/infantry/infantrySourceMounts';
import {
  blkMotionTypeForEditor,
  EDITOR_ARMOR_KIT_TO_MEGAMEK,
  infantryMotiveForMotionType,
  mapSourceSpecialization,
  parseAugmentationTokens,
  SPEC_SCUBA,
  specializationBitFor,
} from '@/utils/construction/infantry/libraryMappingHelpers';
import {
  getInfantryKitDivisor,
  resolveInfantryArmorFlags,
} from '@/utils/construction/infantry/nativeArmorKits';

import { parseBlkMovementMode } from './blkConstructionFields';
import { validateBlkLine } from './BlkExportCommon';
import { parseBlkLineList } from './BlkParserService.helpers';

// BLKInfantryFile.java:98-99 and InfantryMount.java:213-261 (48fcb2f64).
export interface ResolvedInfantryBlkFacts {
  readonly motionStr: string;
  readonly customArmorName?: string;
  readonly customDivisor?: number;
  readonly armorFlags: ReadonlySet<string>;
  readonly specializationMask: number;
  readonly augmentations: readonly string[];
  readonly prostheticEnhancements?: Readonly<Record<string, string>>;
  readonly prostheticEnhancementCounts?: Readonly<Record<string, number>>;
  readonly disposableWeapon?: string;
  readonly srmMunition?: string;
  readonly fieldGuns: readonly string[];
  readonly troopers: readonly string[];
}

/**
 * The troopers' equipment with their kit and anti-'Mech gear. MegaMek 48fcb2f64
 * reads `<armorKit>` and `<antimek>` only from old files (BLKInfantryFile.java:
 * 181-191, 248-260).
 */
export function trooperLines(
  lines: readonly string[],
  armorKit: string | undefined,
  antiMekGear: boolean,
): string[] {
  return [
    ...lines,
    ...(armorKit && !lines.some((l) => getInfantryKitDivisor(l) !== undefined)
      ? [armorKit]
      : []),
    ...(antiMekGear && !lines.some(isAntiMekGearName) ? ['AntiMekGear'] : []),
  ];
}

export const isNonUnitDivisor = (value: number): boolean =>
  Number.isFinite(value) && Math.abs(value - 1) > 1e-9;

function squadMotionToBlk(motionType: SquadMotionType): string | undefined {
  if (motionType === SquadMotionType.UMU) return 'UMU';
  if (
    motionType === SquadMotionType.BEAST ||
    motionType === SquadMotionType.MECHANIZED
  )
    return undefined;
  return blkMotionTypeForEditor(
    infantryMotiveForMotionType(motionType),
    motionType,
  );
}

function motionStringMatchesEnum(
  raw: string,
  motionType: SquadMotionType,
): boolean {
  if (raw.startsWith('Beast:')) return motionType === SquadMotionType.BEAST;
  const mode = parseBlkMovementMode(raw);
  if (motionType === SquadMotionType.FOOT) {
    return (
      mode === 'INF_LEG' ||
      raw.toLowerCase() === 'microlite' ||
      mode === 'INF_UMU' ||
      mode === 'SUBMARINE'
    );
  }
  if (motionType === SquadMotionType.UMU)
    return mode === 'INF_UMU' || mode === 'SUBMARINE';
  const expected = squadMotionToBlk(motionType);
  return expected !== undefined && mode === parseBlkMovementMode(expected);
}

function checkBeastMotion(
  motionType: SquadMotionType,
  motionStr: string,
  errors: string[],
): string {
  if (motionType !== SquadMotionType.BEAST) return motionStr;
  if (motionStr.startsWith('Beast:') && parseInfantryMount(motionStr))
    return motionStr;
  errors.push(MISSING_INFANTRY_BEAST_REASON);
  return 'Leg';
}

export function validateLines(
  lines: readonly string[],
  label: string,
  errors: string[],
): string[] {
  for (const line of lines) validateBlkLine(line, label, errors);
  return [...lines];
}

export function divisorOffsets(
  motionStr: string,
  augmentations: readonly string[],
): { readonly mount: number; readonly dermal: number } {
  const mount = motionStr.startsWith('Beast:')
    ? (parseInfantryMount(motionStr)?.damageDivisor ?? 1)
    : 1;
  return { mount, dermal: augmentations.includes('dermal_armor') ? 1 : 0 };
}

export function resolveNativeHandlerFacts(
  unit: IInfantry,
  errors: string[],
): ResolvedInfantryBlkFacts {
  const rawMotion = unit.constructionSource?.motion_type;
  const sourceMotion = typeof rawMotion === 'string' ? rawMotion : undefined;
  let motionStr: string;
  if (unit.motionType === SquadMotionType.BEAST) {
    motionStr = checkBeastMotion(
      unit.motionType,
      unit.beastMount ??
        (sourceMotion?.startsWith('Beast:') ? sourceMotion : ''),
      errors,
    );
  } else if (
    sourceMotion &&
    !sourceMotion.startsWith('Beast:') &&
    motionStringMatchesEnum(sourceMotion, unit.motionType)
  ) {
    motionStr = sourceMotion;
  } else if (unit.motionType === SquadMotionType.MECHANIZED) {
    errors.push(AMBIGUOUS_INFANTRY_MECHANIZED_REASON);
    motionStr = 'Tracked';
  } else {
    motionStr =
      squadMotionToBlk(unit.motionType) ??
      (errors.push(
        `Unsupported Infantry motion_type for BLK export: ${unit.motionType}`,
      ),
      'Leg');
  }

  const rawFieldGuns = parseBlkLineList(
    unit.constructionSource?.['Field Guns Equipment'],
  );
  const fieldGuns =
    unit.fieldGuns.length > 0
      ? validateLines(
          infantryEditedEquipment(
            rawFieldGuns?.length
              ? {
                  equipment: rawFieldGuns.map((line) => ({
                    id: line,
                    name: line,
                    location: 'FIELD_GUNS',
                  })),
                }
              : undefined,
            unit.fieldGuns.map((gun) => ({
              weaponId:
                findFieldGunCatalogEntry({
                  id: gun.equipmentId,
                  name: gun.name,
                })?.id ?? gun.equipmentId,
              name: gun.name,
            })),
          )
            .filter((m) => m.location === 'FIELD_GUNS')
            .map((m) => m.name ?? m.id),
          'Infantry field gun equipment',
          errors,
        )
      : [];
  const troopers = validateLines(
    parseBlkLineList(unit.constructionSource?.['Troopers Equipment']) ?? [],
    'Infantry trooper equipment',
    errors,
  );

  const augmentations = unit.bvOffense?.augmentations?.length
    ? unit.bvOffense.augmentations
    : unit.isAugmented
      ? parseAugmentationTokens(unit.augmentationType)
      : [];
  const trooperKit = troopers.find(
    (l) => getInfantryKitDivisor(l) !== undefined,
  );
  const { mount, dermal } = divisorOffsets(motionStr, augmentations);
  const rawCustom =
    unit.damageDivisor !== undefined &&
    unit.armorKit === InfantryArmorKit.NONE &&
    !trooperKit
      ? unit.damageDivisor / mount - dermal
      : undefined;

  let sourceMask = unit.bvOffense?.specializations ?? 0;
  if (
    (sourceMask & SPEC_SCUBA) !== 0 &&
    !isScubaMotionDeclaration(motionStr) &&
    sourceMotion &&
    isScubaMotionDeclaration(sourceMotion)
  ) {
    sourceMask &= ~SPEC_SCUBA;
  }
  const impliesAntiMek =
    unit.specialization === InfantrySpecialization.ANTI_MECH;
  const specializationMask =
    unit.specialization === InfantrySpecialization.NONE || impliesAntiMek
      ? sourceMask
      : mapSourceSpecialization(sourceMask) === unit.specialization
        ? sourceMask
        : specializationBitFor(unit.specialization);

  return {
    motionStr,
    customDivisor:
      rawCustom !== undefined && isNonUnitDivisor(rawCustom)
        ? rawCustom
        : undefined,
    armorFlags: new Set<string>([
      ...(unit.bvArmorFlags ?? []).map((f) => f.toLowerCase()),
      ...(unit.isArmorEncumbering ? ['encumberingarmor'] : []),
      ...resolveInfantryArmorFlags(
        trooperKit ?? EDITOR_ARMOR_KIT_TO_MEGAMEK[unit.armorKit],
      ),
    ]),
    specializationMask,
    augmentations,
    fieldGuns,
    troopers: trooperLines(
      troopers,
      unit.armorKit && unit.armorKit !== InfantryArmorKit.NONE
        ? (EDITOR_ARMOR_KIT_TO_MEGAMEK[unit.armorKit] ?? unit.armorKit)
        : undefined,
      unit.hasAntiMechTraining ||
        impliesAntiMek ||
        unit.bvOffense?.antiMek === true,
    ),
  };
}
