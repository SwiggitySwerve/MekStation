import type {
  CombatLocation,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameState,
  IHeatPayload,
  IPilotHitPayload,
  IPilotWakeUpRolledPayload,
  IConsciousnessRolledPayload,
  IUnitDestroyedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import {
  getFrontCombatLocation,
  torsoStructureMirror,
} from '@/types/gameplay/CombatLocationHelpers';
import {
  isAerospaceHitArc,
  STRUCTURE_ALONE,
} from '@/types/unit/AerospaceArcTypes';
import { PILOT_DEATH_WOUND_THRESHOLD } from '@/utils/gameplay/damage/constants';
import { applyDestroyedLocationPhysicalEquipmentState } from '@/utils/gameplay/physicalAttacks/equipmentLifecycle';

import { clearAttackLinks } from '../attackLinks';
import {
  withCrewHit,
  withCrewSeats,
  wokenPilot,
  woundsAfterHit,
} from '../crewSeats';
import { markCriticalSlotManifestEntryDestroyed } from '../criticalHitResolution/manifest';
import { addCowlDamage } from '../damage/cowl';
import { withMountJam } from '../directionalTorsoMounts';
import { withShieldHits } from '../shields';
import { withLocationLost } from '../torsoLoss';
import { applyCriticalHitComponentDamage } from './criticalHitComponentDamage';
import { applyCriticalHitEquipmentState } from './criticalHitEquipmentState';
import { DEFAULT_COMPONENT_DAMAGE } from './initialization';
import { applyProtoMechCritical } from './protoMechCombatStateUpdates';
import { applySmallUnitDamageToCombatState } from './smallUnitCombatStateUpdates';
import { afterSwitchedGearCritical } from './switchedEquipmentState';
import {
  applyVehicleCriticalToCombatState,
  applyVehicleDamageToCombatState,
  applyVehicleDestroyedToCombatState,
} from './vehicleCombatStateUpdates';

export function applyDamageApplied(
  state: IGameState,
  payload: IDamageAppliedPayload,
): IGameState {
  const stored = state.units[payload.unitId];
  if (!stored) {
    return state;
  }
  const unit = withShieldHits(stored, payload.shieldAbsorbed);

  // The family resolver has already performed every roll and calculation.
  const aerospace =
    unit.combatState?.kind === 'aero' ? payload.aerospaceState : undefined;
  const damageThisPhase =
    (unit.damageThisPhase ?? 0) + (payload.phaseDamage ?? payload.damage);
  // A fogged shooter receives the shot without the target's native snapshot.
  // Keep the last visible hull. An arc label cannot index the armor or SI
  // maps. Legacy and physical hits keep their original location semantics.
  if (
    unit.combatState?.kind === 'aero' &&
    !aerospace &&
    payload.sourceUnitId !== undefined &&
    (isAerospaceHitArc(payload.location) ||
      payload.location === STRUCTURE_ALONE)
  ) {
    return {
      ...state,
      units: { ...state.units, [payload.unitId]: { ...unit, damageThisPhase } },
    };
  }
  const newArmor = { ...unit.armor };
  const newStructure = { ...unit.structure };

  // Bootstrap the retreat
  // baseline. If a producer didn't seed `startingInternalStructure` for
  // this location yet, capture the pre-damage value as the starting
  // baseline. The first damage event for a location is the canonical
  // moment to lock the starting points — by definition the location was
  // at full structure before this hit. After bootstrap the value is
  // immutable for the rest of the match (subsequent damage updates
  // `structure`, never `startingInternalStructure`).
  const newStartingStructure: Record<string, number> = {
    ...(unit.startingInternalStructure ?? {}),
  };
  if (newStartingStructure[payload.location] === undefined) {
    const preDamage = unit.structure[payload.location];
    if (typeof preDamage === 'number') {
      newStartingStructure[payload.location] = preDamage;
    }
  }

  newArmor[payload.location] = payload.armorRemaining;
  newStructure[payload.location] = payload.structureRemaining;
  const mirror = torsoStructureMirror(payload.location);
  if (mirror) newStructure[mirror] = payload.structureRemaining;

  const damaged = {
    armor: newArmor,
    structure: newStructure,
    destroyedLocations: unit.destroyedLocations,
  };
  const held = payload.locationDestroyed
    ? withLocationLost(damaged, payload.location, state.wholeTorsoLoss)
    : damaged;

  const unitAfterDamage: IUnitGameState = {
    ...unit,
    ...withMountJam(unit, payload.location, payload.mountJamRoll),
    armor: aerospace ? { ...aerospace.armorByArc } : held.armor,
    structure: aerospace ? { si: aerospace.currentSI } : held.structure,
    // The aircraft's own state does not know of a pilot's death.
    ...(aerospace ? { destroyed: unit.destroyed || aerospace.destroyed } : {}),
    startingInternalStructure: newStartingStructure,
    destroyedLocations: held.destroyedLocations,
    ...addCowlDamage(unit, [payload]),
    ...(payload.edgePointsRemaining !== undefined
      ? { edgePointsRemaining: payload.edgePointsRemaining }
      : {}),
    destroyedEquipment: payload.criticals
      ? [...unit.destroyedEquipment, ...payload.criticals]
      : unit.destroyedEquipment,
    damageThisPhase,
    combatState: aerospace
      ? { kind: 'aero', state: aerospace }
      : applySmallUnitDamageToCombatState(
          applyVehicleDamageToCombatState(
            unit,
            payload,
            held.destroyedLocations,
          ),
          payload,
        ),
  };

  const updatedUnit: IUnitGameState =
    applyDestroyedLocationPhysicalEquipmentState(
      unitAfterDamage,
      held.destroyedLocations,
    );

  return clearAttackLinks(
    {
      ...state,
      units: {
        ...state.units,
        [payload.unitId]: updatedUnit,
      },
    },
    payload.unitId,
  );
}

export function applyHeatChange(
  state: IGameState,
  payload: IHeatPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) {
    return state;
  }

  return {
    ...state,
    units: {
      ...state.units,
      [payload.unitId]: {
        ...unit,
        heat: payload.newTotal,
        ...(unit.combatState?.kind === 'aero'
          ? {
              combatState: {
                kind: 'aero' as const,
                state: { ...unit.combatState.state, heat: payload.newTotal },
              },
            }
          : {}),
      },
    },
  };
}

