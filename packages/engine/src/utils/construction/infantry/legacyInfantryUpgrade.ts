/**
 * Single owner for projecting canonical infantry catalog facts and upgrading
 * pre-Phase-2 (`mountedInstallations === undefined`) saved portable/draft
 * editor states without losing native kits, equipment, specialization masks,
 * AntiMekGear, beast mounts, non-catalog field weapons, or deliberate edits.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`goalPins.megamek`):
 * - `BLKInfantryFile.java:93-111,183-260,264-339,357-388`
 * - `ConvInfantry.java:106-125,1230-1234,1297-1334,1980-2105,2066-2068`
 * - `MiscType.java:2716-2734` (`F_ARMOR_KIT` trooper mounts)
 */

import type { IUnitContract } from '@/types/contracts';
import type { InfantryState } from '@/unit-editor/infantryState';

import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';

import { getInfantryKitDivisor } from './infantryBVAdapter';
import {
  mapFieldGunAssignmentsFromInstallations,
  resolveEffectiveInfantryMotion,
  resolveEffectiveSpecializationMask,
  syncMountedInstallationsAntiMek,
  syncMountedInstallationsArmorKit,
} from './infantryMotionFacts';
import {
  hasTroopersAntiMekGear,
  mapInfantryMountedInstallations,
  type IInfantryMountedInstallation,
} from './infantrySourceMounts';
import { reattachFieldGunIdentities } from './legacyInfantryGuns';
import {
  EDITOR_ARMOR_KIT_TO_MEGAMEK,
  type IInfantryArmorSource,
  mapSourceArmorKit,
  mapSourceSpecialization,
  sourceBeastMount,
} from './libraryMappingHelpers';
import { resolveInfantryArmorFlags } from './nativeArmorKits';

const PHASE2_KEYS = [
  'motiveDeclaration',
  'specializationMask',
  'armorKitName',
  'customArmorDamageDivisor',
  'customArmorName',
  'armorFlags',
  'prostheticEnhancements',
  'prostheticEnhancementCounts',
  'disposableWeapon',
  'srmMunition',
  'manualMPOverride',
  'beastMount',
] as const;

export type ExplicitInfantryCatalogFacts = Pick<
  InfantryState,
  | 'motiveDeclaration'
  | 'armorKitName'
  | 'customArmorName'
  | 'prostheticEnhancements'
  | 'prostheticEnhancementCounts'
  | 'disposableWeapon'
  | 'srmMunition'
> & {
  readonly mountedInstallations: IInfantryMountedInstallation[];
  readonly specializationMask: number;
  readonly customArmorDamageDivisor: number;
  readonly armorFlags: string[];
};

export interface ILegacyInfantryEdits extends IInfantryArmorSource {
  readonly specializations?: number;
}

export type LegacyInfantryUpgradeInput = Pick<
  InfantryState,
  | 'librarySource'
  | 'mountedInstallations'
  | (typeof PHASE2_KEYS)[number]
  | 'umuMP'
  | 'motionType'
  | 'infantryMotive'
  | 'armorKit'
  | 'damageDivisor'
  | 'specialization'
  | 'hasAntiMechTraining'
  | 'isAugmented'
  | 'augmentationType'
  | 'fieldGuns'
>;

export interface LegacyInfantryUpgradeResult<
  T extends LegacyInfantryUpgradeInput,
> {
  readonly state: T & {
    readonly mountedInstallations: IInfantryMountedInstallation[];
  };
  readonly ignoreStateDivisor: boolean;
}

const copyNonEmpty = <T>(
  record: Readonly<Record<string, T>> | undefined,
): Readonly<Record<string, T>> | undefined =>
  record && Object.keys(record).length > 0 ? { ...record } : undefined;

const hasTrooperArmorKitRow = (
  equipment: ILegacyInfantryEdits['equipment'],
): boolean =>
  (equipment ?? []).some(
    (row) =>
      row.location === 'TROOPERS' &&
      getInfantryKitDivisor(row.name ?? row.id) !== undefined,
  );

