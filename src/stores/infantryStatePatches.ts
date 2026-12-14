import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  InfantryMotive,
  MOTIVE_MP,
  PLATOON_DEFAULTS,
} from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import { squadMotionTypeForMotive } from '@/utils/construction/infantry';
import {
  hasExplicitInfantryCatalogFacts,
  isScubaMotionDeclaration,
  resolveEffectiveInfantryFacts,
  syncMountedInstallationsAntiMek,
  syncMountedInstallationsArmorKit,
} from '@/utils/construction/infantry/infantryEffectiveFacts';
import {
  getInfantryMountMovementTuple,
  parseInfantryMount,
} from '@/utils/construction/infantry/infantryMounts';
import { infantryMotiveForMotionType } from '@/utils/construction/infantry/libraryMapping';
import {
  blkMotionTypeForEditor,
  EDITOR_ARMOR_KIT_TO_MEGAMEK,
  mapSourceArmorKit,
  SPEC_SCUBA,
  specializationBitFor,
} from '@/utils/construction/infantry/libraryMappingHelpers';

import type { InfantryState } from './infantryState';

const ARMOR_KIT_DAMAGE_DIVISORS: Readonly<
  Partial<Record<InfantryArmorKit, number>>
> = {
  [InfantryArmorKit.ABLATIVE]: 1.5,
  [InfantryArmorKit.CLAN]: 2,
};

/** Get damage divisor for armor kit. */
export function getArmorKitDivisor(kit: InfantryArmorKit): number {
  return ARMOR_KIT_DAMAGE_DIVISORS[kit] ?? 1;
}

function deriveBeastAwareDivisor(nextCore: InfantryState): number {
  if (hasExplicitInfantryCatalogFacts(nextCore)) {
    const derived = resolveEffectiveInfantryFacts(nextCore, {
      ignoreStateDivisor: true,
    }).protection.damageDivisor;
    if (Number.isFinite(derived) && derived > 0) {
      return derived;
    }
  }
  const mountDivisor =
    nextCore.motionType === SquadMotionType.BEAST && nextCore.beastMount
      ? (parseInfantryMount(nextCore.beastMount)?.damageDivisor ?? 1)
      : 1;
  return getArmorKitDivisor(nextCore.armorKit) * mountDivisor;
}

function updatedSpecializationMaskForMotion(
  state: InfantryState,
  nextMotionDeclaration: string,
): Partial<InfantryState> {
  if (state.specializationMask === undefined) return {};
  const isScuba = isScubaMotionDeclaration(nextMotionDeclaration);
  return {
    specializationMask: isScuba
      ? state.specializationMask | SPEC_SCUBA
      : state.specializationMask & ~SPEC_SCUBA,
  };
}

export function buildInfantryMotionTypePatch(
  state: InfantryState,
  motionType: SquadMotionType,
): Partial<InfantryState> {
  const infantryMotive = infantryMotiveForMotionType(motionType);
  const isUmu = motionType === SquadMotionType.UMU;
  const beastMount =
    motionType === SquadMotionType.BEAST ? state.beastMount : undefined;
  const mount = beastMount ? parseInfantryMount(beastMount) : undefined;
  const tuple = mount ? getInfantryMountMovementTuple(mount) : undefined;
  const nextMotionDecl =
    beastMount ?? blkMotionTypeForEditor(infantryMotive, motionType);
  const patch: Partial<InfantryState> = {
    motionType,
    infantryMotive,
    beastMount,
    ...(state.motiveDeclaration !== undefined ||
    hasExplicitInfantryCatalogFacts(state)
      ? {
          motiveDeclaration:
            motionType === SquadMotionType.BEAST ? undefined : nextMotionDecl,
        }
      : {}),
    ...updatedSpecializationMaskForMotion(state, nextMotionDecl),
    groundMP: tuple ? tuple[0] : isUmu ? 1 : MOTIVE_MP[infantryMotive].groundMP,
    jumpMP: tuple ? tuple[1] : isUmu ? 0 : MOTIVE_MP[infantryMotive].jumpMP,
    umuMP: tuple ? tuple[2] : isUmu ? 1 : 0,
    ...(state.manualMPOverride ? { manualMPOverride: undefined } : {}),
    isModified: true,
    lastModifiedAt: Date.now(),
  };
  return state.beastMount !== beastMount
    ? {
        ...patch,
        damageDivisor: deriveBeastAwareDivisor({ ...state, ...patch }),
      }
    : patch;
}

