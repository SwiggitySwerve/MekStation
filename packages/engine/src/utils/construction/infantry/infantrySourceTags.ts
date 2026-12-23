import {
  ALL_PROSTHETIC_SLOTS,
  INFANTRY_ARMOR_FLAG_TAGS,
} from '@/types/unit/InfantryInterfaces';

import type { InfantryEquipmentRow } from './infantrySourceMounts';

const armorFlagNames: ReadonlySet<string> = new Set(INFANTRY_ARMOR_FLAG_TAGS);
const prostheticSlots: ReadonlySet<string> = new Set(ALL_PROSTHETIC_SLOTS);

interface IInfantryDeclarations {
  readonly armorFlags?: readonly string[];
  readonly prostheticEnhancements?: Readonly<Record<string, string>>;
  readonly prostheticEnhancementCounts?: Readonly<Record<string, number>>;
}

/** These names become BLK keys. Never let a slot replace another input. */
export function assertInfantryDeclarationKeys(
  fields: IInfantryDeclarations,
): void {
  for (const flag of fields.armorFlags ?? []) {
    if (!armorFlagNames.has(flag.toLowerCase()))
      throw new TypeError(`Unknown infantry armor flag: ${flag}`);
  }
  for (const values of [
    fields.prostheticEnhancements,
    fields.prostheticEnhancementCounts,
  ]) {
    for (const slot of Object.keys(values ?? {})) {
      if (!prostheticSlots.has(slot))
        throw new TypeError(`Unknown infantry prosthetic slot: ${slot}`);
    }
  }
}

/**
 * Construction and BV consume the same native fields. Preserve the sparse
 * catalog form and the editor's explicit zero count when nothing is assigned.
 * BLKInfantryFile.java:78-111,183-260,264-339 at MegaMek 48fcb2f64.
 */
export function buildProtectionAndOffenseTags(
  input: IInfantryDeclarations & {
    readonly motionType: string;
    readonly primaryWeapon: string;
    readonly secondaryWeapon: string | undefined;
    readonly secondaryWeaponCount: number;
    readonly squadCount: number;
    readonly specializationMask: number;
    readonly augmentations: readonly string[];
    readonly armorKitName: string | undefined;
    readonly customArmorDamageDivisor: number;
    readonly customArmorName: string | undefined;
    readonly equipment: readonly InfantryEquipmentRow[];
  },
  origin: 'catalog' | 'editor',
): Record<string, string | string[]> {
  assertInfantryDeclarationKeys(input);
  const troopers = input.equipment
    .filter((e) => e.location === 'TROOPERS')
    .map((e) => e.name ?? e.id);
  const tags: Record<string, string | string[]> = {
    motion_type: input.motionType,
    Primary: input.primaryWeapon,
    squadn: String(input.squadCount),
    armordivisor: String(input.customArmorDamageDivisor),
    specialization: String(input.specializationMask),
    augmentation: [...input.augmentations],
    ...(troopers.length || origin === 'editor'
      ? { 'Troopers Equipment': troopers }
      : {}),
    'Field Guns Equipment': input.equipment
      .filter((e) => e.location === 'FIELD_GUNS')
      .map((e) => e.name ?? e.id),
  };
  if (
    input.secondaryWeapon &&
    (origin === 'catalog' || input.secondaryWeaponCount > 0)
  ) {
    tags.Secondary = input.secondaryWeapon;
    tags.secondn = String(input.secondaryWeaponCount);
  } else if (origin === 'editor') {
    tags.secondn = '0';
  }
  for (const [key, value] of Object.entries(
    input.prostheticEnhancements ?? {},
  )) {
    tags[key] = value;
  }
  for (const [key, value] of Object.entries(
    input.prostheticEnhancementCounts ?? {},
  )) {
    tags[`${key}Count`] = String(value);
  }
  for (const flag of input.armorFlags ?? []) tags[flag.toLowerCase()] = '';
  if (input.armorKitName) tags.armorKit = input.armorKitName;
  if (input.customArmorName) tags.armor_name = input.customArmorName;
  return tags;
}
