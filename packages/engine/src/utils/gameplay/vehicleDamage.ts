/**
 * Vehicle Damage Module
 *
 * Implements the vehicle armor → structure transfer chain and the
 * orchestration entry point `vehicleResolveDamage`. Unlike mechs, vehicles:
 *   - Do NOT transfer damage to an adjacent location (single chassis).
 *   - Roll for motive damage when the hit location roll says so, whatever the
 *     damage reached.
 *   - Trigger a crit on TAC rolls (2 / 12) or structure-exposing damage.
 *   - Are destroyed when any location's structure reaches 0, turret and rotor
 *     included.
 */

import type {
  IMotiveDamageResult,
  IVehicleCombatState,
  IVehicleHitLocationResult,
  IVehicleLocationDamage,
  IVehicleResolveDamageResult,
  VehicleArmorLocation,
  VehicleHitLocation,
} from '@/types/gameplay';

import {
  SuperHeavyVehicleLocation,
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  absorbWithArmor,
  specialArmorFor,
  type ArmorHitKind,
  type ArmorTypeByLocation,
} from './damage/specialArmor';
import { type D6Roller, defaultD6Roller } from './diceTypes';
import {
  applyMotiveDamageToState,
  computeEffectiveMP,
  motiveRollModifierForMotionType,
  rollMotiveDamage,
} from './motiveDamage';

// =============================================================================
// Hit Location → Vehicle Location mapping
// =============================================================================

/**
 * Map a hit-location table result onto the location that carries the armor.
 */
export function vehicleHitLocationToArmorKey(
  location: VehicleHitLocation,
): VehicleArmorLocation {
  switch (location) {
    case 'front':
      return VehicleLocation.FRONT;
    case 'left_side':
      return VehicleLocation.LEFT;
    case 'right_side':
      return VehicleLocation.RIGHT;
    case 'rear':
      return VehicleLocation.REAR;
    case 'turret':
      return VehicleLocation.TURRET;
    case 'turret_2':
      return VehicleLocation.TURRET_2;
    case 'rotor':
      return VTOLLocation.ROTOR;
    case 'front_right':
      return SuperHeavyVehicleLocation.FRONT_RIGHT;
    case 'front_left':
      return SuperHeavyVehicleLocation.FRONT_LEFT;
    case 'rear_right':
      return SuperHeavyVehicleLocation.REAR_RIGHT;
    case 'rear_left':
      return SuperHeavyVehicleLocation.REAR_LEFT;
  }
}

// =============================================================================
// Location Damage Application
// =============================================================================

/**
 * Apply `damage` to a vehicle location's armor then structure. No transfer to
 * adjacent locations. Returns the updated state + per-location result.
 */
export function applyVehicleDamageToLocation(
  state: IVehicleCombatState,
  location: VehicleArmorLocation,
  damage: number,
  armorType?: string,
  /** Past the armor, to the structure. */
  internal?: boolean,
  hitKind?: ArmorHitKind,
): { state: IVehicleCombatState; result: IVehicleLocationDamage } {
  const alreadyDestroyed = state.destroyedLocations.includes(location);
  if (alreadyDestroyed || damage <= 0) {
    return {
      state,
      result: {
        location,
        damage,
        armorDamage: 0,
        structureDamage: 0,
        armorRemaining: (state.armor as Record<string, number>)[location] ?? 0,
        structureRemaining:
          (state.structure as Record<string, number>)[location] ?? 0,
        destroyed: alreadyDestroyed,
        structureExposed: false,
      },
    };
  }

  const armorBag = state.armor as Record<string, number>;
  const structureBag = state.structure as Record<string, number>;
  const currentArmor = armorBag[location] ?? 0;
  const currentStructure = structureBag[location] ?? 0;

  const absorption = absorbWithArmor(
    internal ? 0 : currentArmor,
    damage,
    armorType,
    hitKind,
    false,
  );
  const { armorDamage, armorPhaseDamage } = absorption;
  let remaining = absorption.remainingDamage;
  let structureDamage = 0;
  let structureExposed = false;
  let destroyed = false;

  const newArmor: Record<string, number> = { ...armorBag };
  const newStructure: Record<string, number> = { ...structureBag };
  let newDestroyedLocations = state.destroyedLocations;

  if (armorDamage > 0) newArmor[location] = currentArmor - armorDamage;

  if (remaining > 0 && currentStructure > 0) {
    structureDamage = Math.min(currentStructure, remaining);
    remaining -= structureDamage;
    newStructure[location] = currentStructure - structureDamage;
    structureExposed = true;
    if (newStructure[location] <= 0) {
      destroyed = true;
      newDestroyedLocations = [...newDestroyedLocations, location];
    }
  }

  const newState: IVehicleCombatState = {
    ...state,
    armor: newArmor as IVehicleCombatState['armor'],
    structure: newStructure as IVehicleCombatState['structure'],
    destroyedLocations: newDestroyedLocations,
  };

  return {
    state: newState,
    result: {
      location,
      damage,
      armorDamage,
      structureDamage,
      armorRemaining: newArmor[location] ?? 0,
      structureRemaining: newStructure[location] ?? 0,
      ...(armorPhaseDamage !== undefined
        ? { phaseDamage: armorPhaseDamage + structureDamage }
        : {}),
      destroyed,
      structureExposed,
    },
  };
}

// =============================================================================
// Damage Resolution Orchestrator
// =============================================================================