export function explicitCatalogFactsFromDefinition(
  definition: IUnitContract,
): ExplicitInfantryCatalogFacts {
  const mountedInstallations = mapInfantryMountedInstallations(
    definition.equipment,
  );
  const beastMount = sourceBeastMount(
    definition.beastMount,
    definition.motiveType,
  );
  const trooperKit = mountedInstallations.find(
    (m) => m.location === 'TROOPERS' && getInfantryKitDivisor(m.name) != null,
  )?.name;
  const armorKitName =
    typeof definition.armorKit === 'string' &&
    getInfantryKitDivisor(definition.armorKit) != null
      ? definition.armorKit
      : trooperKit;
  const prostheticEnhancements = copyNonEmpty<string>(
    definition.prostheticEnhancements,
  );
  return {
    mountedInstallations,
    motiveDeclaration: beastMount ? undefined : definition.motiveType,
    specializationMask: definition.specializations ?? 0,
    armorKitName,
    customArmorDamageDivisor: definition.customArmorDamageDivisor ?? 1,
    customArmorName: definition.customArmorName,
    armorFlags: definition.armorFlags ? [...definition.armorFlags] : [],
    prostheticEnhancements,
    prostheticEnhancementCounts: prostheticEnhancements
      ? copyNonEmpty(definition.prostheticEnhancementCounts)
      : undefined,
    disposableWeapon: definition.disposableWeapon,
    srmMunition: definition.srmMunition,
  };
}

export function isLegacyInfantryEditorState(state: {
  readonly mountedInstallations?: readonly IInfantryMountedInstallation[];
  readonly librarySource?: IUnitContract;
}): boolean {
  return (
    state.mountedInstallations === undefined &&
    state.librarySource !== undefined
  );
}

function isTopLevelArmorCleared(
  source: IUnitContract,
  baselineEnum: InfantryArmorKit,
  contract: ILegacyInfantryEdits | undefined,
): boolean {
  if (!contract) return false;
  const sourceKit =
    typeof source.armorKit === 'string' &&
    source.armorKit !== InfantryArmorKit.NONE
      ? source.armorKit || undefined
      : undefined;
  if (
    (contract.armorKit === InfantryArmorKit.NONE &&
      source.armorKit !== InfantryArmorKit.NONE) ||
    (sourceKit !== undefined && !contract.armorKit)
  )
    return true;
  const sourceHasRow = hasTrooperArmorKitRow(source.equipment);
  if (
    sourceHasRow &&
    contract.equipment &&
    !hasTrooperArmorKitRow(contract.equipment)
  )
    return true;
  return (
    !sourceKit &&
    !sourceHasRow &&
    baselineEnum !== InfantryArmorKit.NONE &&
    !contract.armorFlags?.length &&
    (contract.customArmorDamageDivisor ?? 1) === 1 &&
    !contract.customArmorName
  );
}

const isDivisorClearedToUnarmored = (
  source: IUnitContract,
  editorDivisor: number,
): boolean =>
  Math.abs((source.damageDivisor ?? 1) - 1) > 1e-9 &&
  Math.abs(editorDivisor - 1) <= 1e-9;

type LegacyInfantryLoadInput = Omit<
  LegacyInfantryUpgradeInput,
  | 'mountedInstallations'
  | 'armorKit'
  | 'damageDivisor'
  | 'isAugmented'
  | 'augmentationType'
>;

/** Transport callers can supply just the facts that affect the load. */
export function upgradeLegacyInfantryLoad(
  state: LegacyInfantryLoadInput,
  contract?: ILegacyInfantryEdits,
): {
  readonly source: IUnitContract;
  readonly sourceFacts: ExplicitInfantryCatalogFacts;
  readonly load: Pick<
    InfantryState,
    | 'beastMount'
    | 'motiveDeclaration'
    | 'specialization'
    | 'hasAntiMechTraining'
    | 'fieldGuns'
  > & {
    readonly mountedInstallations: IInfantryMountedInstallation[];
    readonly specializationMask: number;
  };
} {
  const source = state.librarySource;
  if (!source)
    throw new TypeError('upgradeLegacyInfantryState requires librarySource');
  const sourceFacts = explicitCatalogFactsFromDefinition(source);
  const hasAnyPhase2 = PHASE2_KEYS.some((key) => state[key] !== undefined);
  const beastMount =
    state.beastMount === undefined && state.motionType === SquadMotionType.BEAST
      ? sourceBeastMount(source.beastMount, source.motiveType)
      : state.beastMount;
  const motion = resolveEffectiveInfantryMotion({
    motionType: state.motionType,
    infantryMotive: state.infantryMotive,
    beastMount,
    umuMP: state.umuMP,
    motiveDeclaration: state.motiveDeclaration ?? sourceFacts.motiveDeclaration,
    librarySource: source,
  });
  const motiveDeclaration =
    state.motiveDeclaration ??
    (motion.ok
      ? motion.beastMount
        ? undefined
        : motion.motiveType
      : sourceFacts.motiveDeclaration);

  let specialization = state.specialization;
  let specializationMask = state.specializationMask;
  if (specializationMask === undefined) {
    const clearedSpec =
      (source.specializations ?? 0) !== 0 && contract?.specializations === 0;
    const baseSpecMask = clearedSpec ? 0 : sourceFacts.specializationMask;
    if (specialization === InfantrySpecialization.NONE && !clearedSpec)
      specialization = mapSourceSpecialization(baseSpecMask);
    specializationMask = resolveEffectiveSpecializationMask(
      specialization,
      baseSpecMask,
      motion.ok ? motion.motiveType : 'Leg',
      motion.ok ? motion.motiveChanged : false,
    );
  }

  const hasAntiMechTraining =
    state.hasAntiMechTraining ||
    specialization === InfantrySpecialization.ANTI_MECH ||
    (!hasAnyPhase2 &&
      hasTroopersAntiMekGear(sourceFacts.mountedInstallations) &&
      !(
        contract?.equipment !== undefined &&
        !hasTroopersAntiMekGear(contract.equipment)
      ));
  const mountedInstallations =
    syncMountedInstallationsAntiMek(
      sourceFacts.mountedInstallations,
      hasAntiMechTraining,
    ) ?? sourceFacts.mountedInstallations;

  const fieldGuns = reattachFieldGunIdentities(
    state.fieldGuns,
    mapFieldGunAssignmentsFromInstallations(sourceFacts.mountedInstallations),
    !hasAnyPhase2,
    contract?.equipment,
  );

  return {
    source,
    sourceFacts,
    load: {
      mountedInstallations,
      beastMount,
      motiveDeclaration,
      specialization,
      specializationMask,
      hasAntiMechTraining,
      fieldGuns,
    },
  };
}

