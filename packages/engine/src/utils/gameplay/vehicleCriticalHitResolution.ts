/**
 * Vehicle Critical Hit Resolution
 *
 * 2d6 vehicle critical-hit table + effect application. Unlike mechs, vehicle
 * crits don't consume critical slots — they modify the combat state:
 *   - Crew Stunned: track remaining stun rounds.
 *   - Engine Hit: immobilizes the vehicle.
 *   - Driver/Commander: wound counter; 2 kills the crew (vehicle destroyed).
 *   - Fuel Tank: ICE/FuelCell only — vehicle destroyed by fuel explosion
 *     (MegaMek `Tank.CRIT_FUEL_TANK` → destroyEntity "fuel explosion");
 *     fusion → reroll.
 *   - Ammo Explosion: vehicle destroyed (per ammo-explosion system).
 *   - VTOL Rotor Damage: cumulative MP penalty; immobilized once the penalty
 *     reaches the original cruise MP (MegaMek `VTOL.CRIT_ROTOR_DAMAGE`).
 *
 * Session attacks pass a location context to `rollVehicleCrit` so Tank / VTOL
 * critical results follow the struck location table.
 */

import type { EngineType } from '@/types/construction/EngineType';
import type {
  IVehicleCombatState,
  IVehicleCritRollResult,
  VehicleCritKind,
} from '@/types/gameplay';

import { VehicleLocation } from '@/types/construction/UnitLocation';

import { type D6Roller, defaultD6Roller, dicePair, roll2d6 } from './diceTypes';
import { stunCrew } from './vehicleCrewStun';
import {
  engineHasFuelTank,
  vehicleCritFromRollForLocation,
  type IVehicleCriticalTableContext,
} from './vehicleCriticalTables';

// Crit Table

/** Roll a vehicle crit on the MegaMek Tank/VTOL struck-location table. */
export function rollVehicleCrit(
  diceRoller: D6Roller = defaultD6Roller,
  context: IVehicleCriticalTableContext,
): IVehicleCritRollResult {
  return vehicleCritFromRollForLocation(dicePair(roll2d6(diceRoller)), context);
}

// Crit Effect Application

interface IVehicleCritEffectContext {
  /** Engine type of the target (governs fuel-tank reroll). */
  readonly engineType: EngineType | string | number;
  /** Whether ammo is mounted at the crit location (governs ammo-explosion resolution). */
  readonly hasAmmoInSlot: boolean;
  /** True if the secondary turret took the crit (dual turrets). */
  readonly secondaryTurret?: boolean;
}

export interface IVehicleCritEffectResult {
  readonly state: IVehicleCombatState;
  /** The crit that was actually applied (may differ from rolled on reroll). */
  readonly applied: IVehicleCritRollResult;
  /** True when this crit triggers additional resolution (e.g., ammo explosion event). */
  readonly ammoExplosion: boolean;
}

type VehicleCritEffectHandler = (
  state: IVehicleCombatState,
  ctx: IVehicleCritEffectContext,
) => IVehicleCombatState;

const vehicleCritEffectHandlers: Partial<
  Record<VehicleCritKind, VehicleCritEffectHandler>
> = {
  crew_stunned: (state) => stunCrew(state),
  driver_hit: (state) => applyDriverHit(state),
  pilot_hit: (state) => applyDriverHit(state),
  commander_hit: (state) => applyCommanderHit(state),
  copilot_hit: (state) => applyCommanderHit(state),
  crew_killed: (state) => ({
    ...state,
    destroyed: true,
    destructionCause: 'crew_killed',
  }),
  engine_hit: (state) => applyEngineHit(state),
  turret_jammed: (state, ctx) =>
    applyTurretJam(state, ctx.secondaryTurret === true),
  turret_locked: (state, ctx) =>
    applyTurretLocked(state, ctx.secondaryTurret === true),
  turret_destroyed: (state) => applyTurretDestroyed(state),
  rotor_damage: (state) => applyRotorDamage(state),
  rotor_destroyed: (state) => ({
    ...state,
    motive: { ...state.motive, immobilized: true },
  }),
};

function noVehicleCritEffect(
  state: IVehicleCombatState,
  applied: IVehicleCritRollResult,
): IVehicleCritEffectResult {
  return { state, applied, ammoExplosion: false };
}

/**
 * Apply a rolled vehicle crit to combat state. Returns the updated state
 * plus flags for callers that need to emit events (ammo explosion, crew
 * killed, etc.).
 */
