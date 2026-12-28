import type { IUnitDestroyedPayload } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IAmmoSlotState,
  ICombatLog,
} from '@/types/gameplay/GameSessionStateTypes';

import {
  type CombatLocation,
  GamePhase,
  type IGameSession,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type {
  CriticalHitEvent,
  ICriticalRollOptions,
} from './criticalHitResolution/types';
import type { D6Roller } from './diceTypes';

import { armorPiercingCriticalModifier } from './armorPiercing';
import { buildDefaultComponentDamageState } from './componentDamage';
import { skillsInBattle } from './crewSeats';
import {
  checkTACTrigger,
  processTAC,
  resolveCriticalHits,
} from './criticalHitResolution';
import { lostThisPhase } from './criticalHitResolution/phaseLosses';
import {
  armorNegatedHit,
  hardenedCriticalModifier,
  phaseDamageField,
  type resolveDamage as resolveDamagePipeline,
} from './damage';
import { mountJamRoll } from './directionalTorsoMounts';
import { type firingArcToString } from './firingArc';
import { createPilotHitEvent, createPSRTriggeredEvent } from './gameEvents';
import { appendCritInducedAmmoExplosionEvents } from './gameSessionAttackResolution.ammoExplosions';
import { appendLocationDamageEvents } from './gameSessionAttackResolution.locationEvents';
import {
  appendNeuralFeedbackEvents,
  withBufferedFeedback,
} from './gameSessionAttackResolution.neuralFeedback';
import {
  appendUnitDestroyedEvent,
  emitCriticalEvents,
} from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { physicalCriticalLocationEvents } from './gameSessionPhysicalCriticals';
import { isSmallUnit } from './infantry/identity';
import { checkPhaseDamagePSR } from './pilotingSkillRolls';
import { criticalSlotsNow } from './weaponExplosion';

export type AttackDamageResult = ReturnType<typeof resolveDamagePipeline>;

/** The struck unit is added at each roll, as the hit has left it by then. */
export type CriticalEdgeOptionsFactory = () =>
  | Omit<ICriticalRollOptions, 'target'>
  | undefined;

/**
 * A head hit's knock-out reroll is recorded with the wound, after the
 * criticals, so both sides of that gap take the smaller Edge count.
 */
function edgeLeft(recorded?: number, spent?: number): number | undefined {
  return recorded === undefined || spent === undefined
    ? recorded
    : Math.min(recorded, spent);
}

export function emitLocationDamageEvents<Log extends ICombatLog>(input: {
  readonly session: Log;
  readonly damageResult: AttackDamageResult;
  readonly previousDestroyedLocations: readonly CombatLocation[];
  readonly turn: number;
  readonly targetId: string;
  readonly d6Roller: D6Roller;
}): Log {
  const located = appendLocationDamageEvents({
    ...input,
    unitId: input.targetId,
    extraFields: (locationDamage, session, isFirst) => ({
      ...phaseDamageField(locationDamage),
      ...(isFirst
        ? mountJamRoll(
            session.currentState.units[input.targetId],
            locationDamage,
            input.d6Roller,
          )
        : {}),
    }),
  });

  // Engine slots that went with a side torso.
  return emitCriticalEvents(
    located,
    input.damageResult.criticalEvents ?? [],
    input.turn,
    input.targetId,
  );
}

/**
 * Roll and record the criticals of one hit: one set for each location whose
 * structure was damaged, and one through armor on a location roll of 2. The
 * returned damage result carries the wounds a buffered VDNI passes on for them.
 */
export function emitDamageCriticalEvents(input: {
  readonly session: IGameSession;
  readonly damageResult: AttackDamageResult;
  readonly targetStateForDamage: IGameSession['currentState']['units'][string];
  readonly turn: number;
  readonly targetId: string;
  readonly arcString: ReturnType<typeof firingArcToString>;
  readonly hitLocationRollTotal: number;
  readonly d6Roller: D6Roller;
  readonly buildTargetCriticalEdgeOptions: CriticalEdgeOptionsFactory;
  /** The bin the hit's round came from. */
  readonly roundBin?: IAmmoSlotState;
  /** What a glancing blow adds to the critical rolls. */
  readonly glancingModifier?: number;
  /** Of the critical roll a pop-up mine adds; undefined for other weapons. */
  readonly mineModifier?: number;
}): { session: IGameSession; damageResult: AttackDamageResult } {
  let currentSession = input.session;
  const slotHits: CriticalHitEvent[] = [];
  let manifest =
    input.damageResult.manifest ?? criticalSlotsNow(input.targetStateForDamage);
  let targetComponentDamage =
    input.damageResult.componentDamage ??
    input.targetStateForDamage.componentDamage ??
    buildDefaultComponentDamageState();
  const criticalEdgeOptions = () => {
    const options = input.buildTargetCriticalEdgeOptions();
    const { events, currentState } = currentSession;
    const target = entryAt(currentState.units, input.targetId);
    return {
      ...options,
      target,
      destroyedLocations: target.destroyedLocations,
      lostThisPhase: lostThisPhase(
        events,
        input.targetId,
        input.turn,
        GamePhase.WeaponAttack,
      ),
      edgePointsRemaining: edgeLeft(
        options?.edgePointsRemaining,
        input.damageResult.result.pilotDamage?.edgePointsRemaining,
      ),
    };
  };

  // A limb or head the critical took off is gone, whatever armor it had left.
  const recordLostLocation = (
    location: CombatLocation,
    result: ReturnType<typeof resolveCriticalHits>,
  ): void => {
    const target = entryAt(currentSession.currentState.units, input.targetId);
    if (target.destroyedLocations.includes(location)) return;
    currentSession = physicalCriticalLocationEvents({
      gameId: currentSession.id,
      sequence: currentSession.events.length,
      turn: input.turn,
      unitId: input.targetId,
      location,
      phase: GamePhase.WeaponAttack,
      result,
    }).reduce(appendEvent, currentSession);
  };

  for (const locationDamage of input.damageResult.result.locationDamages) {
    if (locationDamage.structureDamage > 0 && !locationDamage.destroyed) {
      const criticalResult = resolveCriticalHits(
        input.targetId,
        locationDamage.location as CombatLocation,
        manifest,
        targetComponentDamage,
        input.d6Roller,
        undefined,
        criticalEdgeOptions(),
      );
      slotHits.push(...criticalResult.events);
      currentSession = emitCriticalEvents(
        currentSession,
        criticalResult.events,
        input.turn,
        input.targetId,
      );
      recordLostLocation(locationDamage.location, criticalResult);
      manifest = criticalResult.updatedManifest;
      targetComponentDamage = criticalResult.updatedComponentDamage;
      const beforeExplosions = currentSession;
      currentSession = appendCritInducedAmmoExplosionEvents({
        session: currentSession,
        criticalEvents: criticalResult.events,
        targetId: input.targetId,
        d6Roller: input.d6Roller,
      });
      if (currentSession !== beforeExplosions) {
        // Explosions can score criticals of their own; carry those forward.
        const exploded = entryAt(
          currentSession.currentState.units,
          input.targetId,
        );
        manifest = exploded.criticalSlotManifest ?? manifest;
        targetComponentDamage =
          exploded.componentDamage ?? targetComponentDamage;
      }
    }
  }

  const [firstHit] = input.damageResult.result.locationDamages;
  // One more critical roll, whether or not the damage opened the location.
  const rollUnopened = (location: CombatLocation, modifier: number): void => {
    const edgeOptions = criticalEdgeOptions();
    const result = processTAC(
      input.targetId,
      location,
      manifest,
      targetComponentDamage,
      input.d6Roller,
      {
        ...edgeOptions,
        criticalHitModifier: (edgeOptions.criticalHitModifier ?? 0) + modifier,
        struckLocation: firstHit?.location as CombatLocation | undefined,
      },
    );
    manifest = result.updatedManifest;
    targetComponentDamage = result.updatedComponentDamage;
    slotHits.push(...result.events);
    currentSession = emitCriticalEvents(
      currentSession,
      result.events,
      input.turn,
      input.targetId,
    );
    recordLostLocation(location, result);
    currentSession = appendCritInducedAmmoExplosionEvents({
      session: currentSession,
      criticalEvents: result.events,
      targetId: input.targetId,
      d6Roller: input.d6Roller,
    });
  };

  // A hit without damage lists no location and scores no critical
  // (TWDamageManager.java:796).
  const tacLocation = checkTACTrigger(
    input.hitLocationRollTotal,
    input.arcString,
  );
  if (tacLocation && firstHit && !armorNegatedHit(firstHit))
    rollUnopened(
      tacLocation,
      hardenedCriticalModifier(
        firstHit,
        input.targetStateForDamage.armorTypeByLocation,
      ),
    );
  const extraRoll =
    input.mineModifier ??
    armorPiercingCriticalModifier(
      input.roundBin,
      firstHit,
      input.targetStateForDamage.armorTypeByLocation,
      input.glancingModifier,
    );
  if (firstHit && !firstHit.destroyed && extraRoll !== undefined)
    rollUnopened(firstHit.location as CombatLocation, extraRoll);

  return {
    session: currentSession,
    damageResult: withBufferedFeedback({
      damageResult: input.damageResult,
      before: input.targetStateForDamage,
      now: entryAt(currentSession.currentState.units, input.targetId),
      criticalEvents: slotHits,
      roller: input.d6Roller,
    }),
  };
}

/** Ask for the phase-damage check on the hit that crosses its threshold. */
export function emitDamagePsrEvents(input: {
  readonly session: IGameSession;
  readonly preAttackDamageThisPhase: number;
  readonly turn: number;
  readonly targetId: string;
}): IGameSession {
  let currentSession = input.session;
  // Platoons and squads have nothing to fall over (Entity.java:17088-17100).
  if (isSmallUnit(currentSession.currentState.units[input.targetId]))
    return currentSession;

  const target = currentSession.currentState.units[input.targetId];
  const damagePSR = target && checkPhaseDamagePSR(target);
  if (
    damagePSR &&
    !checkPhaseDamagePSR({
      ...target,
      damageThisPhase: input.preAttackDamageThisPhase,
    })
  ) {
    currentSession = appendEvent(
      currentSession,
      createPSRTriggeredEvent({
        gameId: currentSession.id,
        sequence: currentSession.events.length,
        turn: input.turn,
        phase: GamePhase.WeaponAttack,
        unitId: input.targetId,
        reason: damagePSR.reason,
        additionalModifier: damagePSR.additionalModifier,
        triggerSource: damagePSR.triggerSource,
        basePilotingSkill: skillsInBattle(currentSession, input.targetId)
          .piloting,
        reasonCode: damagePSR.reasonCode,
      }),
    );
  }

  return currentSession;
}

export function emitPilotAndDestructionEvents<Log extends ICombatLog>(input: {
  readonly session: Log;
  readonly phase?: GamePhase;
  readonly damageResult: AttackDamageResult;
  readonly turn: number;
  readonly targetId: string;
}): Log {
  let currentSession = input.session;
  const pilotDamage = input.damageResult.result.pilotDamage;
  const crewLeft =
    currentSession.currentState.units[input.targetId]?.hasEjected === true;

  if (pilotDamage && !crewLeft) {
    currentSession = appendEvent(
      currentSession,
      createPilotHitEvent(
        currentSession.id,
        currentSession.events.length,
        input.turn,
        input.phase ?? GamePhase.WeaponAttack,
        input.targetId,
        pilotDamage.woundsInflicted,
        pilotDamage.totalWounds,
        pilotDamage.source as
          | 'head_hit'
          | 'ammo_explosion'
          | 'mech_destruction',
        pilotDamage.consciousnessCheckRequired,
        pilotDamage.conscious,
        {
          knockedOutRoles: pilotDamage.knockedOutRoles,
          pilotExtraHits: pilotDamage.pilotExtraHits,
          edgeReroll: pilotDamage.edgeReroll,
          edgeSuperseded: pilotDamage.edgeSuperseded,
          edgeTrigger: pilotDamage.edgeTrigger,
          edgePointsRemaining: edgeLeft(
            pilotDamage.edgePointsRemaining,
            currentSession.currentState.units[input.targetId]
              ?.edgePointsRemaining,
          ),
        },
      ),
    );
  }

  currentSession = appendNeuralFeedbackEvents({
    session: currentSession,
    damageResult: input.damageResult,
    turn: input.turn,
    targetId: input.targetId,
    phase: input.phase,
  });

  const target = currentSession.currentState.units[input.targetId];
  // The last of a crew can die of a hit that was counted before its criticals.
  const diedAlone =
    target?.crewSkills !== undefined &&
    target.destroyed &&
    !input.session.currentState.units[input.targetId]?.destroyed;
  if (input.damageResult.result.unitDestroyed || diedAlone) {
    currentSession = appendUnitDestroyedEvent(currentSession, {
      turn: input.turn,
      phase: input.phase ?? GamePhase.WeaponAttack,
      unitId: input.targetId,
      cause:
        (input.damageResult.result
          .destructionCause as IUnitDestroyedPayload['cause']) ??
        (diedAlone ? 'pilot_death' : 'damage'),
    });
  }

  return currentSession;
}
