/**
 * Single owner for resolving effective conventional infantry construction,
 * portable projection, carrying weight, and BV facts from explicit editor state.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKInfantryFile.java:78-111,183-260,264-339,357-388`
 * - `ConvInfantry.java:106-125,283-291,551-585,1238-1328,1980-2105,2890-2893`
 * - `TestInfantry.java:550-553,565-674`
 * - `InfantryBVCalculator.java:58-318`
 */

import type { InfantryState } from '@/unit-editor/infantryState';

import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';

import {
  getInfantryKitDivisor,
  resolveInfantryProtection,
} from './infantryBVAdapter';
import {
  hasExplicitInfantryCatalogFacts,
  resolveEffectiveInfantryMotion,
  resolveEffectiveSpecializationMask,
  syncTrooperEquipmentRows,
  type EffectiveInfantryMotionResolution,
} from './infantryMotionFacts';
import { parseInfantryMount } from './infantryMounts';
import {
  hasTroopersAntiMekGear,
  infantryEditedEquipment,
  type InfantryEquipmentRow,
  type InfantryEquipmentSourceInput,
} from './infantrySourceMounts';
import { buildProtectionAndOffenseTags } from './infantrySourceTags';
import {
  isLegacyInfantryEditorState,
  type LegacyInfantryUpgradeInput,
  upgradeLegacyInfantryState,
} from './legacyInfantryUpgrade';
import {
  EDITOR_ARMOR_KIT_TO_MEGAMEK,
  mapSourceArmorKit,
  parseAugmentationTokens,
  sourceBeastMount,
} from './libraryMappingHelpers';
import { resolveInfantryArmorFlags } from './nativeArmorKits';
import { resolveInfantryOffenseSource } from './platoonComposition';

export {
  AMBIGUOUS_INFANTRY_MECHANIZED_REASON,
  hasExplicitInfantryCatalogFacts,
  isScubaMotionDeclaration,
  lookupDeclaredInfantryMotion,
  mapFieldGunAssignmentsFromInstallations,
  MISSING_INFANTRY_BEAST_REASON,
  resolveEffectiveInfantryMotion,
  resolveEffectiveSpecializationMask,
  syncMountedInstallationsAntiMek,
  syncMountedInstallationsArmorKit,
} from './infantryMotionFacts';

export interface EffectiveInfantryFacts {
  readonly motion: EffectiveInfantryMotionResolution;
  readonly specializations: number;
  readonly augmentations: readonly string[];
  readonly prostheticEnhancements: Readonly<Record<string, string>> | undefined;
  readonly prostheticEnhancementCounts:
    | Readonly<Record<string, number>>
    | undefined;
  readonly armorKit: string | undefined;
  readonly customArmorDamageDivisor: number;
  readonly customArmorName: string | undefined;
  readonly armorFlags: readonly string[];
  readonly effectiveArmorFlags: readonly string[];
  readonly damageDivisor: number;
  readonly hasAntiMekGear: boolean;
  readonly equipment: readonly InfantryEquipmentRow[];
  readonly fieldGuns:
    | ReadonlyArray<{ readonly id: string; readonly name: string }>
    | undefined;
  readonly techBase: 'INNER_SPHERE' | 'CLAN' | 'MIXED';
  readonly componentTechBases:
    | { readonly chassis: 'INNER_SPHERE' | 'CLAN' }
    | undefined;
  readonly disposableWeapon: string | undefined;
  readonly srmMunition: string | undefined;
  readonly protection: ReturnType<typeof resolveInfantryProtection>;
  readonly movement: ReturnType<typeof resolveInfantryOffenseSource>;
  readonly armorKitChanged: boolean;
  readonly damageDivisorOverridden: boolean;
}

/** The edited mounts when there are any, else the library source's equipment. */
export function buildEquipmentSource(
  state: Pick<InfantryEquipmentSourceInput, 'mountedInstallations'> & {
    readonly librarySource?: Pick<InfantryEquipmentSourceInput, 'equipment'>;
  },
): InfantryEquipmentSourceInput | undefined {
  if (state.mountedInstallations !== undefined) {
    return { mountedInstallations: state.mountedInstallations };
  }
  if (state.librarySource !== undefined) {
    return { equipment: state.librarySource.equipment };
  }
  return undefined;
}

function nonEmptyRecord<T>(
  record: Readonly<Record<string, T>> | undefined,
): Readonly<Record<string, T>> | undefined {
  if (!record || Object.keys(record).length === 0) return undefined;
  return { ...record };
}

export interface ResolveEffectiveInfantryFactsOptions {
  /** Derive protection purely from kit/custom/augmentations/mount without interpreting state.damageDivisor as a custom override. */
  readonly ignoreStateDivisor?: boolean;
  /** Honor an explicit state.damageDivisor override even when augmentations or beast mount also differ from librarySource. */
  readonly forceDivisorOverride?: boolean;
}

/**
 * Resolve every effective infantry fact from explicit editor state (falling
 * back to legacy `librarySource` only for fields absent on older states).
 */
