/**
 * Conventional Infantry BLK exporter.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:784-785,852-856,981-1041,1167-1247`
 * - `BLKInfantryFile.java:78-116,181-260,264-339,357-388`
 * - `ConvInfantry.java:102-125,1238-1328,1980-2105,2200-2209,2886-2893`
 * - `EntityMovementMode.java:256-305` (`Leg` for foot, concrete hull modes, `Beast:...`)
 */

import type { IInfantry } from '@/types/unit/PersonnelInterfaces';
import type { InfantryState } from '@/unit-editor/infantryState';

import {
  ALL_PROSTHETIC_SLOTS,
  INFANTRY_ARMOR_FLAG_TAGS,
  PROSTHETIC_DAMAGE_SLOTS,
} from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import { fieldGunAmmoLines } from '@/utils/construction/infantry/fieldGuns';
import { resolveInfantryProtection } from '@/utils/construction/infantry/infantryBVAdapter';
import { parseInfantryProstheticEnhancements } from '@/utils/construction/infantry/infantryBVFactors';
import { resolveEffectiveInfantryFacts } from '@/utils/construction/infantry/infantryEffectiveFacts';
import {
  hasExplicitInfantryCatalogFacts,
  resolveEffectiveInfantryMotion,
  resolveEffectiveSpecializationMask,
} from '@/utils/construction/infantry/infantryMotionFacts';
import {
  hasTroopersAntiMekGear,
  infantryEditedEquipment,
  isAntiMekGearName,
} from '@/utils/construction/infantry/infantrySourceMounts';
import {
  EDITOR_ARMOR_KIT_TO_MEGAMEK,
  parseAugmentationTokens,
} from '@/utils/construction/infantry/libraryMappingHelpers';
import {
  getInfantryKitDivisor,
  resolveInfantryArmorFlags,
} from '@/utils/construction/infantry/nativeArmorKits';

import type { IBlkExportResult } from './BlkExportServiceCore.types';

import {
  extractBlkIdentity,
  validateBlkLine,
  writeBlkCommonHeader,
} from './BlkExportCommon';
import {
  divisorOffsets,
  isNonUnitDivisor,
  resolveNativeHandlerFacts,
  validateLines,
  type ResolvedInfantryBlkFacts,
} from './BlkExportInfantry.native';
import { tag } from './BlkExportServiceCore.writers';
import {
  exportedInfantryWeaponName,
  exportedItemName,
} from './exportedItemName';

export type ExportableInfantryUnit = InfantryState | IInfantry;

const ARMOR_FLAG_SET: ReadonlySet<string> = new Set(INFANTRY_ARMOR_FLAG_TAGS);
const PROSTHETIC_SLOT_SET: ReadonlySet<string> = new Set(ALL_PROSTHETIC_SLOTS);
const PROSTHETIC_COUNT_SET: ReadonlySet<string> = new Set(
  PROSTHETIC_DAMAGE_SLOTS,
);

function validateProsthetics(
  enhancements: Readonly<Record<string, string>>,
  counts: Readonly<Record<string, number>> | undefined,
  errors: string[],
) {
  const tags: Record<string, string> = {};
  for (const [key, value] of Object.entries(enhancements)) {
    if (!PROSTHETIC_SLOT_SET.has(key)) {
      errors.push(`Unsupported infantry prosthetic enhancement slot: ${key}`);
      continue;
    }
    if (typeof value !== 'string') {
      errors.push('Invalid infantry enhancement value');
      continue;
    }
    validateBlkLine(key, 'Infantry enhancement tag', errors);
    validateBlkLine(value, 'Infantry enhancement', errors);
    tags[key] = value;
    const count = counts?.[key];
    if (count !== undefined && PROSTHETIC_COUNT_SET.has(key))
      tags[`${key}Count`] = String(count);
  }
  if (errors.length > 0) return {};
  const parsed = parseInfantryProstheticEnhancements(tags);
  return Object.keys(parsed.prostheticEnhancements).length > 0 ? parsed : {};
}

