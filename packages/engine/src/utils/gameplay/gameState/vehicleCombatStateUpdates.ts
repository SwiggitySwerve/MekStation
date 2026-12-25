import type {
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IUnitDestroyedPayload,
  IUnitGameState,
  IVehicleCombatState,
  IGameState,
  IMotiveDamagedPayload,
  IVTOLCrashCheckPayload,
} from '@/types/gameplay';

import { VehicleLocation } from '@/types/construction/UnitLocation';

import { applyMotiveDamageToState } from '../motiveDamage';
import { stunCrew } from '../vehicleCrewStun';
import {
  applyTurretJam,
  applyTurretLocked,
} from '../vehicleCriticalHitResolution';
import { updateUnitState } from './unitStatePatch';

export function applyVehicleMotiveDamaged(
  state: IGameState,
  payload: IMotiveDamagedPayload,
): IGameState {
  return updateUnitState(state, payload.unitId, (unit) => {
    if (unit.combatState?.kind !== 'vehicle') return unit;
    const vehicle = unit.combatState.state;
    return {
      ...unit,
      combatState: {
        kind: 'vehicle',
        state: {
          ...vehicle,
          motive: applyMotiveDamageToState(vehicle.motive, payload),
        },
      },
    };
  });
}

/** Bring a flying vehicle down. Older crash events carry no new altitude. */
export function applyVTOLCrashCheck(
  state: IGameState,
  { altitudeAfter, facing, unitId }: IVTOLCrashCheckPayload,
): IGameState {
  if (altitudeAfter === undefined) return state;
  return updateUnitState(state, unitId, (unit) =>
    unit.combatState?.kind !== 'vehicle'
      ? unit
      : {
          ...unit,
          facing: facing ?? unit.facing,
          combatState: {
            kind: 'vehicle',
            state: { ...unit.combatState.state, altitude: altitudeAfter },
          },
        },
  );
}

type VehicleCombatEnvelope = IUnitGameState['combatState'];
type VehicleDestructionCause = NonNullable<
  IVehicleCombatState['destructionCause']
>;
type VehicleCriticalHandler = (
  vehicle: IVehicleCombatState,
  payload: ICriticalHitResolvedPayload,
) => IVehicleCombatState;

const VEHICLE_CRITICAL_EFFECT_HANDLERS: Readonly<
  Record<string, VehicleCriticalHandler>
> = {
  ammo_explosion: applyAmmoExplosion,
  commander_hit: applyCommanderHit,
  copilot_hit: applyCommanderHit,
  crew_killed: destroyVehicle('crew_killed'),
  crew_stunned: stunCrew,
  driver_hit: applyDriverHit,
  engine_hit: applyEngineHit,
  fuel_tank: destroyVehicle('fuel_tank_explosion'),
  pilot_hit: applyDriverHit,
  rotor_damage: applyRotorDamage,
  rotor_destroyed: immobilizeVehicle,
  turret_destroyed: destroyVehicle('turret_destroyed'),
  turret_jammed: jamTurret,
  turret_locked: lockTurret,
};

export function applyVehicleDamageToCombatState(
  unit: IUnitGameState,
  payload: IDamageAppliedPayload,
  destroyedLocations: readonly string[],
): VehicleCombatEnvelope {
  if (unit.combatState?.kind !== 'vehicle') {
    return unit.combatState;
  }

  const vehicle = unit.combatState.state;
  const armor = {
    ...(vehicle.armor as Record<string, number>),
    [payload.location]: payload.armorRemaining,
  } as IVehicleCombatState['armor'];
  const structure = {
    ...(vehicle.structure as Record<string, number>),
    [payload.location]: payload.structureRemaining,
  } as IVehicleCombatState['structure'];

  return {
    kind: 'vehicle',
    state: {
      ...vehicle,
      armor,
      structure,
      destroyedLocations:
        destroyedLocations as IVehicleCombatState['destroyedLocations'],
    },
  };
}

export function applyVehicleDestroyedToCombatState(
  unit: IUnitGameState,
  payload: IUnitDestroyedPayload,
): VehicleCombatEnvelope {
  if (unit.combatState?.kind !== 'vehicle') {
    return unit.combatState;
  }

  const vehicle = unit.combatState.state;
  return {
    kind: 'vehicle',
    state: {
      ...vehicle,
      destroyed: true,
      destructionCause:
        vehicle.destructionCause ??
        vehicleCauseFromUnitDestroyed(payload.cause),
    },
  };
}