export function resolveEffectiveInfantryFacts(
  rawState: LegacyInfantryUpgradeInput &
    Pick<
      InfantryState,
      | 'platoonComposition'
      | 'numberOfSquads'
      | 'primaryWeapon'
      | 'secondaryWeapon'
      | 'secondaryWeaponCount'
      | 'techBase'
      | 'techBaseMode'
      | 'chassisTechBase'
    >,
  rawOptions?: ResolveEffectiveInfantryFactsOptions,
): EffectiveInfantryFacts {
  let state = rawState;
  let options = rawOptions;
  if (isLegacyInfantryEditorState(rawState)) {
    const upgraded = upgradeLegacyInfantryState(rawState);
    state = upgraded.state;
    if (upgraded.ignoreStateDivisor && !rawOptions?.forceDivisorOverride) {
      options = { ...rawOptions, ignoreStateDivisor: true };
    }
  }

  const motion = resolveEffectiveInfantryMotion(state);
  const effectiveMotionType = motion.ok ? motion.motiveType : 'Leg';
  const motiveChanged = motion.ok ? motion.motiveChanged : false;

  const explicitFacts = hasExplicitInfantryCatalogFacts(state);
  const legacySource =
    state.mountedInstallations === undefined ? state.librarySource : undefined;

  const baseSpecMask =
    state.specializationMask ?? legacySource?.specializations ?? 0;
  const specializations = resolveEffectiveSpecializationMask(
    state.specialization,
    baseSpecMask,
    effectiveMotionType,
    motiveChanged,
  );

  const augmentations = state.isAugmented
    ? parseAugmentationTokens(state.augmentationType)
    : [];
  const baseProsthetics = state.isAugmented
    ? nonEmptyRecord<string>(
        state.prostheticEnhancements ?? legacySource?.prostheticEnhancements,
      )
    : undefined;
  const baseProstheticCounts = baseProsthetics
    ? nonEmptyRecord<number>(
        state.prostheticEnhancementCounts ??
          legacySource?.prostheticEnhancementCounts,
      )
    : undefined;

  const baseEquipment = infantryEditedEquipment(
    buildEquipmentSource(state),
    state.fieldGuns,
  );
  const trooperKitInRows = baseEquipment
    .filter((e) => e.location === 'TROOPERS')
    .map((e) => e.name ?? e.id)
    .find((name) => getInfantryKitDivisor(name) !== undefined);

  const hasExplicitArmorFields =
    state.mountedInstallations !== undefined ||
    state.armorKitName !== undefined ||
    state.customArmorDamageDivisor !== undefined ||
    state.customArmorName !== undefined ||
    state.armorFlags !== undefined;
  const baseKitName =
    state.armorKitName !== undefined
      ? state.armorKitName
      : hasExplicitArmorFields
        ? trooperKitInRows
        : typeof legacySource?.armorKit === 'string' && legacySource.armorKit
          ? legacySource.armorKit
          : trooperKitInRows;
  const baseCustomDivisor =
    state.customArmorDamageDivisor ??
    (hasExplicitArmorFields
      ? 1
      : (legacySource?.customArmorDamageDivisor ?? 1));
  const baseCustomName =
    state.customArmorName !== undefined
      ? state.customArmorName
      : hasExplicitArmorFields
        ? undefined
        : legacySource?.customArmorName;
  const baseFlags: readonly string[] =
    state.armorFlags !== undefined
      ? state.armorFlags
      : hasExplicitArmorFields
        ? []
        : (legacySource?.armorFlags ?? []);

  const baselineArmorKitEnum = mapSourceArmorKit({
    armorKit: baseKitName,
    customArmorDamageDivisor: baseCustomDivisor,
    customArmorName: baseCustomName,
    armorFlags: [...baseFlags],
    equipment: baseEquipment,
  });
  const hasActiveCustomDivisor =
    baseKitName === undefined &&
    baseCustomDivisor !== 1 &&
    state.armorKit !== InfantryArmorKit.NONE;
  const armorKitChanged =
    !hasActiveCustomDivisor && state.armorKit !== baselineArmorKitEnum;

  const wantAntiMekGear =
    state.hasAntiMechTraining ||
    state.specialization === InfantrySpecialization.ANTI_MECH ||
    (!explicitFacts && hasTroopersAntiMekGear(baseEquipment));

  let effectiveKitName = armorKitChanged
    ? EDITOR_ARMOR_KIT_TO_MEGAMEK[state.armorKit]
    : baseKitName;
  let effectiveCustomDivisor = armorKitChanged ? 1 : baseCustomDivisor;
  const effectiveCustomName = armorKitChanged ? undefined : baseCustomName;
  let effectiveFlags: string[] = armorKitChanged
    ? []
    : baseFlags.map((flag) => flag.toLowerCase());

  let equipment = syncTrooperEquipmentRows(baseEquipment, {
    replaceArmorKit: armorKitChanged,
    nextArmorKitName: effectiveKitName,
    wantAntiMekGear,
  });

  const squadCount = state.platoonComposition?.squads ?? state.numberOfSquads;
  const makeTags = () =>
    buildProtectionAndOffenseTags(
      {
        motionType: effectiveMotionType,
        primaryWeapon: state.primaryWeapon,
        secondaryWeapon: state.secondaryWeapon,
        secondaryWeaponCount: state.secondaryWeaponCount,
        squadCount,
        specializationMask: specializations,
        augmentations,
        prostheticEnhancements: baseProsthetics,
        prostheticEnhancementCounts: baseProstheticCounts,
        armorKitName: effectiveKitName,
        customArmorDamageDivisor: effectiveCustomDivisor,
        customArmorName: effectiveCustomName,
        armorFlags: effectiveFlags,
        equipment,
      },
      'editor',
    );

  let tags = makeTags();
  let protection = resolveInfantryProtection(tags);

  const sourceAugs = state.librarySource?.augmentations ?? [];
  const augmentationChanged =
    state.librarySource !== undefined &&
    (augmentations.length !== sourceAugs.length ||
      augmentations.some((token, i) => token !== sourceAugs[i]));
  const sourceBeast =
    state.librarySource !== undefined
      ? sourceBeastMount(
          state.librarySource.beastMount,
          state.librarySource.motiveType,
        )
      : undefined;
  const effectiveBeast = motion.ok ? motion.beastMount : undefined;
  const beastDivisorChanged =
    state.librarySource !== undefined && effectiveBeast !== sourceBeast;
  const explicitDivisorDiffers =
    !options?.ignoreStateDivisor &&
    Number.isFinite(state.damageDivisor) &&
    state.damageDivisor > 0 &&
    Math.abs(state.damageDivisor - protection.damageDivisor) > 1e-9;
  const shouldOverrideDivisor =
    explicitDivisorDiffers &&
    !armorKitChanged &&
    (options?.forceDivisorOverride === true ||
      (!beastDivisorChanged && !augmentationChanged));
  let damageDivisorOverridden = false;

  if (shouldOverrideDivisor) {
    const mountDivisor = effectiveMotionType.startsWith('Beast:')
      ? (parseInfantryMount(effectiveMotionType)?.damageDivisor ?? 1)
      : 1;
    const dermalBonus = augmentations.includes('dermal_armor') ? 1 : 0;
    const desiredCustom = state.damageDivisor / mountDivisor - dermalBonus;
    if (Number.isFinite(desiredCustom) && desiredCustom > 0) {
      effectiveFlags = [
        ...new Set<string>([
          ...effectiveFlags,
          ...resolveInfantryArmorFlags(effectiveKitName),
        ]),
      ];
      effectiveKitName = undefined;
      effectiveCustomDivisor = desiredCustom;
      equipment = syncTrooperEquipmentRows(equipment, {
        replaceArmorKit: true,
        nextArmorKitName: undefined,
        wantAntiMekGear,
      });
      tags = makeTags();
      protection = resolveInfantryProtection(tags);
      damageDivisorOverridden = true;
    }
  }

  if (armorKitChanged) {
    effectiveFlags = [...resolveInfantryArmorFlags(effectiveKitName)];
  }

  let cachedMovement:
    | ReturnType<typeof resolveInfantryOffenseSource>
    | undefined;
  const getMovement = () =>
    (cachedMovement ??= resolveInfantryOffenseSource(
      tags,
      protection.isArmorEncumbering,
    ));
  const fieldGunRows = equipment.filter((m) => m.location === 'FIELD_GUNS');

  return {
    motion,
    specializations,
    augmentations,
    prostheticEnhancements: baseProsthetics,
    prostheticEnhancementCounts: baseProstheticCounts,
    armorKit: effectiveKitName,
    customArmorDamageDivisor: effectiveCustomDivisor,
    customArmorName: effectiveCustomName,
    armorFlags: effectiveFlags,
    effectiveArmorFlags: resolveInfantryArmorFlags(
      effectiveKitName,
      effectiveFlags,
    ),
    damageDivisor: damageDivisorOverridden
      ? state.damageDivisor
      : protection.damageDivisor,
    hasAntiMekGear: hasTroopersAntiMekGear(equipment),
    equipment,
    fieldGuns:
      fieldGunRows.length > 0
        ? fieldGunRows.map(({ id, name }) => ({ id, name: name ?? id }))
        : undefined,
    techBase:
      state.techBaseMode === TechBaseMode.MIXED
        ? 'MIXED'
        : state.techBase === TechBase.CLAN
          ? 'CLAN'
          : 'INNER_SPHERE',
    componentTechBases:
      state.techBaseMode === TechBaseMode.MIXED &&
      state.chassisTechBase !== undefined
        ? {
            chassis:
              state.chassisTechBase === TechBase.CLAN ? 'CLAN' : 'INNER_SPHERE',
          }
        : undefined,
    disposableWeapon:
      state.disposableWeapon ??
      (hasExplicitArmorFields ? undefined : legacySource?.disposableWeapon),
    srmMunition:
      state.srmMunition ??
      (hasExplicitArmorFields ? undefined : legacySource?.srmMunition),
    protection,
    get movement() {
      return getMovement();
    },
    armorKitChanged,
    damageDivisorOverridden,
  };
}
