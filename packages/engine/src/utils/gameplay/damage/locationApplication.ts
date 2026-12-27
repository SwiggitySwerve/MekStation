import {
  type CombatLocation,
  type CombatLocationValues,
  getFrontCombatLocation,
  getTransferCombatLocation,
} from '@/types/gameplay';

import type {
  ILocationDamageResult,
  IUnitDamageState,
  RearArmorLocation,
} from './types';

import {
  getRearArmorLocation,
  isLocationDestroyed,
  withDestroyedLocation,
} from './helpers';
import { absorbWithArmor, type ArmorHitKind } from './specialArmor';
import {
  type AlteredStructure,
  structureLoss,
  structureReach,
} from './structureTypes';

interface DamageLocationContext {
  readonly location: CombatLocation;
  readonly structureKey: CombatLocation;
  readonly rearArmorLocation: RearArmorLocation | null;
}

interface DamageWorkingState {
  readonly armor: CombatLocationValues;
  readonly rearArmor: Record<RearArmorLocation, number>;
  readonly structure: CombatLocationValues;
  readonly destroyedLocations: readonly CombatLocation[];
}

interface ArmorDamageApplication {
  readonly workingState: DamageWorkingState;
  readonly armorDamage: number;
  readonly remainingDamage: number;
  readonly armorPhaseDamage?: number;
}

interface StructureDamageApplication {
  readonly workingState: DamageWorkingState;
  readonly structureDamage: number;
  readonly destroyed: boolean;
  readonly transferredDamage: number;
  /** Set when the piloting roll counts something else than the points lost. */
  readonly structurePhaseDamage?: number;
}

export function applyDamageToLocation(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
  hitKind?: ArmorHitKind,
): ILocationDamageResult {
  const destroyedResult = createDestroyedLocationResult(
    state,
    location,
    damage,
  );
  if (destroyedResult) {
    return destroyedResult;
  }

  const context = createDamageLocationContext(location);
  const cowlDamage =
    location === 'head' ? Math.min(state.cowlArmor ?? 0, damage) : 0;
  const armorApplication = applyArmorDamage(
    state,
    context,
    getCurrentArmor(state, context),
    damage - cowlDamage,
    state.armorTypeByLocation?.[location],
    hitKind,
  );
  const structureApplication = applyStructureDamage(
    armorApplication.workingState,
    context,
    armorApplication.remainingDamage,
    state.structureTypeByLocation?.[context.structureKey],
  );
  const { structurePhaseDamage } = structureApplication;

  return {
    state: {
      ...createUpdatedDamageState(state, structureApplication.workingState),
      ...(cowlDamage > 0
        ? { cowlArmor: (state.cowlArmor ?? 0) - cowlDamage }
        : {}),
    },
    result: {
      location,
      damage,
      armorDamage: armorApplication.armorDamage,
      structureDamage: structureApplication.structureDamage,
      armorRemaining: getArmorRemaining(
        structureApplication.workingState,
        context,
      ),
      structureRemaining: structureApplication.workingState.structure[
        context.structureKey
      ] as number,
      ...(armorApplication.armorPhaseDamage !== undefined ||
      structurePhaseDamage !== undefined
        ? {
            phaseDamage:
              cowlDamage +
              (armorApplication.armorPhaseDamage ??
                armorApplication.armorDamage) +
              (structurePhaseDamage ?? structureApplication.structureDamage),
          }
        : {}),
      ...(cowlDamage > 0 ? { cowlDamage } : {}),
      destroyed: structureApplication.destroyed,
      transferredDamage: structureApplication.transferredDamage,
      transferLocation:
        structureApplication.transferredDamage > 0
          ? (getTransferCombatLocation(location) ?? undefined)
          : undefined,
    },
  };
}

/** Damage straight to internal structure: armor is neither hit nor reduced. */
export function applyInternalDamageToLocation(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
): ILocationDamageResult {
  const destroyedResult = createDestroyedLocationResult(
    state,
    location,
    damage,
  );
  if (destroyedResult) {
    return destroyedResult;
  }

  const context = createDamageLocationContext(location);
  const {
    workingState,
    structureDamage,
    destroyed,
    transferredDamage,
    structurePhaseDamage,
  } = applyStructureDamage(
    state,
    context,
    damage,
    state.structureTypeByLocation?.[context.structureKey],
  );

  return {
    state: createUpdatedDamageState(state, workingState),
    result: {
      location,
      damage,
      armorDamage: 0,
      structureDamage,
      // The armor before the hit, even if losing the location took it.
      armorRemaining: getCurrentArmor(state, context),
      structureRemaining: workingState.structure[
        context.structureKey
      ] as number,
      ...(structurePhaseDamage !== undefined && {
        phaseDamage: structurePhaseDamage,
      }),
      destroyed,
      transferredDamage,
      transferLocation:
        transferredDamage > 0
          ? (getTransferCombatLocation(location) ?? undefined)
          : undefined,
    },
  };
}

