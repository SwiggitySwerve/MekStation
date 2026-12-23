import { EngineType } from '@/types/construction/EngineType';
import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import {
  GamePhase,
  IAmmoSlotState,
  type ICriticalHitResolvedPayload,
  type IGameUnit,
  IUnitGameState,
  type IVehicleCombatState,
  IVehicleCritRollResult,
  IVehicleHitLocationResult,
  IVehicleResolveDamageResult,
  VehicleCritKind,
} from '@/types/gameplay';

import type { INativeHitEventWriter } from './nativeAttackHitEvents';

import {
  armorNegatedHit,
  hardenedCriticalModifier,
} from './damage/specialArmor';
import { type D6Roller } from './diceTypes';
import {
  createAmmoExplosionEvent,
  createComponentDestroyedEvent,
  createCriticalHitResolvedEvent,
  createTurretLockedEvent,
  createVehicleCrewStunnedEvent,
  createVehicleImmobilizedEvent,
} from './gameEvents';
import { applyCriticalHitToUnit } from './gameState/damageResolution';
import { vehicleCriticalAvailabilityContext } from './vehicleCriticalAvailability';
import {
  applyVehicleCritEffect,
  rollVehicleCrit,
} from './vehicleCriticalHitResolution';
import { hasEngine } from './vehicleCriticalTables';
import {
  isPrimaryTurretLocked,
  isSecondaryTurretLocked,
} from './vehicleFiringArc';

interface IVehicleCriticalDispatchInput {
  readonly output: INativeHitEventWriter;
  readonly targetDefinition?: IGameUnit;
  readonly targetId: string;
  readonly location: VehicleLocation | VTOLLocation;
  readonly hitLocation: IVehicleHitLocationResult;
  readonly damageResult: IVehicleResolveDamageResult;
  readonly targetState: IUnitGameState;
  readonly d6Roller: D6Roller;
  /** The shooter's bonus to the critical roll (Human TRO). */
  readonly rollBonus?: number;
}

interface IVehicleCriticalDispatchResult {
  readonly vehicle: IVehicleCombatState;
  readonly unit: IUnitGameState;
  /** What the rolls hit, in order. */
  readonly criticals: readonly VehicleCritKind[];
}

/**
 * Critical rolls of one hit: one for a through-armor result of the location
 * table and one for reaching the structure, so a hit can roll twice (MegaMek
 * 48fcb2f64 TWDamageManager.java:273-283, :1763, :1777, :3153-3160).
 */
function criticalRolls(input: IVehicleCriticalDispatchInput): number {
  const [hit] = input.damageResult.locationDamages;
  const throughArmor =
    input.hitLocation.isTAC &&
    hit !== undefined &&
    !armorNegatedHit({ ...hit, transferredDamage: 0 });
  return (throughArmor ? 1 : 0) + (hit?.structureExposed ? 1 : 0);
}

/** Roll the hit's criticals in turn, each on the vehicle the last one left. */
export function resolveVehicleCriticalIfTriggered(
  input: IVehicleCriticalDispatchInput,
): IVehicleCriticalDispatchResult {
  let vehicle = input.damageResult.state;
  let unit = input.targetState;
  const criticals: VehicleCritKind[] = [];
  for (
    let left = criticalRolls(input);
    left > 0 && !vehicle.destroyed;
    left -= 1
  ) {
    const applied = resolveOneVehicleCritical(input, vehicle, unit);
    vehicle = applied.vehicle;
    unit = applied.unit;
    criticals.push(applied.kind);
  }
  return { vehicle, unit, criticals };
}

