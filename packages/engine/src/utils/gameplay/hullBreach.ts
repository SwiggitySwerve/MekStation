import { VehicleLocation } from '@/types/construction/UnitLocation';
/**
 * Hull breaches, as MegaMek 48fcb2f64 plays them under Total Warfare. In air too
 * thin to breathe (trace atmosphere and vacuum) a hit can breach a 'Mech's or
 * vehicle's location, a hit life support wounds the pilot and battle armor takes
 * double damage. Caustic or poisonous air gets at the crew through a hole in a
 * vehicle or a 'Mech's head, and at a trooper through a damaged suit. A surface
 * ship's hull can breach in any air. `InteractiveSession` and `GameEngine`
 * battles resolve it here; the simulator (`simulation/`) does not. ProtoMeks
 * only get a report (TWGameManager.java:23923).
 */
import {
  GameEventType,
  GamePhase,
  type IDamageAppliedPayload,
  type IGameSession,
  type ICriticalHitResolvedPayload,
  type ILocationBreachedPayload,
  type IPilotHitPayload,
  type IUnitGameState,
  type VehicleArmorLocation,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import type {
  CriticalHitEvent,
  ICriticalSlotEntry,
} from './criticalHitResolution/types';
import type { D6Roller } from './diceTypes';

import { hitTrooper } from './battlearmor/swarmDislodge';
import { burnedAgain } from './causticAir';
import { buildDefaultComponentDamageState } from './componentDamage';
import { applyActuatorHit } from './criticalHitResolution/actuatorEffects';
import { ENGINE_DESTRUCTION_THRESHOLD } from './criticalHitResolution/constants';
import {
  isHarJelEquipment,
  isHarJelSecondaryCriticalEquipment,
} from './criticalHitResolution/slotEffectPredicates';
import {
  PILOT_DEATH_WOUND_THRESHOLD,
  consciousnessOptions,
  resolvePilotConsciousnessCheck,
} from './damage';
import { hitKindArmorFor } from './damage/specialArmor';
import { roll2d6 } from './diceTypes';
import { createPilotHitEvent } from './gameEvents';
import { createEventBase } from './gameEvents/base';
import {
  appendUnitDestroyedEvent,
  emitCriticalEvents,
} from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { emitVehicleCriticalEvents } from './gameSessionVehicleCriticalResolution';
import { isDumpingAmmo } from './gameState/ammoDump';
import { isLegLocation } from './legLocations';
import { unitSightLevel } from './movement/stacking';
import { buildNativeDamageBatch } from './nativeAttackHitEvents';
import { rerollWithEdge } from './spaModifiers/edgeTriggers';
import { airTooThin } from './thinAir';

/** Whether this battle's hits can breach at all. */
export function breachesHulls(session: IGameSession): boolean {
  return (
    airTooThin({ airConditions: session.config.environmentalConditions }) ||
    Object.values(session.currentState.units).some(
      (unit) => unit.airConditions?.taint || isAfloat(unit),
    )
  );
}

/**
 * What a hole at any location of a vehicle does to its crew in this air, if
 * anything: getVehicleBreachEffect, TaintedAtmosphereRules.java. VTOLs are
 * never breached (TWGameManager.java:23668).
 */
function crewHarm({
  airConditions,
  combatState,
}: IUnitGameState): 'crew_killed' | 'crew_stunned' | undefined {
  if (
    combatState?.kind !== 'vehicle' ||
    combatState.state.motionType === GroundMotionType.VTOL
  )
    return undefined;
  if (airConditions?.taint === 'toxic') return 'crew_killed';
  return airConditions?.taint && airConditions.taintKind === 'caustic'
    ? 'crew_stunned'
    : undefined;
}

/** A ship, hydrofoil or submarine at the surface (`isSurfaceNaval`). */
function isAfloat(unit: IUnitGameState): boolean {
  const level = unitSightLevel(unit);
  return level?.naval === true && level.heldLevel === 0;
}

/**
 * Whether a hit there can breach (`airExposureStatus`, TWGameManager.java:8938).
 * A surface ship is checked in any air at every location but its main turret
 * (:23683-23684). In toxic air it is otherwise only the head of a 'Mech.
 */
function canBreach(unit: IUnitGameState, location: string): boolean {
  if (airTooThin(unit) || crewHarm(unit)) return true;
  if (isAfloat(unit) && location !== VehicleLocation.TURRET) return true;
  return (
    !unit.combatState &&
    location === 'head' &&
    unit.airConditions?.taint === 'toxic'
  );
}

/**
 * The breach checks owed for the events from `fromEvent` on: every location
 * that took damage, and a HarJel system hit by a critical (no roll,
 * TWGameManager.java:20916). With them comes the second wound of a pilot hit in
 * the cockpit. Draws no dice in air that does no harm there.
 */
export function withHullBreaches(
  session: IGameSession,
  fromEvent: number,
  d6Roller: D6Roller,
): IGameSession {
  let next = session;
  for (const event of session.events.slice(fromEvent)) {
    if (event.type === GameEventType.DamageApplied) {
      next = afterDamage(
        next,
        event.payload as IDamageAppliedPayload,
        d6Roller,
      );
    } else if (event.type === GameEventType.CriticalHitResolved) {
      const hit = event.payload as ICriticalHitResolvedPayload;
      const unit = next.currentState.units[hit.unitId];
      if (
        hit.breached &&
        unit &&
        airTooThin(unit) &&
        !unit.combatState &&
        isHarJelEquipment(hit as unknown as ICriticalSlotEntry)
      )
        next = breach(next, hit.unitId, baseLocation(hit.location));
    } else if (event.type === GameEventType.PilotHit) {
      next = burnedAgain(next, event.payload as IPilotHitPayload, d6Roller);
    }
  }
  return next;
}

const baseLocation = (location: string) => location.replace(/_rear$/, '');

/** `breachCheck`, TWGameManager.java:23664-23790. */
function afterDamage(
  session: IGameSession,
  hit: IDamageAppliedPayload,
  d6Roller: D6Roller,
): IGameSession {
  const unit = session.currentState.units[hit.unitId];
  if (unit?.combatState?.kind === 'squad')
    return afterSuitDamage(session, unit, hit, d6Roller);
  const vehicle = unit?.combatState?.kind === 'vehicle';
  if (
    !unit ||
    unit.destroyed ||
    hit.damage <= 0 ||
    hit.locationDestroyed ||
    !canBreach(unit, baseLocation(hit.location)) ||
    (unit.combatState && !vehicle)
  )
    return session;
  const base = baseLocation(hit.location);
  if (isGone(session, unit, base)) return session;

  const torso = base.endsWith('torso');
  const otherFace = hit.location === base ? `${base}_rear` : base;
  const bare =
    hit.armorRemaining <= 0 || (torso && (unit.armor[otherFace] ?? 1) <= 0);
  if (bare) return breach(session, hit.unitId, base);

  const slots = (unit.criticalSlotManifest?.[base] ?? []).filter(
    (slot) => !slot.destroyed && !slot.missing && !slot.breached,
  );
  // Working HarJel holds an armored location without a roll.
  if (slots.some(isHarJelEquipment)) return session;

  // A surface ship breaches on 2 more at every location (:23707-23709). The
  // lower number of a hit from under water is not played.
  const target =
    (unit.airConditions?.atmosphere === 'trace' ? 12 : 10) +
    (isAfloat(unit) ? 2 : 0) -
    (slots.some((slot) => isHarJelSecondaryCriticalEquipment(slot, {}))
      ? 2
      : 0) -
    (hitKindArmorFor(unit.armorTypeByLocation?.[hit.location]) ===
    'impactresistant'
      ? 1
      : 0);
  const first = roll2d6(d6Roller).total;
  const reroll =
    first >= target
      ? rerollWithEdge(unit, 'edge_when_breach', d6Roller)
      : undefined;
  const roll = reroll?.roll ?? first;
  const rolled = {
    target,
    ...reroll,
    roll,
    ...(reroll ? { edgeSupersededRoll: first } : {}),
  };
  const dumping = (vehicle || torso) && isDumpingAmmo(unit);
  if (roll >= target || dumping)
    return breach(session, hit.unitId, base, rolled);
  return reroll
    ? appendCheck(session, {
        unitId: unit.id,
        location: base,
        ...rolled,
        held: true,
      })
    : session;
}

/**
 * Toxic air kills a trooper in a damaged suit on a 9, whatever armor is left,
 * or on a 10 where the suit closes its own holes (`resolveBattleArmorSuitBreach`,
 * TaintedAtmosphereHandler.java:172).
 */
function afterSuitDamage(
  session: IGameSession,
  unit: IUnitGameState,
  { damage, location }: IDamageAppliedPayload,
  d6Roller: D6Roller,
): IGameSession {
  if (
    unit.airConditions?.taint !== 'toxic' ||
    damage <= 0 ||
    (unit.structure[location] ?? 0) <= 0
  )
    return session;
  const target = unit.airSeal === 'harjel' ? 10 : 9;
  const roll = roll2d6(d6Roller).total;
  if (roll < target) return session;
  return hitTrooper(
    appendCheck(session, { unitId: unit.id, location, roll, target }),
    unit.id,
    location,
    (unit.armor[location] ?? 0) + 1,
  );
}

/** Record a breach, or a point of Edge that prevented one. */
function appendCheck(
  session: IGameSession,
  payload: ILocationBreachedPayload,
): IGameSession {
  const { turn, phase } = session.currentState;
  return appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.LocationBreached,
      turn,
      phase,
      payload.unitId,
    ),
    payload,
  });
}

