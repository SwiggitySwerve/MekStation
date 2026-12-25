import type { UnitDestroyedCause } from '@/types/gameplay/UnitDestroyedCause';
import type {
  CriticalHitEvent,
  CriticalSlotManifest,
} from '@/utils/gameplay/criticalHitResolution/types';
import type { IResolveDamageResult } from '@/utils/gameplay/damage';

import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IAmmoSlotState,
} from '@/types/gameplay';
import {
  cappedExplosionField,
  caseProtectionForLocation,
  resolveExplosionDamage,
} from '@/utils/gameplay/ammoTracking';
import { lostThisPhase } from '@/utils/gameplay/criticalHitResolution/phaseLosses';
import { explosionPhaseDamageField } from '@/utils/gameplay/damage';
import {
  hasAutomaticSeat,
  recordedBattlefield,
  resolveEjection,
} from '@/utils/gameplay/ejection';
import {
  findExplodingAmmoBin,
  wentWithLimb,
} from '@/utils/gameplay/gameSessionAttackResolution.ammoExplosions';
import { dumpingBinsHit } from '@/utils/gameplay/gameState/ammoDump';
import { withoutLostBin } from '@/utils/gameplay/gameState/criticalHitEquipmentState';
import { applyPilotHit } from '@/utils/gameplay/gameState/damageResolution';
import { applyUnitEjected } from '@/utils/gameplay/gameState/unitExitState';
import { isRiscPulseModuleName } from '@/utils/gameplay/riscPulseModule';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';

import {
  applyDamageResultToState,
  buildDamageState,
} from '../SimulationRunnerState';
import { applyAmmoExplosionPilotDamage } from './ammoExplosionPilotDamage';
import { emitNeuralFeedbackPilotEvent } from './neuralFeedbackEvents';
import { createGameEvent } from './utils';
import { damagePerRoundForBin, emitCritEvents } from './weaponAttackHelpers';
import {
  applyEquipmentCriticalEventsToState,
  persistDamageManifest,
} from './weaponAttackHitResolutionState';
import { applyCriticalPSRTriggers } from './weaponAttackPsrTriggers';

interface ICriticalExplosion {
  readonly location: string;
  readonly damage: number;
  readonly binId?: string;
  readonly equipmentName?: string;
  readonly weaponType?: string;
  readonly roundsDestroyed?: number;
  readonly updatedAmmoState?: Record<string, IAmmoSlotState>;
  readonly rollCriticals?: boolean;
}

interface IExplosionContext {
  readonly events: IGameEvent[];
  readonly gameId: string;
  /** The unit the ammunition or equipment is mounted in. */
  readonly targetId: string;
  /** Actor recorded on the events: the attacker, or the unit itself for heat. */
  readonly unitId: string;
  readonly d6Roller: () => number;
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly optionalRules?: readonly string[];
  readonly phase?: GamePhase;
}

export interface IApplyCritAmmoExplosionsOptions extends IExplosionContext {
  readonly currentState: IGameState;
  readonly damageResult: Pick<IResolveDamageResult, 'criticalEvents'>;
  readonly critUnitDestroyed: boolean;
  readonly critDestructionCause: UnitDestroyedCause | undefined;
}

export interface IApplyCritAmmoExplosionsResult {
  readonly currentState: IGameState;
  readonly critUnitDestroyed: boolean;
  readonly critDestructionCause: UnitDestroyedCause | undefined;
}

export function applyCritAmmoExplosions(
  options: IApplyCritAmmoExplosionsOptions,
): IApplyCritAmmoExplosionsResult {
  const { damageResult, targetId, weaponsByUnit } = options;
  let { currentState, critUnitDestroyed, critDestructionCause } = options;

  for (const evt of damageResult.criticalEvents ?? []) {
    const target = entryAt(currentState.units, targetId);
    if (target.destroyed) break;
    if (wentWithLimb(evt)) {
      const left = withoutLostBin(target, evt.payload);
      const units = { ...currentState.units, [targetId]: left };
      currentState = { ...currentState, units };
      continue;
    }
    // Null for an empty bin, or equipment without represented explosion damage.
    const explosion = resolveCriticalExplosion(
      evt,
      target,
      weaponsByUnit?.get(targetId),
    );
    if (!explosion) continue;

    currentState = applyExplosion(
      options,
      currentState,
      explosion,
      'CritInduced',
    );

    const finalTarget = entryAt(currentState.units, targetId);
    if (finalTarget.destroyed) {
      const explosionCause =
        finalTarget.destructionCause ?? ('ammo_explosion' as const);
      if (
        !critUnitDestroyed ||
        explosionCause === 'pilot_death' ||
        critDestructionCause !== 'pilot_death'
      ) {
        critDestructionCause = explosionCause;
      }
      critUnitDestroyed = true;
    }
  }

  return { currentState, critUnitDestroyed, critDestructionCause };
}