function resolveCatalogEditorFacts(
  unit: InfantryState,
  errors: string[],
): ResolvedInfantryBlkFacts {
  const effective = resolveEffectiveInfantryFacts(unit);
  const motionStr = effective.motion.ok
    ? effective.motion.motiveType
    : (errors.push(effective.motion.reason), 'Leg');

  // Legacy `<antimek>4</antimek>` only when anti-Mek training is active without an
  // explicit `AntiMekGear` mount (`BLKFile.java:1039-1041`, `BLKInfantryFile.java:248-260`).
  const emitAntiMekTag =
    effective.hasAntiMekGear &&
    !hasTroopersAntiMekGear(
      unit.mountedInstallations ?? unit.librarySource?.equipment,
    );

  const fieldGuns: string[] = [];
  const troopers: string[] = [];
  for (const mount of effective.equipment) {
    const name = mount.name ?? mount.id;
    validateBlkLine(name, 'Infantry equipment', errors);
    if (mount.location === 'FIELD_GUNS')
      fieldGuns.push(exportedItemName(mount.id, name));
    else if (
      mount.location === 'TROOPERS' &&
      !(emitAntiMekTag && isAntiMekGearName(name))
    )
      troopers.push(name);
  }
  fieldGuns.push(...fieldGunAmmoLines(unit.fieldGuns));
  if (
    effective.armorKit &&
    !troopers.some((l) => getInfantryKitDivisor(l) !== undefined)
  ) {
    validateBlkLine(effective.armorKit, 'Infantry armor kit', errors);
    troopers.push(effective.armorKit);
  }

  const armorFlags = new Set<string>();
  for (const flag of effective.armorFlags) {
    const lower = flag.toLowerCase();
    if (!ARMOR_FLAG_SET.has(lower))
      errors.push(`Unsupported infantry armor flag: ${flag}`);
    else armorFlags.add(lower);
  }
  for (const flag of effective.effectiveArmorFlags)
    armorFlags.add(flag.toLowerCase());

  return {
    motionStr,
    customArmorName: effective.customArmorName,
    customDivisor: isNonUnitDivisor(effective.customArmorDamageDivisor)
      ? effective.customArmorDamageDivisor
      : undefined,
    armorFlags,
    specializationMask: effective.specializations,
    emitAntiMekTag,
    augmentations: effective.augmentations,
    ...(effective.prostheticEnhancements
      ? validateProsthetics(
          effective.prostheticEnhancements,
          effective.prostheticEnhancementCounts,
          errors,
        )
      : {}),
    disposableWeapon: effective.disposableWeapon,
    srmMunition: effective.srmMunition,
    fieldGuns,
    troopers,
  };
}

function resolveFreshDraftFacts(
  unit: InfantryState,
  errors: string[],
): ResolvedInfantryBlkFacts {
  const motion = resolveEffectiveInfantryMotion(unit);
  const motionStr = motion.ok
    ? motion.motiveType
    : (errors.push(motion.reason), 'Leg');
  const fieldGuns = validateLines(
    [
      ...infantryEditedEquipment(undefined, unit.fieldGuns)
        .filter((m) => m.location === 'FIELD_GUNS')
        .map((m) => exportedItemName(m.id, m.name ?? m.id)),
      ...fieldGunAmmoLines(unit.fieldGuns),
    ],
    'Infantry field gun equipment',
    errors,
  );
  const augmentations = unit.isAugmented
    ? parseAugmentationTokens(unit.augmentationType)
    : [];
  const { mount, dermal } = divisorOffsets(motionStr, augmentations);
  const deriveCustom = (raw: number): number | undefined => {
    const desired = raw / mount - dermal;
    if (!Number.isFinite(desired) || desired <= 0) {
      errors.push(`Invalid infantry damage divisor: ${raw}`);
      return undefined;
    }
    return isNonUnitDivisor(desired) ? desired : undefined;
  };

  let armorKitTag: string | undefined;
  let customDivisor: number | undefined;
  const armorFlags = new Set<string>();
  if (unit.armorKit !== InfantryArmorKit.NONE) {
    const megamekKit = EDITOR_ARMOR_KIT_TO_MEGAMEK[unit.armorKit];
    if (!megamekKit)
      errors.push(`Unsupported infantry armor kit: ${unit.armorKit}`);
    else {
      const protection = resolveInfantryProtection({
        armorKit: megamekKit,
        motion_type: motionStr,
        augmentation: [...augmentations],
      });
      for (const flag of resolveInfantryArmorFlags(megamekKit))
        armorFlags.add(flag);
      // The editor gave the ablative kit 1.5 until December 2026; the kit has 1.
      const oldAblative =
        unit.armorKit === InfantryArmorKit.ABLATIVE &&
        unit.damageDivisor === 1.5 * mount;
      if (
        !oldAblative &&
        isNonUnitDivisor(unit.damageDivisor) &&
        unit.damageDivisor > 0 &&
        Math.abs(unit.damageDivisor - protection.damageDivisor) > 1e-9
      )
        customDivisor = deriveCustom(unit.damageDivisor);
      else armorKitTag = megamekKit;
    }
  } else if (
    unit.damageDivisor !== undefined &&
    isNonUnitDivisor(unit.damageDivisor) &&
    Math.abs(unit.damageDivisor - (1 + dermal) * mount) > 1e-9
  ) {
    customDivisor = deriveCustom(unit.damageDivisor);
  }

  return {
    motionStr,
    armorKitTag,
    customDivisor,
    armorFlags,
    specializationMask: resolveEffectiveSpecializationMask(
      unit.specialization,
      0,
      motionStr,
      motion.ok ? motion.motiveChanged : false,
    ),
    emitAntiMekTag:
      unit.hasAntiMechTraining ||
      unit.specialization === InfantrySpecialization.ANTI_MECH,
    augmentations,
    fieldGuns,
    troopers: [],
  };
}