/** A location that is already off, or already breached. */
function isGone(
  session: IGameSession,
  unit: IUnitGameState,
  location: string,
): boolean {
  return (
    unit.destroyedLocations.includes(location) ||
    session.events.some(
      ({ type, payload }) =>
        type === GameEventType.LocationBreached &&
        !(payload as ILocationBreachedPayload).held &&
        (payload as ILocationBreachedPayload).unitId === unit.id &&
        (payload as ILocationBreachedPayload).location === location,
    )
  );
}

/** `breachLocation`, TWGameManager.java:23800-23925. */
function breach(
  session: IGameSession,
  unitId: string,
  location: string,
  rolled: Omit<ILocationBreachedPayload, 'unitId' | 'location'> = {},
): IGameSession {
  const unit = session.currentState.units[unitId];
  if (!unit || unit.destroyed || isGone(session, unit, location))
    return session;
  const { turn, phase } = session.currentState;

  // Breached leg actuators call for the piloting rolls a critical would, unless
  // the leg counts as lost: then the 'Mech falls (`lostLegPSR`).
  const psrs: CriticalHitEvent[] = [];
  const legLost = unit.coreBreachedLeg && isLegLocation(location, unit);
  if (!unit.combatState && !unit.prone && !legLost) {
    for (const slot of unit.criticalSlotManifest?.[location] ?? []) {
      if (slot.actuatorType && !slot.destroyed && !slot.breached)
        applyActuatorHit(
          slot,
          unitId,
          location,
          unit.componentDamage ?? buildDefaultComponentDamageState(),
          psrs,
          { optionalRules: session.config.optionalRules },
        );
    }
  }

  let next = appendCheck(session, { unitId, location, ...rolled });
  const destroy = (cause: 'damage' | 'pilot_death' | 'engine_destroyed') =>
    appendUnitDestroyedEvent(next, { turn, phase, unitId, cause });

  const harm = airTooThin(unit) ? undefined : crewHarm(unit);
  if (harm) {
    next = harmCrew(next, unitId, location as VehicleArmorLocation, harm);
    return harm === 'crew_killed' ? destroy('damage') : next;
  }
  // In thin air a vehicle is lost with any breach.
  if (unit.combatState || location === 'center_torso') return destroy('damage');
  if (location === 'head') return destroy('pilot_death');
  next = emitCriticalEvents(next, psrs, turn, unitId, { phase });
  if (location === 'left_torso') next = breach(next, unitId, 'left_arm');
  if (location === 'right_torso') next = breach(next, unitId, 'right_arm');
  const engineHits =
    next.currentState.units[unitId]?.componentDamage?.engineHits ?? 0;
  return engineHits >= ENGINE_DESTRUCTION_THRESHOLD
    ? destroy('engine_destroyed')
    : next;
}