/** Explode each bin being dumped when damage lands on a rear torso. */
export function applyDumpingAmmoExplosions(
  context: IExplosionContext,
  state: IGameState,
  locations: readonly string[],
): IGameState {
  const { targetId, weaponsByUnit } = context;
  return dumpingBinsHit(entryAt(state.units, targetId), locations).reduce(
    (current, bin) => {
      const unit = entryAt(current.units, targetId);
      if (unit.destroyed) return current;
      const emptied = {
        ...unit,
        ammoState: {
          ...unit.ammoState,
          [bin.binId]: { ...bin, remainingRounds: 0 },
        },
      };
      return applyExplosion(
        context,
        { ...current, units: { ...current.units, [targetId]: emptied } },
        {
          location: bin.location,
          binId: bin.binId,
          weaponType: bin.weaponType,
          roundsDestroyed: bin.remainingRounds,
          damage:
            bin.remainingRounds *
            damagePerRoundForBin(bin, weaponsByUnit?.get(targetId)),
        },
        'DumpingHit',
      );
    },
    state,
  );
}

/**
 * One explosion inside a unit, whether a critical hit or heat set it off: the
 * explosion, its damage chain, the criticals the structure takes (with any
 * further explosions), then the pilot's hits.
 */
export function applyExplosion(
  context: IExplosionContext,
  state: IGameState,
  explosion: ICriticalExplosion,
  source: 'CritInduced' | 'HeatInduced' | 'DumpingHit',
): IGameState {
  const { d6Roller, events, gameId, manifestsByUnit, targetId, unitId } =
    context;
  const phase = context.phase ?? GamePhase.WeaponAttack;
  const aboard = entryAt(state.units, targetId);
  const caseProtection = caseProtectionForLocation(aboard, explosion.location);
  const emit = (type: GameEventType, payload: IGameEvent['payload']): void => {
    events.push(
      createGameEvent(
        gameId,
        events.length,
        type,
        state.turn,
        phase,
        payload,
        unitId,
      ),
    );
  };

  emit(GameEventType.AmmoExplosion, {
    unitId: targetId,
    location: explosion.location,
    ...(explosion.binId !== undefined ? { binId: explosion.binId } : {}),
    ...(explosion.equipmentName !== undefined
      ? { equipmentName: explosion.equipmentName }
      : {}),
    ...(explosion.weaponType !== undefined
      ? { weaponType: explosion.weaponType }
      : {}),
    ...(explosion.roundsDestroyed !== undefined
      ? { roundsDestroyed: explosion.roundsDestroyed }
      : {}),
    damage: explosion.damage,
    caseProtection,
    ...cappedExplosionField(
      context.optionalRules,
      explosion.damage,
      caseProtection,
    ),
    source,
  });
  if (
    explosion.binId !== undefined &&
    explosion.weaponType !== undefined &&
    explosion.roundsDestroyed !== undefined
  ) {
    emit(GameEventType.AmmoConsumed, {
      unitId: targetId,
      binId: explosion.binId,
      weaponType: explosion.weaponType,
      roundsConsumed: explosion.roundsDestroyed,
      roundsRemaining: 0,
    });
  }

  const hurtPilot = (current: IGameState): IGameState =>
    applyAmmoExplosionPilotDamage({
      currentState: current,
      events,
      gameId,
      targetId,
      sourceUnitId: unitId,
      phase,
      totalExplosionDamage: explosion.damage,
      optionalRules: context.optionalRules,
      d6Roller,
    }).currentState;
  // An automatic seat: the pilot is hit first and leaves before the damage
  // (TWGameManager.java:24690-24712, TWDamageManager.java:780-787).
  const seatFires = hasAutomaticSeat(aboard, context.optionalRules);
  let entering = state;
  if (seatFires) {
    entering = hurtPilot(state);
    const ejection = resolveEjection(entryAt(entering.units, targetId), {
      ...recordedBattlefield(events, entering),
      reason: 'automatic',
      turn: state.turn,
      d6Roller,
    });
    if (ejection) {
      emit(GameEventType.UnitEjected, ejection.ejected);
      entering = applyUnitEjected(entering, ejection.ejected);
      if (ejection.pilotHit) {
        emit(GameEventType.PilotHit, ejection.pilotHit);
        entering = applyPilotHit(entering, ejection.pilotHit);
      }
    }
  }
  const unit = entryAt(entering.units, targetId);

  const cascade = resolveExplosionDamage({
    unit,
    damageState: buildDamageState(unit),
    location: explosion.location,
    totalDamage: explosion.damage,
    d6Roller,
    manifest: manifestsByUnit?.get(targetId),
    optionalRules: context.optionalRules,
    rollCriticals: explosion.rollCriticals,
    lostThisPhase: lostThisPhase(events, targetId, state.turn, phase),
  });
  const { locationDamages } = cascade.result;
  persistDamageManifest({
    manifestsByUnit,
    targetId,
    manifest: cascade.manifest,
  });
  let currentState = applyDamageResultToState(
    entering,
    targetId,
    cascade.state,
    { ...cascade.result, destructionCause: 'ammo_explosion' },
    cascade.componentDamage,
  );
  const damaged = entryAt(currentState.units, targetId);
  currentState = {
    ...currentState,
    units: {
      ...currentState.units,
      [targetId]: {
        ...damaged,
        // Empty the bin, so nothing can set it off again.
        ...(explosion.updatedAmmoState !== undefined
          ? { ammoState: explosion.updatedAmmoState }
          : {}),
        // Armor blown off and structure lost count toward the 20-point roll
        // (TWRulesExplosions.java:118-119, TWDamageManager.java:1012,1086).
        damageThisPhase: locationDamages.reduce(
          (sum, hit) => sum + hit.armorDamage + hit.structureDamage,
          damaged.damageThisPhase ?? 0,
        ),
      },
    },
  };

  locationDamages.forEach((hit, index) => {
    emit(GameEventType.DamageApplied, {
      unitId: targetId,
      location: hit.location,
      damage: hit.damage,
      ...explosionPhaseDamageField(hit),
      armorRemaining: hit.armorRemaining,
      structureRemaining: hit.structureRemaining,
      locationDestroyed: hit.destroyed,
      sourceUnitId: unitId,
    });
    if (hit.destroyed) {
      emit(GameEventType.LocationDestroyed, {
        unitId: targetId,
        location: hit.location,
        viaTransfer: index > 0,
      });
    }
    if (hit.transferredDamage > 0 && hit.transferLocation) {
      emit(GameEventType.TransferDamage, {
        unitId: targetId,
        fromLocation: hit.location,
        toLocation: hit.transferLocation,
        damage: hit.transferredDamage,
      });
    }
  });

  const criticalEvents = cascade.criticalEvents ?? [];
  emitCritEvents({
    events,
    gameId,
    turn: state.turn,
    attackerId: unitId,
    targetId,
    critEvents: criticalEvents,
    targetAlreadyDestroyed: unit.destroyed,
    targetPilotingSkill: unit.piloting,
    phase,
  });
  currentState = applyCriticalPSRTriggers(
    applyEquipmentCriticalEventsToState(currentState, targetId, criticalEvents),
    criticalEvents,
  );
  currentState = applyCritAmmoExplosions({
    ...context,
    currentState,
    damageResult: { criticalEvents },
    critUnitDestroyed: false,
    critDestructionCause: undefined,
  }).currentState;

  emitNeuralFeedbackPilotEvent({
    events,
    gameId,
    turn: state.turn,
    attackerId: unitId,
    targetId,
    damageResult: cascade,
    target: entryAt(currentState.units, targetId),
    phase,
  });

  return seatFires ? currentState : hurtPilot(currentState);
}

