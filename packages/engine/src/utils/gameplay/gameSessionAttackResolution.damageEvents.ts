import type { IUnitDestroyedPayload } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IAmmoSlotState,
  ICombatLog,
} from '@/types/gameplay/GameSessionStateTypes';

import {
  type CombatLocation,
  GamePhase,
  type IGameSession,
  PSRTrigger,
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
import {
  createDamageAppliedEvent,
  createLocationDestroyedEvent,
  createPilotHitEvent,
  createPSRTriggeredEvent,
  createTransferDamageEvent,
} from './gameEvents';
import { appendCritInducedAmmoExplosionEvents } from './gameSessionAttackResolution.ammoExplosions';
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
import { isLegLocation } from './hitLocation';
import { isSmallUnit } from './infantry/identity';
import { checkPhaseDamagePSR } from './pilotingSkillRolls';
import { criticalSlotsNow } from './weaponExplosion';

export type AttackDamageResult = ReturnType<typeof resolveDamagePipeline>;

type AttackLocationDamage =
  AttackDamageResult['result']['locationDamages'][number];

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

function newlyDestroyedLocations(
  previousDestroyedLocations: readonly CombatLocation[],
  currentDestroyedLocations: readonly CombatLocation[],
): readonly CombatLocation[] {
  const previousDestroyedSet = new Set<CombatLocation>(
    previousDestroyedLocations,
  );
  return currentDestroyedLocations.filter(
    (location) => !previousDestroyedSet.has(location),
  );
}

function cascadedArmForLocationDamage(
  locationDamage: AttackLocationDamage,
  newlyDestroyed: readonly CombatLocation[],
): CombatLocation | undefined {
  if (
    locationDamage.location === 'left_torso' &&
    newlyDestroyed.includes('left_arm' as CombatLocation)
  ) {
    return 'left_arm' as CombatLocation;
  }

  if (
    locationDamage.location === 'right_torso' &&
    newlyDestroyed.includes('right_arm' as CombatLocation)
  ) {
    return 'right_arm' as CombatLocation;
  }

  return undefined;
}

export function emitLocationDamageEvents<Log extends ICombatLog>(input: {
  readonly session: Log;
  readonly damageResult: AttackDamageResult;
  readonly previousDestroyedLocations: readonly CombatLocation[];
  readonly turn: number;
  readonly targetId: string;
  readonly d6Roller: D6Roller;
}): Log {
  let currentSession = input.session;
  const newlyDestroyed = newlyDestroyedLocations(
    input.previousDestroyedLocations,
    input.damageResult.state.destroyedLocations,
  );

  const { locationDamages } = input.damageResult.result;
  for (const locationDamage of locationDamages) {
    currentSession = appendEvent(
      currentSession,
      createDamageAppliedEvent({
        gameId: currentSession.id,
        sequence: currentSession.events.length,
        turn: input.turn,
        unitId: input.targetId,
        location: locationDamage.location,
        damage: locationDamage.damage,
        ...phaseDamageField(locationDamage),
        armorRemaining: locationDamage.armorRemaining,
        structureRemaining: locationDamage.structureRemaining,
        locationDestroyed: locationDamage.destroyed,
        ...(locationDamage === locationDamages[0]
          ? mountJamRoll(
              currentSession.currentState.units[input.targetId],
              locationDamage,
              input.d6Roller,
            )
          : {}),
      }),
    );

    if (locationDamage.destroyed) {
      const cascadedArm = cascadedArmForLocationDamage(
        locationDamage,
        newlyDestroyed,
      );
      currentSession = appendEvent(
        currentSession,
        createLocationDestroyedEvent({
          gameId: currentSession.id,
          sequence: currentSession.events.length,
          turn: input.turn,
          unitId: input.targetId,
          location: locationDamage.location,
          cascadedTo: cascadedArm,
          viaTransfer: locationDamage !== locationDamages[0],
        }),
      );

      if (cascadedArm) {
        currentSession = appendEvent(
          currentSession,
          createLocationDestroyedEvent({
            gameId: currentSession.id,
            sequence: currentSession.events.length,
            turn: input.turn,
            unitId: input.targetId,
            location: cascadedArm,
            viaTransfer: false,
          }),
        );
      }
    }

    if (
      locationDamage.transferredDamage > 0 &&
      locationDamage.transferLocation
    ) {
      currentSession = appendEvent(
        currentSession,
        createTransferDamageEvent({
          gameId: currentSession.id,
          sequence: currentSession.events.length,
          turn: input.turn,
          unitId: input.targetId,
          fromLocation: locationDamage.location,
          toLocation: locationDamage.transferLocation,
          damage: locationDamage.transferredDamage,
        }),
      );
    }
  }

  // Engine slots that went with a side torso.
  return emitCriticalEvents(
    currentSession,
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
      armor: target.armor,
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
      recordLostLocation(
        locationDamage.location as CombatLocation,
        criticalResult,
      );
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
  if (
    input.hitLocationRollTotal === 2 &&
    firstHit &&
    !armorNegatedHit(firstHit)
  ) {
    const tacLocation = checkTACTrigger(2, input.arcString);
    if (tacLocation)
      rollUnopened(
        tacLocation,
        hardenedCriticalModifier(
          firstHit,
          input.targetStateForDamage.armorTypeByLocation,
        ),
      );
  }
  const extraRoll =
    input.mineModifier ??
    armorPiercingCriticalModifier(
      input.roundBin,
      firstHit,
      input.targetStateForDamage.armorTypeByLocation,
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

export function emitDamagePsrEvents(input: {
  readonly session: IGameSession;
  readonly damageResult: AttackDamageResult;
  readonly preAttackDamageThisPhase: number;
  readonly turn: number;
  readonly targetId: string;
}): IGameSession {
  let currentSession = input.session;
  // Platoons and squads have nothing to fall over (Entity.java:17088-17100).
  if (isSmallUnit(currentSession.currentState.units[input.targetId]))
    return currentSession;

  for (const locationDamage of input.damageResult.result.locationDamages) {
    if (
      isLegLocation(locationDamage.location) &&
      locationDamage.structureDamage > 0
    ) {
      currentSession = appendEvent(
        currentSession,
        createPSRTriggeredEvent({
          gameId: currentSession.id,
          sequence: currentSession.events.length,
          turn: input.turn,
          phase: GamePhase.WeaponAttack,
          unitId: input.targetId,
          reason: 'Leg damage (internal structure exposed)',
          additionalModifier: 0,
          triggerSource: 'leg_damage',
          basePilotingSkill: skillsInBattle(currentSession, input.targetId)
            .piloting,
          reasonCode: PSRTrigger.LegDamage,
        }),
      );
      break;
    }
  }

  const target = currentSession.currentState.units[input.targetId];
  if (
    target &&
    checkPhaseDamagePSR(target) &&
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
        reason: '20+ damage this phase',
        additionalModifier: 0,
        triggerSource: 'phase_damage_20_plus',
        basePilotingSkill: skillsInBattle(currentSession, input.targetId)
          .piloting,
        reasonCode: PSRTrigger.PhaseDamage20Plus,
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