export function applyVehicleCritEffect(
  state: IVehicleCombatState,
  crit: IVehicleCritRollResult,
  ctx: IVehicleCritEffectContext,
): IVehicleCritEffectResult {
  if (state.destroyed) {
    return noVehicleCritEffect(state, crit);
  }

  if (crit.kind === 'fuel_tank') {
    if (!engineHasFuelTank(ctx.engineType)) {
      return noVehicleCritEffect(state, { ...crit, kind: 'none' });
    }
    return {
      state: {
        ...state,
        destroyed: true,
        destructionCause: 'fuel_tank_explosion',
      },
      applied: crit,
      ammoExplosion: false,
    };
  }

  if (crit.kind === 'ammo_explosion') {
    if (!ctx.hasAmmoInSlot) {
      return noVehicleCritEffect(state, { ...crit, kind: 'none' });
    }
    return {
      state: {
        ...state,
        destroyed: true,
        destructionCause: 'ammo_explosion',
      },
      applied: crit,
      ammoExplosion: true,
    };
  }

  // A kind without a handler changes no state.
  const handled = vehicleCritEffectHandlers[crit.kind]?.(state, ctx);
  if (!handled) {
    return noVehicleCritEffect(state, crit);
  }

  return {
    state: handled,
    applied: crit,
    ammoExplosion: false,
  };
}

// Turret Lock

/**
 * Apply a "turret locked" critical to the primary (or secondary) turret.
 * The locked turret subsequently uses the chassis Front arc only.
 */
export function applyTurretLocked(
  state: IVehicleCombatState,
  secondary = false,
): IVehicleCombatState {
  return {
    ...state,
    turretLock: secondary
      ? { ...state.turretLock, secondaryLocked: true }
      : { ...state.turretLock, primaryLocked: true },
    motive: secondary ? state.motive : { ...state.motive, turretLocked: true },
  };
}

/** A second jam of the same turret locks it (TWGameManager.java:22590). */
export function applyTurretJam(
  state: IVehicleCombatState,
  secondary = false,
): IVehicleCombatState {
  const jammed = secondary ? 'secondaryJammed' : 'primaryJammed';
  return state.turretLock[jammed] === undefined
    ? { ...state, turretLock: { ...state.turretLock, [jammed]: true } }
    : applyTurretLocked(state, secondary);
}

// Per-kind effect helpers

/** Driver/pilot wound counter; the second hit kills the crew. */
function applyDriverHit(state: IVehicleCombatState): IVehicleCombatState {
  const driverHits = state.motive.driverHits + 1;
  return {
    ...state,
    motive: { ...state.motive, driverHits },
    destroyed: driverHits >= 2 ? true : state.destroyed,
    destructionCause: driverHits >= 2 ? 'crew_killed' : state.destructionCause,
  };
}

/**
 * Commander/copilot wound counter. A commander hit also stuns the crew for
 * a turn (TW vehicle crit table: treat as Crew Stunned for one turn); the
 * second hit kills the crew.
 */
function applyCommanderHit(state: IVehicleCombatState): IVehicleCombatState {
  const commanderHits = state.motive.commanderHits + 1;
  const crewKilled = commanderHits >= 2;
  return {
    ...state,
    motive: {
      ...stunCrew(state).motive,
      commanderHits,
    },
    destroyed: crewKilled ? true : state.destroyed,
    destructionCause: crewKilled ? 'crew_killed' : state.destructionCause,
  };
}

/** Engine hit counter; each hit immobilizes but does not destroy the vehicle. */
function applyEngineHit(state: IVehicleCombatState): IVehicleCombatState {
  const engineHits = state.motive.engineHits + 1;
  return {
    ...state,
    motive: { ...state.motive, engineHits, immobilized: true },
  };
}

/**
 * Turret destroyed: record the turret as a destroyed location and destroy
 * the vehicle, mirroring MegaMek `Tank.CRIT_TURRET_DESTROYED`
 * (destroyLocation + destroyEntity "turret blown off").
 */
function applyTurretDestroyed(state: IVehicleCombatState): IVehicleCombatState {
  const turretLocation = VehicleLocation.TURRET;
  return {
    ...state,
    destroyedLocations: state.destroyedLocations.includes(turretLocation)
      ? state.destroyedLocations
      : [...state.destroyedLocations, turretLocation],
    destroyed: true,
    destructionCause: 'turret_destroyed',
  };
}

/**
 * VTOL rotor damage: each hit adds 1 MP penalty; the VTOL immobilizes once
 * the accumulated penalty reaches its original cruise MP (MegaMek
 * `VTOL.CRIT_ROTOR_DAMAGE`: setMotiveDamage + immobilize at originalWalkMP).
 */
function applyRotorDamage(state: IVehicleCombatState): IVehicleCombatState {
  const penaltyMP = state.motive.penaltyMP + 1;
  return {
    ...state,
    motive: {
      ...state.motive,
      penaltyMP,
      immobilized:
        state.motive.immobilized || penaltyMP >= state.motive.originalCruiseMP,
    },
  };
}