export function buildInfantryBeastMountPatch(
  state: InfantryState,
  beastMount: string | undefined,
): Partial<InfantryState> {
  const trimmed = beastMount?.trim();
  if (trimmed !== undefined && trimmed !== '') {
    const mount = trimmed.startsWith('Beast:')
      ? parseInfantryMount(trimmed)
      : undefined;
    if (!mount) {
      throw new Error(
        `Invalid infantry beast mount "${beastMount}" (BLKInfantryFile.java:98-99, InfantryMount.java:213-261)`,
      );
    }
    const [groundMP, jumpMP, umuMP] = getInfantryMountMovementTuple(mount);
    const patch: Partial<InfantryState> = {
      motionType: SquadMotionType.BEAST,
      infantryMotive: InfantryMotive.FOOT,
      beastMount: trimmed,
      ...(state.motiveDeclaration !== undefined ||
      hasExplicitInfantryCatalogFacts(state)
        ? { motiveDeclaration: undefined }
        : {}),
      ...updatedSpecializationMaskForMotion(state, trimmed),
      groundMP,
      jumpMP,
      umuMP,
      ...(state.manualMPOverride ? { manualMPOverride: undefined } : {}),
      isModified: true,
      lastModifiedAt: Date.now(),
    };
    return {
      ...patch,
      damageDivisor: deriveBeastAwareDivisor({ ...state, ...patch }),
    };
  }
  const patch: Partial<InfantryState> = {
    motionType: SquadMotionType.FOOT,
    infantryMotive: InfantryMotive.FOOT,
    beastMount: undefined,
    ...(state.motiveDeclaration !== undefined ||
    hasExplicitInfantryCatalogFacts(state)
      ? { motiveDeclaration: 'Leg' }
      : {}),
    ...updatedSpecializationMaskForMotion(state, 'Leg'),
    groundMP: MOTIVE_MP[InfantryMotive.FOOT].groundMP,
    jumpMP: MOTIVE_MP[InfantryMotive.FOOT].jumpMP,
    umuMP: 0,
    ...(state.manualMPOverride ? { manualMPOverride: undefined } : {}),
    isModified: true,
    lastModifiedAt: Date.now(),
  };
  return state.beastMount !== undefined
    ? {
        ...patch,
        damageDivisor: deriveBeastAwareDivisor({ ...state, ...patch }),
      }
    : patch;
}

export function buildInfantryMotivePatch(
  state: InfantryState,
  motive: InfantryMotive,
): Partial<InfantryState> {
  const nextMotionType = squadMotionTypeForMotive(motive);
  const nextMotionDecl = blkMotionTypeForEditor(motive, nextMotionType);
  const patch: Partial<InfantryState> = {
    infantryMotive: motive,
    motionType: nextMotionType,
    beastMount: undefined,
    ...(state.motiveDeclaration !== undefined ||
    hasExplicitInfantryCatalogFacts(state)
      ? { motiveDeclaration: nextMotionDecl }
      : {}),
    ...updatedSpecializationMaskForMotion(state, nextMotionDecl),
    platoonComposition: PLATOON_DEFAULTS[motive],
    squadSize: PLATOON_DEFAULTS[motive].troopersPerSquad,
    numberOfSquads: PLATOON_DEFAULTS[motive].squads,
    groundMP: MOTIVE_MP[motive].groundMP,
    jumpMP: MOTIVE_MP[motive].jumpMP,
    umuMP: 0,
    ...(state.manualMPOverride ? { manualMPOverride: undefined } : {}),
    isModified: true,
    lastModifiedAt: Date.now(),
  };
  return state.beastMount !== undefined
    ? {
        ...patch,
        damageDivisor: deriveBeastAwareDivisor({ ...state, ...patch }),
      }
    : patch;
}

export function buildInfantryArmorKitPatch(
  state: InfantryState,
  armorKit: InfantryArmorKit,
): Partial<InfantryState> {
  const hasExplicit = hasExplicitInfantryCatalogFacts(state);
  const nextKitName = EDITOR_ARMOR_KIT_TO_MEGAMEK[armorKit];
  const nextInstallations = syncMountedInstallationsArmorKit(
    state.mountedInstallations,
    nextKitName,
  );
  const basePatch: Partial<InfantryState> = {
    armorKit,
    ...(hasExplicit
      ? {
          armorKitName: nextKitName,
          customArmorDamageDivisor: 1,
          customArmorName: undefined,
          armorFlags: [],
          ...(nextInstallations !== undefined
            ? { mountedInstallations: nextInstallations }
            : {}),
        }
      : {}),
    damageDivisor: getArmorKitDivisor(armorKit),
    isModified: true,
    lastModifiedAt: Date.now(),
  };
  if (hasExplicit) {
    const nextFacts = resolveEffectiveInfantryFacts(
      { ...state, ...basePatch },
      { ignoreStateDivisor: true },
    );
    return {
      ...basePatch,
      armorFlags: [...nextFacts.effectiveArmorFlags],
      damageDivisor: nextFacts.protection.damageDivisor,
    };
  }
  return state.beastMount !== undefined
    ? {
        ...basePatch,
        damageDivisor: deriveBeastAwareDivisor({ ...state, ...basePatch }),
      }
    : basePatch;
}