/**
 * Single-owner upgrade for pre-Phase-2 infantry editor states
 * (`mountedInstallations === undefined && librarySource !== undefined`).
 */
export function upgradeLegacyInfantryState<
  T extends LegacyInfantryUpgradeInput,
>(state: T, contract?: ILegacyInfantryEdits): LegacyInfantryUpgradeResult<T> {
  const { source, sourceFacts, load } = upgradeLegacyInfantryLoad(
    state,
    contract,
  );
  let { mountedInstallations } = load;
  const prostheticEnhancements = state.isAugmented
    ? (state.prostheticEnhancements ?? sourceFacts.prostheticEnhancements)
    : undefined;
  const prostheticEnhancementCounts =
    prostheticEnhancements &&
    (state.prostheticEnhancementCounts ??
      sourceFacts.prostheticEnhancementCounts);
  const hasExplicitArmor =
    state.armorKitName !== undefined ||
    state.customArmorDamageDivisor !== undefined ||
    state.customArmorName !== undefined ||
    state.armorFlags !== undefined;
  let armorKit = state.armorKit;
  let { armorKitName, customArmorDamageDivisor, customArmorName, armorFlags } =
    hasExplicitArmor
      ? {
          armorKitName: state.armorKitName,
          customArmorDamageDivisor: state.customArmorDamageDivisor ?? 1,
          customArmorName: state.customArmorName,
          armorFlags: state.armorFlags ?? [],
        }
      : sourceFacts;
  let ignoreStateDivisor = false;

  if (!hasExplicitArmor) {
    const baselineEnum = mapSourceArmorKit(source);
    const legacyLoadedKit =
      Object.values(InfantryArmorKit).find((kit) => kit === source.armorKit) ??
      InfantryArmorKit.NONE;
    const replaceArmor = (nextKitName: string | undefined) => {
      armorKitName = nextKitName;
      customArmorDamageDivisor = 1;
      customArmorName = undefined;
      armorFlags = [...resolveInfantryArmorFlags(nextKitName)];
      mountedInstallations =
        syncMountedInstallationsArmorKit(mountedInstallations, nextKitName) ??
        mountedInstallations;
      ignoreStateDivisor = true;
    };
    if (
      state.armorKit !== InfantryArmorKit.NONE &&
      state.armorKit !== legacyLoadedKit
    ) {
      replaceArmor(EDITOR_ARMOR_KIT_TO_MEGAMEK[state.armorKit]);
    } else if (
      state.armorKit === InfantryArmorKit.NONE &&
      baselineEnum !== InfantryArmorKit.NONE
    ) {
      const deliberatelyCleared =
        legacyLoadedKit !== InfantryArmorKit.NONE ||
        isTopLevelArmorCleared(source, baselineEnum, contract) ||
        isDivisorClearedToUnarmored(source, state.damageDivisor);
      if (deliberatelyCleared) replaceArmor(undefined);
      else armorKit = baselineEnum;
    }
  }

  return {
    state: {
      ...sourceFacts,
      ...state,
      ...load,
      mountedInstallations,
      augmentationType: state.isAugmented ? state.augmentationType : undefined,
      prostheticEnhancements,
      prostheticEnhancementCounts,
      armorKit,
      armorKitName,
      customArmorDamageDivisor,
      customArmorName,
      armorFlags,
    },
    ignoreStateDivisor,
  };
}