/** The crew critical that harmful air brings (TaintedAtmosphereHandler.java). */
export function harmCrew(
  session: IGameSession,
  unitId: string,
  location: VehicleArmorLocation,
  kind: 'crew_killed' | 'crew_stunned',
): IGameSession {
  const { turn, phase } = session.currentState;
  return buildNativeDamageBatch(
    {
      gameId: session.id,
      turn,
      phase,
      history: session.events,
      targetId: unitId,
      attackerId: unitId,
    },
    (output) => {
      emitVehicleCriticalEvents(
        output,
        unitId,
        location,
        { dice: [0, 0], roll: 0, kind },
        kind === 'crew_killed',
      );
      return undefined;
    },
  ).reduce((log, event) => appendEvent(log, { ...event, phase }), session);
}

/**
 * The End Phase in thin air: a 'Mech with its head life support hit wounds its
 * pilot (`checkForSuffocation`, TWGameManager.java:18174-18192).
 */
export function resolveSuffocation(
  session: IGameSession,
  d6Roller: D6Roller,
): IGameSession {
  let next = session;
  for (const unit of Object.values(session.currentState.units)) {
    if (
      unit.destroyed ||
      unit.combatState ||
      !airTooThin(unit) ||
      !(unit.componentDamage?.lifeSupport ?? 0) ||
      // A torso cockpit keeps its life support out of the head.
      /torso/i.test(unit.cockpitType ?? '') ||
      unit.pilotWounds >= PILOT_DEATH_WOUND_THRESHOLD
    )
      continue;
    const total = unit.pilotWounds + 1;
    const check = resolvePilotConsciousnessCheck(
      total,
      1,
      unit.abilities ?? [],
      d6Roller,
      unit.pilotToughness,
      consciousnessOptions(unit, session.currentState.turn, GamePhase.End),
    );
    next = appendEvent(
      next,
      createPilotHitEvent(
        next.id,
        next.events.length,
        next.currentState.turn,
        GamePhase.End,
        unit.id,
        1,
        total,
        'suffocation',
        check.consciousnessCheckRequired,
        unit.pilotConscious &&
          (check.conscious ?? true) &&
          total < PILOT_DEATH_WOUND_THRESHOLD,
        {
          knockedOutRoles: check.knockedOutRoles,
          pilotExtraHits: check.pilotExtraHits,
          edgePointsRemaining: check.edgePointsRemaining,
          edgeTrigger: check.edgeTrigger,
          edgeSuperseded: check.edgeSuperseded,
          edgeReroll: check.edgeReroll,
        },
      ),
    );
  }
  return next;
}