function resolveOneVehicleCritical(
  input: IVehicleCriticalDispatchInput,
  state: IVehicleCombatState,
  unit: IUnitGameState,
): {
  readonly vehicle: IVehicleCombatState;
  readonly unit: IUnitGameState;
  readonly kind: VehicleCritKind;
} {
  const [hit] = input.damageResult.locationDamages;
  const engineType =
    state.engineType ??
    input.targetDefinition?.vehicleInit?.engineType ??
    EngineType.STANDARD;
  const hasAmmo = hasExplosiveAmmoForVehicle(unit.ammoState);
  const rolledCrit = rollVehicleCrit(input.d6Roller, {
    rollModifier:
      hardenedCriticalModifier(hit, unit.armorTypeByLocation) +
      (input.rollBonus ?? 0),
    location: input.location,
    motionType: state.motionType,
    engineType,
    hasEngine: hasEngine(engineType),
    hasAvailableAmmo: hasAmmo,
    engineAlreadyHit: state.motive.engineHits > 0,
    driverAlreadyHit: state.motive.driverHits > 0,
    commanderAlreadyHit: state.motive.commanderHits > 0,
    sensorHits: unit.componentDamage?.sensorHits,
    turretAlreadyLocked: turretIsLocked(state, input.location),
    vehicleImmobile: state.motive.immobilized,
    ...vehicleCriticalAvailabilityContext(
      input.targetDefinition,
      input.location,
      unit.componentDamage,
    ),
  });
  const critResult = applyVehicleCritEffect(state, rolledCrit, {
    engineType,
    hasAmmoInSlot: hasAmmo,
    secondaryTurret: input.location === VehicleLocation.TURRET_2,
  });

  const critical = emitVehicleCriticalEvents(
    input.output,
    input.targetId,
    input.location,
    critResult.applied,
    critResult.state.destroyed,
    critResult.applied.kind === 'weapon_destroyed'
      ? destroyedGun(input, unit)
      : undefined,
  );

  if (critResult.ammoExplosion) {
    emitAmmoExplosionEvent(
      input.output,
      input.targetId,
      input.location,
      selectExplosiveAmmoForVehicle(unit.ammoState, input.location),
    );
  }

  return {
    vehicle: critResult.state,
    kind: critResult.applied.kind,
    unit: critical ? applyCriticalHitToUnit(unit, critical) : unit,
  };
}

/**
 * The gun a "weapon destroyed" takes: on 1-3 the one the defender would give
 * up, the lowest Battle Value, on 4-6 the highest (MegaMek 48fcb2f64a1b
 * TWGameManager.java:22608-22632). A battle recorded without its vehicles'
 * guns names none and rolls nothing.
 */
function destroyedGun(
  { d6Roller, location, targetDefinition }: IVehicleCriticalDispatchInput,
  unit: IUnitGameState,
): { readonly id: string; readonly name: string } | undefined {
  const guns =
    targetDefinition?.vehicleInit?.criticalAvailability?.weaponsByLocation?.[
      location
    ]?.filter(
      ({ id }) => !unit.componentDamage?.weaponsDestroyed.includes(id),
    ) ?? [];
  if (guns.length === 0) return undefined;
  return d6Roller() < 4 ? guns[guns.length - 1] : guns[0];
}

function turretIsLocked(
  state: IVehicleCombatState,
  location: VehicleLocation | VTOLLocation,
): boolean {
  if (location === VehicleLocation.TURRET) return isPrimaryTurretLocked(state);
  return (
    location === VehicleLocation.TURRET_2 && isSecondaryTurretLocked(state)
  );
}

function emitVehicleCriticalEvents(
  output: INativeHitEventWriter,
  targetId: string,
  location: VehicleLocation | VTOLLocation,
  crit: IVehicleCritRollResult,
  destroyed: boolean,
  gun?: { readonly id: string; readonly name: string },
): ICriticalHitResolvedPayload | undefined {
  if (crit.kind === 'none') {
    return undefined;
  }

  const critical = createCriticalHitResolvedEvent(
    output.gameId,
    output.nextSequence,
    output.turn,
    GamePhase.WeaponAttack,
    targetId,
    location,
    0,
    vehicleCritComponentType(crit.kind),
    gun?.name ?? vehicleCritComponentName(crit.kind),
    crit.kind,
    destroyed || gun !== undefined,
    undefined,
    undefined,
    gun?.id,
  );
  output.emit(
    crit.kind === 'turret_jammed'
      ? {
          ...critical,
          payload: { ...critical.payload, clearableTurretJam: true },
        }
      : critical,
  );

  if (
    crit.kind === 'crew_stunned' ||
    crit.kind === 'commander_hit' ||
    crit.kind === 'copilot_hit'
  ) {
    output.emit(
      createVehicleCrewStunnedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        targetId,
        2,
      ),
    );
  }

  if (crit.kind === 'turret_locked') {
    output.emit(
      createTurretLockedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        targetId,
        location === VehicleLocation.TURRET_2,
      ),
    );
  }

  if (crit.kind === 'weapon_destroyed') {
    output.emit(
      createComponentDestroyedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        targetId,
        location,
        'weapon',
        0,
        gun?.name ?? 'Vehicle weapon',
      ),
    );
  }

  if (crit.kind === 'rotor_destroyed') {
    output.emit(
      createVehicleImmobilizedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        targetId,
        'rotor_destroyed',
      ),
    );
  }
  return critical.payload as ICriticalHitResolvedPayload;
}