function resolveCriticalExplosion(
  evt: CriticalHitEvent,
  targetNow: IGameState['units'][string],
  targetWeapons: readonly IWeapon[] | undefined,
): ICriticalExplosion | null {
  if (evt.type !== 'critical_hit_resolved') {
    return null;
  }

  if (evt.payload.componentType === 'ammo' && evt.payload.destroyed) {
    const ammoStateOnTarget = targetNow.ammoState ?? {};
    const bin = findExplodingAmmoBin(
      ammoStateOnTarget,
      evt.payload.location,
      evt.payload.ammoBinId,
    );
    if (!bin) return null;

    const damagePerRound = damagePerRoundForBin(bin, targetWeapons);
    return {
      location: bin.location,
      binId: bin.binId,
      weaponType: bin.weaponType,
      roundsDestroyed: bin.remainingRounds,
      damage: bin.remainingRounds * damagePerRound,
      updatedAmmoState: {
        ...ammoStateOnTarget,
        [bin.binId]: { ...bin, remainingRounds: 0 },
      },
    };
  }

  if (
    (evt.payload.componentType === 'equipment' ||
      evt.payload.componentType === 'weapon') &&
    evt.payload.destroyed &&
    evt.payload.explosionDamage !== undefined &&
    evt.payload.explosionDamage > 0
  ) {
    return {
      location: evt.payload.location,
      equipmentName: evt.payload.componentName,
      damage: evt.payload.explosionDamage,
      rollCriticals: !isRiscPulseModuleName(evt.payload.componentName),
    };
  }

  return null;
}