export function applyVehicleCriticalToCombatState(
  unit: IUnitGameState,
  payload: ICriticalHitResolvedPayload,
): VehicleCombatEnvelope {
  if (unit.combatState?.kind !== 'vehicle') {
    return unit.combatState;
  }

  const vehicle = cloneVehicleMutableState(unit.combatState.state);
  const handler = VEHICLE_CRITICAL_EFFECT_HANDLERS[payload.effect];
  return {
    kind: 'vehicle',
    state: handler ? handler(vehicle, payload) : vehicle,
  };
}

function cloneVehicleMutableState(
  vehicle: IVehicleCombatState,
): IVehicleCombatState {
  return { ...vehicle, motive: { ...vehicle.motive } };
}

function vehicleCauseFromUnitDestroyed(
  cause: IUnitDestroyedPayload['cause'],
): IVehicleCombatState['destructionCause'] {
  if (cause === 'ammo_explosion' || cause === 'engine_destroyed') {
    return cause;
  }
  return 'damage';
}

function destroyVehicle(
  cause: VehicleDestructionCause,
): VehicleCriticalHandler {
  return (vehicle) => ({
    ...vehicle,
    destroyed: true,
    destructionCause: cause,
  });
}

/** Battles recorded before the blast was resolved wrecked the vehicle here. */
function applyAmmoExplosion(
  vehicle: IVehicleCombatState,
  payload: ICriticalHitResolvedPayload,
): IVehicleCombatState {
  return payload.blastFollows
    ? vehicle
    : destroyVehicle('ammo_explosion')(vehicle, payload);
}

function applyDriverHit(vehicle: IVehicleCombatState): IVehicleCombatState {
  const driverHits = vehicle.motive.driverHits + 1;
  return {
    ...vehicle,
    motive: { ...vehicle.motive, driverHits },
    ...(driverHits >= 2
      ? { destroyed: true as const, destructionCause: 'crew_killed' as const }
      : {}),
  };
}

function applyCommanderHit(vehicle: IVehicleCombatState): IVehicleCombatState {
  const commanderHits = vehicle.motive.commanderHits + 1;
  return {
    ...vehicle,
    motive: {
      ...stunCrew(vehicle).motive,
      commanderHits,
    },
    ...(commanderHits >= 2
      ? { destroyed: true as const, destructionCause: 'crew_killed' as const }
      : {}),
  };
}

function applyEngineHit(vehicle: IVehicleCombatState): IVehicleCombatState {
  const engineHits = vehicle.motive.engineHits + 1;
  return {
    ...vehicle,
    motive: { ...vehicle.motive, engineHits, immobilized: true },
  };
}

function lockTurret(
  vehicle: IVehicleCombatState,
  { location }: ICriticalHitResolvedPayload,
): IVehicleCombatState {
  return applyTurretLocked(vehicle, location === VehicleLocation.TURRET_2);
}

/** Battles recorded before jams could be cleared fold a jam as a lock. */
function jamTurret(
  vehicle: IVehicleCombatState,
  payload: ICriticalHitResolvedPayload,
): IVehicleCombatState {
  return payload.clearableTurretJam
    ? applyTurretJam(vehicle, payload.location === VehicleLocation.TURRET_2)
    : lockTurret(vehicle, payload);
}

function applyRotorDamage(vehicle: IVehicleCombatState): IVehicleCombatState {
  // VTOL rotor damage: each hit adds 1 MP penalty; immobilized once the
  // penalty reaches original cruise MP (MegaMek `VTOL.CRIT_ROTOR_DAMAGE`).
  const penaltyMP = vehicle.motive.penaltyMP + 1;
  return {
    ...vehicle,
    motive: {
      ...vehicle.motive,
      penaltyMP,
      immobilized:
        vehicle.motive.immobilized ||
        penaltyMP >= vehicle.motive.originalCruiseMP,
    },
  };
}

function immobilizeVehicle(vehicle: IVehicleCombatState): IVehicleCombatState {
  return {
    ...vehicle,
    motive: { ...vehicle.motive, immobilized: true },
  };
}
