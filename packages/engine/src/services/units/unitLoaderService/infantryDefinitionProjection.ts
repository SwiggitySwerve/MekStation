import type { IPlatoonComposition } from '@/types/unit/InfantryInterfaces';
import type { IInfantry } from '@/types/unit/PersonnelInterfaces';
import type { InfantryState } from '@/unit-editor/infantryState';

import { resolveEffectiveInfantryFacts } from '@/utils/construction/infantry/infantryEffectiveFacts';
import { hasExplicitInfantryCatalogFacts } from '@/utils/construction/infantry/infantryMotionFacts';
import { totalTroopers } from '@/utils/construction/infantry/platoonComposition';

type InfantryProjectionInput = Pick<
  IInfantry,
  | 'squadSize'
  | 'numberOfSquads'
  | 'motionType'
  | 'beastMount'
  | 'primaryWeapon'
  | 'primaryWeaponId'
  | 'secondaryWeapon'
  | 'secondaryWeaponId'
  | 'secondaryWeaponCount'
  | 'damageDivisor'
> & {
  readonly platoonComposition: IPlatoonComposition;
  readonly motiveType: string;
  readonly armorKit: string;
};

function projectPlatoon(value: InfantryProjectionInput | InfantryState) {
  const basePlatoon = {
    squadSize: value.squadSize,
    squadCount: value.numberOfSquads,
    totalTroopers: totalTroopers(value.platoonComposition),
  };
  const basePrimaryWeapon = {
    id: value.primaryWeaponId ?? value.primaryWeapon,
    name: value.primaryWeapon,
  };
  const baseSecondaryWeapon =
    value.secondaryWeapon && value.secondaryWeaponCount > 0
      ? {
          id: value.secondaryWeaponId ?? value.secondaryWeapon,
          name: value.secondaryWeapon,
          count: value.secondaryWeaponCount,
        }
      : undefined;

  return {
    platoon: basePlatoon,
    primaryWeapon: basePrimaryWeapon,
    secondaryWeapon: baseSecondaryWeapon,
  };
}

/** Preserve the native declaration when importing an infantry document. */
export function projectInfantryDefinition(
  value: InfantryProjectionInput,
): Record<string, unknown> {
  return {
    ...projectPlatoon(value),
    motionType: value.motionType.toUpperCase(),
    motiveType: value.motiveType,
    ...(value.beastMount !== undefined ? { beastMount: value.beastMount } : {}),
    armorKit: value.armorKit,
    damageDivisor: value.damageDivisor,
  };
}

/** The editor's effective motion includes specific declarations such as SCUBA. */
export function projectInfantryEditorDefinition(
  editor: InfantryState,
): Record<string, unknown> {
  const effective = resolveEffectiveInfantryFacts(editor);
  if (!effective.motion.ok) {
    throw new Error(effective.motion.reason);
  }
  const hasExplicit = hasExplicitInfantryCatalogFacts(editor);
  const common = {
    techBase: effective.techBase,
    componentTechBases: effective.componentTechBases,
    ...projectPlatoon(editor),
    motionType: effective.motion.contractMotionType,
    motiveType: effective.motion.motiveType,
    beastMount: effective.motion.beastMount,
    armorKit: effective.armorKit,
  };

  if (!hasExplicit) {
    return {
      ...common,
      damageDivisor: editor.damageDivisor,
      ...(effective.specializations > 0
        ? { specializations: effective.specializations }
        : {}),
      ...(effective.augmentations.length > 0
        ? { augmentations: [...effective.augmentations] }
        : {}),
      ...(effective.armorFlags.length > 0
        ? { armorFlags: [...effective.armorFlags] }
        : {}),
      ...(effective.effectiveArmorFlags.length > 0
        ? { effectiveArmorFlags: [...effective.effectiveArmorFlags] }
        : {}),
      ...(effective.customArmorDamageDivisor !== 1
        ? { customArmorDamageDivisor: effective.customArmorDamageDivisor }
        : {}),
      ...(effective.customArmorName !== undefined
        ? { customArmorName: effective.customArmorName }
        : {}),
      ...(effective.equipment.length > 0
        ? {
            equipment: [...effective.equipment],
            fieldGuns: effective.fieldGuns,
          }
        : {}),
    };
  }

  return {
    ...common,
    damageDivisor: effective.damageDivisor,
    customArmorDamageDivisor: effective.customArmorDamageDivisor,
    customArmorName: effective.customArmorName,
    armorFlags: [...effective.armorFlags],
    effectiveArmorFlags: [...effective.effectiveArmorFlags],
    specializations: effective.specializations,
    augmentations: [...effective.augmentations],
    prostheticEnhancements: effective.prostheticEnhancements,
    prostheticEnhancementCounts: effective.prostheticEnhancementCounts,
    disposableWeapon: effective.disposableWeapon,
    srmMunition: effective.srmMunition,
    equipment: [...effective.equipment],
    fieldGuns: effective.fieldGuns,
  };
}