export function buildInfantrySpecializationPatch(
  state: InfantryState,
  specialization: InfantrySpecialization,
): Partial<InfantryState> {
  const nextMask =
    state.specializationMask !== undefined ||
    hasExplicitInfantryCatalogFacts(state)
      ? (() => {
          const motionDecl =
            state.motionType === SquadMotionType.BEAST && state.beastMount
              ? state.beastMount
              : (state.motiveDeclaration ??
                blkMotionTypeForEditor(state.infantryMotive, state.motionType));
          return (
            specializationBitFor(specialization) |
            (isScubaMotionDeclaration(motionDecl) ? SPEC_SCUBA : 0)
          );
        })()
      : undefined;
  return {
    specialization,
    ...(nextMask !== undefined ? { specializationMask: nextMask } : {}),
    ...(specialization === InfantrySpecialization.ANTI_MECH
      ? {
          hasAntiMechTraining: true,
          ...(state.mountedInstallations !== undefined
            ? {
                mountedInstallations: syncMountedInstallationsAntiMek(
                  state.mountedInstallations,
                  true,
                ),
              }
            : {}),
        }
      : {}),
    isModified: true,
    lastModifiedAt: Date.now(),
  };
}

export function buildInfantryAntiMechPatch(
  state: InfantryState,
  hasAntiMechTraining: boolean,
): Partial<InfantryState> {
  return {
    hasAntiMechTraining,
    ...(state.mountedInstallations !== undefined
      ? {
          mountedInstallations: syncMountedInstallationsAntiMek(
            state.mountedInstallations,
            hasAntiMechTraining,
          ),
        }
      : {}),
    isModified: true,
    lastModifiedAt: Date.now(),
  };
}

export function buildInfantryAugmentedPatch(
  state: InfantryState,
  isAugmented: boolean,
  augmentationType?: string,
): Partial<InfantryState> {
  const basePatch: Partial<InfantryState> = {
    isAugmented,
    augmentationType: isAugmented ? augmentationType : undefined,
    ...(!isAugmented
      ? {
          prostheticEnhancements: undefined,
          prostheticEnhancementCounts: undefined,
        }
      : {}),
    isModified: true,
    lastModifiedAt: Date.now(),
  };
  if (hasExplicitInfantryCatalogFacts(state)) {
    const nextFacts = resolveEffectiveInfantryFacts(
      { ...state, ...basePatch },
      { ignoreStateDivisor: true },
    );
    return {
      ...basePatch,
      damageDivisor: nextFacts.protection.damageDivisor,
    };
  }
  return basePatch;
}

export function buildInfantryDamageDivisorPatch(
  state: InfantryState,
  damageDivisor: number,
): Partial<InfantryState> {
  const clamped = Math.max(1, damageDivisor);
  const basePatch: Partial<InfantryState> = {
    damageDivisor: clamped,
    isModified: true,
    lastModifiedAt: Date.now(),
  };
  if (!hasExplicitInfantryCatalogFacts(state)) return basePatch;
  const effective = resolveEffectiveInfantryFacts(
    { ...state, ...basePatch },
    { forceDivisorOverride: true },
  );
  if (!effective.damageDivisorOverridden) return basePatch;
  const nextArmorKit = mapSourceArmorKit({
    armorKit: undefined,
    customArmorDamageDivisor: effective.customArmorDamageDivisor,
    customArmorName: effective.customArmorName,
    armorFlags: [...effective.armorFlags],
    equipment: effective.equipment,
  });
  return {
    ...basePatch,
    armorKit: nextArmorKit,
    armorKitName: undefined,
    customArmorDamageDivisor: effective.customArmorDamageDivisor,
    armorFlags: effective.armorFlags,
    ...(state.mountedInstallations !== undefined
      ? {
          mountedInstallations: syncMountedInstallationsArmorKit(
            state.mountedInstallations,
            undefined,
          ),
        }
      : {}),
  };
}
