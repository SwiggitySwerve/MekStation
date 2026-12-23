import {
  GamePhase,
  IUnitGameState,
  type IVehicleCombatState,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import type { DiceRoller } from './diceTypes';
import type {
  INativeAttackHit,
  INativeHitEventWriter,
} from './nativeAttackHitEvents';

import {
  createAttackResolvedEvent,
  createDamageAppliedEvent,
  createLocationDestroyedEvent,
  createMotiveDamagedEvent,
  createMotivePenaltyAppliedEvent,
  createVehicleImmobilizedEvent,
  createVTOLCrashCheckEvent,
} from './gameEvents';
import { resolveVehicleCriticalIfTriggered } from './gameSessionVehicleCriticalResolution';
import { computeEffectiveMP } from './motiveDamage';
import {
  vehicleHitLocationToArmorKey,
  vehicleResolveDamage,
} from './vehicleDamage';
import { hasAvailableTurret, hasTwoTurrets } from './vehicleFiringArc';
import {
  determineVehicleHitLocationFromRoll,
  hullDownFixesVehicleHit,
  type IVehicleHitLocationOptions,
} from './vehicleHitLocation';

export function emitVehicleAttackHit(
  params: INativeAttackHit,
  vehicleState: IVehicleCombatState,
  output: INativeHitEventWriter,
): ReturnType<typeof mapVehicleDestructionCause> | undefined {
  const targetDefinition = params.roster?.find(
    (unit) => unit.id === params.targetId,
  );
  const hitOptions = buildVehicleHitLocationOptions(
    params.targetState,
    vehicleState.motionType,
  );
  const locationDice = hullDownFixesVehicleHit(
    params.attackDirection,
    hitOptions,
  )
    ? ([0, 0] as const)
    : rollLocationDice(params.diceRoller);
  const hitLocation = determineVehicleHitLocationFromRoll(
    params.attackDirection,
    locationDice,
    hitOptions,
    params.d6Roller,
  );
  const armorLocation = vehicleHitLocationToArmorKey(hitLocation.location);

  output.emit(
    createAttackResolvedEvent(
      output.gameId,
      output.nextSequence,
      output.turn,
      params.attackerId,
      params.targetId,
      params.weaponId,
      params.attackRollTotal,
      params.toHitNumber,
      true,
      armorLocation,
      params.weaponData.damage,
      params.weaponData.heat,
      params.attackDirection,
      params.ammoBinId,
    ),
  );

  const damageResult = vehicleResolveDamage(
    vehicleState,
    hitLocation,
    params.weaponData.damage,
    {
      diceRoller: params.d6Roller,
      armorTypeByLocation: params.targetState.armorTypeByLocation,
      armoredMotiveSystem: targetDefinition?.vehicleInit?.armoredMotiveSystem,
    },
  );

  for (const locationDamage of damageResult.locationDamages) {
    output.emit(
      createDamageAppliedEvent({
        gameId: output.gameId,
        sequence: output.nextSequence,
        turn: output.turn,
        unitId: params.targetId,
        sourceUnitId: params.attackerId,
        location: locationDamage.location,
        damage: locationDamage.damage,
        phaseDamage: locationDamage.phaseDamage,
        armorRemaining: locationDamage.armorRemaining,
        structureRemaining: locationDamage.structureRemaining,
        locationDestroyed: locationDamage.destroyed,
      }),
    );

    if (locationDamage.destroyed) {
      output.emit(
        createLocationDestroyedEvent(
          output.gameId,
          output.nextSequence,
          output.turn,
          params.targetId,
          locationDamage.location,
        ),
      );
    }
  }

  if (damageResult.motiveRoll) {
    const previousMP = computeEffectiveMP(vehicleState.motive);
    const nextMP = computeEffectiveMP(damageResult.state.motive);
    const motiveRoll = damageResult.motiveRoll;

    output.emit(
      createMotiveDamagedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        params.targetId,
        motiveRoll.severity,
        motiveRoll.mpPenalty,
        motiveRoll.dice,
      ),
    );

    if (
      previousMP.cruiseMP !== nextMP.cruiseMP ||
      previousMP.flankMP !== nextMP.flankMP
    ) {
      output.emit(
        createMotivePenaltyAppliedEvent(
          output.gameId,
          output.nextSequence,
          output.turn,
          GamePhase.WeaponAttack,
          params.targetId,
          previousMP.cruiseMP,
          nextMP.cruiseMP,
          nextMP.flankMP,
        ),
      );
    }
  }

  const wasImmobilized = vehicleState.motive.immobilized;
  const nowImmobilized = damageResult.state.motive.immobilized;
  if (!wasImmobilized && nowImmobilized) {
    output.emit(
      createVehicleImmobilizedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        params.targetId,
        damageResult.crashCheckTriggered
          ? 'rotor_destroyed'
          : motiveImmobilizationCause(damageResult.motiveRoll),
      ),
    );
  }

  if (damageResult.crashCheckTriggered) {
    const altitude = vehicleState.altitude ?? 0;
    output.emit(
      createVTOLCrashCheckEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        params.targetId,
        altitude,
        altitude * 10,
      ),
    );
  }

  const critical = resolveVehicleCriticalIfTriggered({
    output,
    targetDefinition,
    targetId: params.targetId,
    location: armorLocation,
    hitLocation,
    damageResult,
    targetState: params.targetState,
    d6Roller: params.d6Roller,
  });

  if (damageResult.unitDestroyed || critical.unitDestroyed) {
    return mapVehicleDestructionCause(
      critical.destructionCause ?? damageResult.destructionCause,
    );
  }
  return undefined;
}

function buildVehicleHitLocationOptions(
  targetState: IUnitGameState,
  motionType: GroundMotionType,
): IVehicleHitLocationOptions {
  return {
    isVTOL: motionType === GroundMotionType.VTOL,
    hasTurret: hasAvailableTurret(targetState),
    hasSecondTurret: hasTwoTurrets(targetState),
    hullDown: {
      active: targetState.hullDown === true,
      backedIntoHullDown: targetState.hullDownEnteredBackwards === true,
    },
  };
}

function rollLocationDice(diceRoller: DiceRoller): readonly [number, number] {
  const { dice } = diceRoller();
  return [dice[0] ?? 0, dice[1] ?? 0];
}

function motiveImmobilizationCause(
  motiveRoll: { readonly roll: number } | undefined,
): 'motive_roll' | 'aggravation' {
  return motiveRoll && motiveRoll.roll < 12 ? 'aggravation' : 'motive_roll';
}

function mapVehicleDestructionCause(
  cause: string | undefined,
): 'damage' | 'ammo_explosion' | 'engine_destroyed' {
  if (cause === 'ammo_explosion' || cause === 'engine_destroyed') {
    return cause;
  }
  return 'damage';
}