function emitAmmoExplosionEvent(
  output: INativeHitEventWriter,
  targetId: string,
  location: VehicleLocation | VTOLLocation,
  explodedAmmo: IAmmoSlotState | undefined,
): void {
  output.emit(
    createAmmoExplosionEvent(
      output.gameId,
      output.nextSequence,
      output.turn,
      GamePhase.WeaponAttack,
      targetId,
      location,
      computeAmmoExplosionDamage(explodedAmmo),
      'CritInduced',
      explodedAmmo
        ? {
            binId: explodedAmmo.binId,
            weaponType: explodedAmmo.weaponType,
            roundsDestroyed: explodedAmmo.remainingRounds,
          }
        : undefined,
    ),
  );
}

const vehicleCritComponentTypes: Record<VehicleCritKind, string> = {
  ammo_explosion: 'ammo',
  cargo_hit: 'cargo',
  commander_hit: 'commander',
  copilot_hit: 'copilot',
  crew_killed: 'crew',
  crew_stunned: 'crew',
  driver_hit: 'driver',
  engine_hit: 'engine',
  flight_stabilizer: 'stabilizer',
  fuel_tank: 'engine',
  none: 'none',
  pilot_hit: 'driver',
  rotor_damage: 'rotor',
  rotor_destroyed: 'rotor',
  sensor_hit: 'sensor',
  stabilizer_hit: 'stabilizer',
  turret_destroyed: 'turret',
  turret_jammed: 'turret',
  turret_locked: 'turret',
  weapon_destroyed: 'weapon',
  weapon_jammed: 'weapon',
};

function vehicleCritComponentType(kind: VehicleCritKind): string {
  return vehicleCritComponentTypes[kind];
}

const vehicleCritComponentNames: Record<VehicleCritKind, string> = {
  ammo_explosion: 'Ammo',
  cargo_hit: 'Cargo',
  commander_hit: 'Commander',
  copilot_hit: 'Copilot',
  crew_killed: 'Crew killed',
  crew_stunned: 'Crew',
  driver_hit: 'Driver',
  engine_hit: 'Engine',
  flight_stabilizer: 'Flight stabilizer',
  fuel_tank: 'Fuel Tank',
  none: 'None',
  pilot_hit: 'Pilot',
  rotor_damage: 'Rotor damage',
  rotor_destroyed: 'Rotor destroyed',
  sensor_hit: 'Sensor',
  stabilizer_hit: 'Stabilizer',
  turret_destroyed: 'Turret destroyed',
  turret_jammed: 'Turret jammed',
  turret_locked: 'Turret locked',
  weapon_destroyed: 'Vehicle weapon',
  weapon_jammed: 'Vehicle weapon jammed',
};

function vehicleCritComponentName(kind: VehicleCritKind): string {
  return vehicleCritComponentNames[kind];
}

function hasExplosiveAmmoForVehicle(
  ammoState: Record<string, IAmmoSlotState> | undefined,
): boolean {
  return Object.values(ammoState ?? {}).some(
    (bin) => bin.isExplosive && bin.remainingRounds > 0,
  );
}

function selectExplosiveAmmoForVehicle(
  ammoState: Record<string, IAmmoSlotState> | undefined,
  location: VehicleLocation | VTOLLocation,
): IAmmoSlotState | undefined {
  const bins = Object.values(ammoState ?? {});
  return (
    bins.find(
      (bin) =>
        bin.location === location && bin.isExplosive && bin.remainingRounds > 0,
    ) ?? bins.find((bin) => bin.isExplosive && bin.remainingRounds > 0)
  );
}

function computeAmmoExplosionDamage(ammo: IAmmoSlotState | undefined): number {
  if (!ammo) {
    return 0;
  }
  return ammo.remainingRounds * (ammo.damagePerRound ?? 1);
}