function createDestroyedLocationResult(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
): ILocationDamageResult | null {
  if (!isLocationDestroyed(state, location)) {
    return null;
  }

  const transferTo = getTransferCombatLocation(location);

  return {
    state,
    result: {
      location,
      damage,
      armorDamage: 0,
      structureDamage: 0,
      armorRemaining: 0,
      structureRemaining: 0,
      destroyed: true,
      transferredDamage: transferTo ? damage : 0,
      transferLocation: transferTo ?? undefined,
    },
  };
}

function createDamageLocationContext(
  location: CombatLocation,
): DamageLocationContext {
  return {
    location,
    structureKey: getFrontCombatLocation(location),
    rearArmorLocation: getRearArmorLocation(location),
  };
}

/** Armor on the struck side of the location; 0 where the unit lists none. */
function getCurrentArmor(
  state: Pick<DamageWorkingState, 'armor' | 'rearArmor'>,
  context: DamageLocationContext,
): number {
  if (context.rearArmorLocation) {
    return state.rearArmor[context.rearArmorLocation] ?? 0;
  }

  return state.armor[context.location] ?? 0;
}

/** Armor left after a hit; undefined, not 0, where the unit lists none. */
function getArmorRemaining(
  workingState: DamageWorkingState,
  context: DamageLocationContext,
): number {
  if (context.rearArmorLocation) {
    return workingState.rearArmor[context.rearArmorLocation];
  }

  return workingState.armor[context.location] as number;
}

function applyArmorDamage(
  workingState: DamageWorkingState,
  context: DamageLocationContext,
  currentArmor: number,
  damage: number,
  armorType: string | undefined,
  hitKind: ArmorHitKind | undefined,
): ArmorDamageApplication {
  const absorption = absorbWithArmor(currentArmor, damage, armorType, hitKind);
  const { armorDamage } = absorption;
  if (armorDamage === 0) return { workingState, ...absorption };

  if (context.rearArmorLocation) {
    return {
      workingState: {
        ...workingState,
        rearArmor: {
          ...workingState.rearArmor,
          [context.rearArmorLocation]: currentArmor - armorDamage,
        },
      },
      ...absorption,
    };
  }

  return {
    workingState: {
      ...workingState,
      armor: {
        ...workingState.armor,
        [context.location]: currentArmor - armorDamage,
      },
    },
    ...absorption,
  };
}

function getTransferredDamage(
  location: CombatLocation,
  remainingDamage: number,
): number {
  if (remainingDamage <= 0) {
    return 0;
  }

  return getTransferCombatLocation(location) ? remainingDamage : 0;
}

/**
 * Altered structure loses more or fewer points than the damage. While it
 * holds, the piloting roll counts the damage; once it is gone, the points it
 * had (TWDamageManager.java:1005-1014, 1084-1087).
 */
function applyStructureDamage(
  workingState: DamageWorkingState,
  context: DamageLocationContext,
  remainingDamage: number,
  type: AlteredStructure | undefined,
): StructureDamageApplication {
  const currentStructure = workingState.structure[context.structureKey] ?? 0;

  if (remainingDamage <= 0 || currentStructure <= 0) {
    return {
      workingState,
      structureDamage: 0,
      destroyed: false,
      transferredDamage: 0,
    };
  }

  const structureDamage = Math.min(
    currentStructure,
    structureLoss(type, remainingDamage),
  );
  const damagedState: DamageWorkingState = {
    ...workingState,
    structure: {
      ...workingState.structure,
      [context.structureKey]: currentStructure - structureDamage,
    },
  };

  if ((damagedState.structure[context.structureKey] ?? 0) > 0) {
    return {
      workingState: damagedState,
      structureDamage,
      destroyed: false,
      transferredDamage: 0,
      ...(type && { structurePhaseDamage: remainingDamage }),
    };
  }

  const damageAfterStructure = Math.max(
    0,
    remainingDamage - structureReach(type, currentStructure),
  );
  return {
    workingState: withDestroyedLocation(damagedState, context.location),
    structureDamage,
    ...(type && { structurePhaseDamage: structureDamage }),
    destroyed: true,
    transferredDamage: getTransferredDamage(
      context.location,
      damageAfterStructure,
    ),
  };
}

function createUpdatedDamageState(
  state: IUnitDamageState,
  workingState: DamageWorkingState,
): IUnitDamageState {
  return {
    ...state,
    armor: workingState.armor,
    rearArmor: workingState.rearArmor,
    structure: workingState.structure,
    destroyedLocations: workingState.destroyedLocations,
  };
}