export function exportInfantryUnit(
  unit: ExportableInfantryUnit,
): IBlkExportResult {
  const errors: string[] = [];
  const lines: string[] = [];
  try {
    const identity = extractBlkIdentity(unit);
    const facts =
      'infantryMotive' in unit
        ? hasExplicitInfantryCatalogFacts(unit)
          ? resolveCatalogEditorFacts(unit, errors)
          : resolveFreshDraftFacts(unit, errors)
        : resolveNativeHandlerFacts(unit, errors);

    const primaryWeapon = exportedInfantryWeaponName(
      unit.primaryWeapon,
      unit.primaryWeaponId,
    );
    const secondaryWeapon =
      unit.secondaryWeapon &&
      exportedInfantryWeaponName(unit.secondaryWeapon, unit.secondaryWeaponId);
    for (const [value, label] of [
      [primaryWeapon, 'Infantry Primary weapon'],
      [secondaryWeapon, 'Infantry Secondary weapon'],
      [facts.disposableWeapon, 'Infantry disposable weapon'],
      [facts.srmMunition, 'Infantry SRM munition'],
      [facts.customArmorName, 'Infantry armor name'],
    ] as const) {
      if (value) validateBlkLine(value, label, errors);
    }
    validateLines(facts.augmentations, 'Infantry augmentation', errors);
    if (errors.length > 0) return { success: false, errors };

    writeBlkCommonHeader(lines, 'Infantry', identity, { includeRole: false });
    lines.push(
      tag('squad_size', unit.squadSize.toString()),
      tag('squadn', unit.numberOfSquads.toString()),
      tag('motion_type', facts.motionStr),
      '',
    );
    if (primaryWeapon) lines.push(tag('Primary', primaryWeapon));
    if (secondaryWeapon && unit.secondaryWeaponCount > 0) {
      lines.push(
        tag('Secondary', secondaryWeapon),
        tag('secondn', unit.secondaryWeaponCount.toString()),
      );
    }
    if (facts.disposableWeapon)
      lines.push(tag('disposableWeapon', facts.disposableWeapon));
    if (facts.srmMunition) lines.push(tag('srmMunition', facts.srmMunition));
    lines.push('');

    if (facts.armorKitTag) lines.push(tag('armorKit', facts.armorKitTag));
    if (facts.customArmorName)
      lines.push(tag('armor_name', facts.customArmorName));
    if (facts.customDivisor !== undefined)
      lines.push(tag('armordivisor', String(facts.customDivisor)));
    for (const flag of INFANTRY_ARMOR_FLAG_TAGS) {
      if (facts.armorFlags.has(flag)) lines.push(tag(flag, 'true'));
    }
    if (facts.specializationMask > 0)
      lines.push(tag('specialization', facts.specializationMask.toString()));
    if (facts.emitAntiMekTag) lines.push(tag('antimek', '4'));
    if (facts.augmentations.length > 0)
      lines.push(tag('augmentation', facts.augmentations.join('\n')));

    // Prosthetic enhancements (BLKFile.java:1226-1246): regular slots write Count;
    // extraneous pairs always provide 2 items with no Count tag.
    if (facts.prostheticEnhancements) {
      for (const slot of ALL_PROSTHETIC_SLOTS) {
        const value = facts.prostheticEnhancements[slot];
        if (!value) continue;
        lines.push(tag(slot, value));
        const count = PROSTHETIC_COUNT_SET.has(slot)
          ? facts.prostheticEnhancementCounts?.[slot]
          : undefined;
        if (count !== undefined && count > 0)
          lines.push(tag(`${slot}Count`, String(count)));
      }
    }
    lines.push('');
    if (facts.fieldGuns.length > 0)
      lines.push(tag('Field Guns Equipment', facts.fieldGuns.join('\n')), '');
    if (facts.troopers.length > 0)
      lines.push(tag('Troopers Equipment', facts.troopers.join('\n')), '');

    return { success: true, content: lines.join('\n'), errors };
  } catch (e) {
    errors.push(`Infantry export error: ${e}`);
    return { success: false, errors };
  }
}