export function applyPilotHit(
  state: IGameState,
  payload: IPilotHitPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) {
    return state;
  }

  const pilotWounds = woundsAfterHit(unit, payload);
  const crew = withCrewHit(unit, pilotWounds, payload.knockedOutRoles);
  // A crew goes by its seats: a critical may have killed one since the roll.
  const conscious =
    payload.consciousnessCheckRequired && !unit.crewType
      ? (payload.consciousnessCheckPassed ?? false)
      : crew.pilotConscious;
  const pilotDead = pilotWounds >= PILOT_DEATH_WOUND_THRESHOLD;

  return clearAttackLinks(
    {
      ...state,
      units: {
        ...state.units,
        [payload.unitId]: {
          ...crew,
          pilotWounds,
          pilotConscious: pilotDead ? false : conscious,
          edgePointsRemaining:
            payload.edgePointsRemaining ?? unit.edgePointsRemaining,
          // A pilot killed on the way out leaves the unit as it stood.
          ...(pilotDead && payload.source !== 'ejection'
            ? {
                destroyed: true as const,
                destructionCause: 'pilot_death' as const,
              }
            : {}),
        },
      },
    },
    payload.unitId,
  );
}

export function applyPilotWakeUpRolled(
  state: IGameState,
  { unitId, awake, crewRole }: IPilotWakeUpRolledPayload,
): IGameState {
  const unit = state.units[unitId];
  if (!unit || !awake) return state;
  return {
    ...state,
    units: { ...state.units, [unitId]: wokenPilot(unit, crewRole) },
  };
}

export function applyConsciousnessRolled(
  state: IGameState,
  { unitId, awake, crewRole, edgePointsRemaining }: IConsciousnessRolledPayload,
): IGameState {
  const unit = state.units[unitId];
  if (!unit) return state;
  const after = awake
    ? unit
    : crewRole
      ? withCrewSeats(unit, [crewRole], 'unconscious')
      : { ...unit, pilotConscious: false };
  return clearAttackLinks(
    {
      ...state,
      units: {
        ...state.units,
        [unitId]: {
          ...after,
          edgePointsRemaining: edgePointsRemaining ?? unit.edgePointsRemaining,
        },
      },
    },
    unitId,
  );
}

export function applyUnitDestroyed(
  state: IGameState,
  payload: IUnitDestroyedPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) {
    return state;
  }

  return clearAttackLinks(
    {
      ...state,
      units: {
        ...state.units,
        [payload.unitId]: {
          ...unit,
          destroyed: true,
          destructionCause: payload.cause,
          combatState: applyVehicleDestroyedToCombatState(unit, payload),
        },
      },
    },
    payload.unitId,
  );
}

export function applyCriticalHitResolved(
  state: IGameState,
  payload: ICriticalHitResolvedPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) {
    return state;
  }

  // A rear torso hit names the rear arc; its slots are listed under the torso.
  // The automatic runner marks them there. Other logs keep their recorded fold.
  const slotLocation = state.directResolution
    ? getFrontCombatLocation(payload.location as CombatLocation)
    : payload.location;

  return {
    ...state,
    units: {
      ...state.units,
      [payload.unitId]: applyCriticalHitToUnit(unit, payload, slotLocation),
    },
  };
}

/** One unit's part of the critical hit fold, also used for carried damage. */
export function applyCriticalHitToUnit(
  unit: IUnitGameState,
  payload: ICriticalHitResolvedPayload,
  slotLocation: string = payload.location,
): IUnitGameState {
  const componentDamage = unit.componentDamage ?? {
    ...DEFAULT_COMPONENT_DAMAGE,
  };
  const updatedDamage = applyCriticalHitComponentDamage(
    componentDamage,
    payload,
  );
  const updatedUnit = applyCriticalHitEquipmentState(unit, payload);
  const criticalSlotManifest = markCriticalSlotManifestEntryDestroyed(
    unit.criticalSlotManifest,
    payload,
    slotLocation,
  );

  return afterSwitchedGearCritical(
    {
      ...updatedUnit,
      componentDamage: updatedDamage,
      ...(criticalSlotManifest !== undefined ? { criticalSlotManifest } : {}),
      edgePointsRemaining:
        payload.edgePointsRemaining ?? updatedUnit.edgePointsRemaining,
      combatState:
        updatedUnit.combatState?.kind === 'proto'
          ? applyProtoMechCritical(updatedUnit.combatState, payload)
          : applyVehicleCriticalToCombatState(updatedUnit, payload),
    },
    payload,
    payload.weaponId,
  );
}
