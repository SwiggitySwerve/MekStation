import {
  type CombatLocation,
  type CombatLocationValues,
  getFrontCombatLocation,
  getTransferCombatLocation,
  isRearCombatLocation,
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

interface DamageLocationContext {
  readonly location: CombatLocation;
  readonly structureKey: CombatLocation;
  readonly rearArmorLocation: RearArmorLocation | null;
  readonly isRear: boolean;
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
  readonly remainingDamage: number;
  readonly destroyed: boolean;
  readonly transferredDamage: number;
}

export function applyDamageToLocationCore(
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
    createWorkingState(state),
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
  );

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
      ...(armorApplication.armorPhaseDamage !== undefined
        ? {
            phaseDamage:
              cowlDamage +
              armorApplication.armorPhaseDamage +
              structureApplication.structureDamage,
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
  const { workingState, structureDamage, destroyed, transferredDamage } =
    applyStructureDamage(state, context, damage);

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
  const isRear = isRearCombatLocation(location);

  return {
    location,
    structureKey: isRear ? getFrontCombatLocation(location) : location,
    rearArmorLocation: getRearArmorLocation(location),
    isRear,
  };
}

function createWorkingState(state: IUnitDamageState): DamageWorkingState {
  return {
    armor: { ...state.armor },
    rearArmor: { ...state.rearArmor },
    structure: { ...state.structure },
    destroyedLocations: state.destroyedLocations,
  };
}

function getCurrentArmor(
  state: IUnitDamageState,
  context: DamageLocationContext,
): number {
  if (context.rearArmorLocation) {
    return state.rearArmor[context.rearArmorLocation] ?? 0;
  }

  return state.armor[context.location] ?? 0;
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

function applyStructureDamage(
  workingState: DamageWorkingState,
  context: DamageLocationContext,
  remainingDamage: number,
): StructureDamageApplication {
  const currentStructure = workingState.structure[context.structureKey] ?? 0;

  if (remainingDamage <= 0 || currentStructure <= 0) {
    return {
      workingState,
      structureDamage: 0,
      remainingDamage,
      destroyed: false,
      transferredDamage: 0,
    };
  }

  const structureDamage = Math.min(currentStructure, remainingDamage);
  const damageAfterStructure = remainingDamage - structureDamage;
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
      remainingDamage: damageAfterStructure,
      destroyed: false,
      transferredDamage: 0,
    };
  }

  return {
    workingState: withDestroyedLocation(damagedState, context.location),
    structureDamage,
    remainingDamage: damageAfterStructure,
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

function getArmorRemaining(
  workingState: DamageWorkingState,
  context: DamageLocationContext,
): number {
  if (context.rearArmorLocation) {
    return workingState.rearArmor[context.rearArmorLocation];
  }

  return workingState.armor[context.location] as number;
}