export interface IVehicleResolveDamageOptions {
  /** Rolls the motive damage this hit causes. */
  readonly diceRoller?: D6Roller;
  /** Armor type per location; absent locations have standard armor. */
  readonly armorTypeByLocation?: ArmorTypeByLocation;
  /** An armored motive system takes 2 off the motive roll. */
  readonly armoredMotiveSystem?: boolean;
  /** Physical attacks and falls do their full damage to a rotor. */
  readonly physical?: boolean;
  /** An artillery blast. */
  readonly areaEffect?: boolean;
  /** An energy weapon's hit, which reflective armor halves. */
  readonly energy?: boolean;
  /** An armor-piercing round, which hardened armor does not reduce. */
  readonly armorPiercing?: boolean;
  /** An anti-armor missile, which eats some armor faster. */
  readonly antiArmor?: boolean;
  /** The damage goes past the armor to the structure. */
  readonly internal?: boolean;
}

/**
 * A rotor takes a tenth of the damage of a weapon, rounded up (MegaMek
 * 48fcb2f64 TWDamageManager.java:1669-1676).
 */
function damageToRotor(damage: number, physical: boolean | undefined): number {
  return physical ? damage : Math.ceil(damage / 10);
}

/** Every hit on the rotor costs 1 cruise MP (TWGameManager.java:31603-31632). */
function rotorHit({ motive }: IVehicleCombatState): IMotiveDamageResult {
  const immobilized = motive.originalCruiseMP <= motive.penaltyMP + 1;
  return {
    severity: immobilized ? 'immobilized' : 'moderate',
    mpPenalty: 1,
    immobilized,
  };
}

/** Roll for the motive system when the hit location roll damaged it. */
export function motiveRollFor(
  state: IVehicleCombatState,
  hit: Pick<IVehicleHitLocationResult, 'motiveModifier'>,
  { armoredMotiveSystem, diceRoller }: IVehicleResolveDamageOptions,
): IMotiveDamageResult | undefined {
  if (hit.motiveModifier === undefined) return undefined;
  if (state.motionType === GroundMotionType.VTOL) return rotorHit(state);
  return rollMotiveDamage(
    diceRoller ?? defaultD6Roller,
    // TWGameManager.java:31571-31602, 31640-31642.
    hit.motiveModifier +
      motiveRollModifierForMotionType(state.motionType) -
      (armoredMotiveSystem ? 2 : 0),
    computeEffectiveMP(state.motive).cruiseMP,
  );
}

/** What the hit is to the armor it strikes. */
function vehicleHitKind({
  physical,
  areaEffect,
  energy,
  armorPiercing,
  antiArmor,
}: IVehicleResolveDamageOptions): ArmorHitKind | undefined {
  if (areaEffect) return 'area-effect';
  if (physical) return 'physical';
  if (armorPiercing) return 'armor-piercing';
  if (antiArmor) return 'anti-armor';
  return energy ? 'energy' : undefined;
}

/**
 * Apply damage to a vehicle's hit location: armor, then structure, then what
 * the location roll does to the motive system. A vehicle that loses any
 * location is destroyed (TWDamageManager.java:1808-1880). Critical hits are
 * rolled by the caller.
 */
export function vehicleResolveDamage(
  state: IVehicleCombatState,
  hit: IVehicleHitLocationResult,
  damage: number,
  options: IVehicleResolveDamageOptions = {},
): IVehicleResolveDamageResult {
  const armorKey = vehicleHitLocationToArmorKey(hit.location);
  // The acid's raise comes before the rotor's tenth and is lost in it
  // (TWDamageManager.java:1667-1676), so only hardened armor still counts.
  const armorType = options.armorTypeByLocation?.[armorKey];
  const lostInRotor =
    hit.location === 'rotor' &&
    options.antiArmor === true &&
    specialArmorFor(armorType) !== 'hardened';
  const { state: struck, result } = applyVehicleDamageToLocation(
    state,
    armorKey,
    hit.location === 'rotor' ? damageToRotor(damage, options.physical) : damage,
    lostInRotor ? undefined : armorType,
    options.internal,
    vehicleHitKind(options),
  );
  const motiveRoll =
    damage > 0 ? motiveRollFor(struck, hit, options) : undefined;
  const destroyed = struck.destroyed || result.destroyed;
  return {
    state: {
      ...struck,
      motive: motiveRoll
        ? applyMotiveDamageToState(struck.motive, motiveRoll)
        : struck.motive,
      destroyed,
      ...(destroyed && !struck.destroyed ? { destructionCause: 'damage' } : {}),
    },
    locationDamages: [result],
    motiveRoll,
    unitDestroyed: destroyed,
    destructionCause: destroyed
      ? (struck.destructionCause ?? 'damage')
      : undefined,
  };
}

// =============================================================================
// State Constructors
// =============================================================================

/**
 * Create an initial combat state for a ground vehicle.
 */
export function createVehicleCombatState(params: {
  readonly unitId: string;
  readonly motionType: GroundMotionType;
  readonly originalCruiseMP: number;
  readonly armor: Partial<Record<VehicleArmorLocation, number>>;
  readonly structure: Partial<Record<VehicleArmorLocation, number>>;
  readonly altitude?: number;
  readonly turretType?: IVehicleCombatState['turretType'];
}): IVehicleCombatState {
  return {
    unitId: params.unitId,
    motionType: params.motionType,
    armor: { ...params.armor },
    structure: { ...params.structure },
    destroyedLocations: [],
    motive: {
      originalCruiseMP: params.originalCruiseMP,
      penaltyMP: 0,
      immobilized: false,
      sinking: false,
      turretLocked: false,
      engineHits: 0,
      driverHits: 0,
      commanderHits: 0,
      crewStunnedPhases: 0,
    },
    turretLock: { primaryLocked: false, secondaryLocked: false },
    turretType: params.turretType,
    altitude: params.altitude,
    destroyed: false,
  };
}
