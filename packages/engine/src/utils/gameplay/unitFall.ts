/**
 * A falling BattleMech: the one place that turns a fall into events. The
 * interactive session, the server's match host, campaign battles and the
 * simulation runner all fall through here.
 */
import type {
  CombatLocation,
  GamePhase,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHexGrid,
  IPendingPSR,
  IPilotHitPayload,
  IUnitFellPayload,
  IUnitGameState,
  PSRTrigger,
} from '@/types/gameplay';
import type {
  ICombatLog,
  IFallDrop,
} from '@/types/gameplay/GameSessionStateTypes';

import { entryAt, itemAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';

import { dislodgeByFall } from './battlearmor/swarmDislodge';
import { buildDefaultComponentDamageState } from './componentDamage';
import { crewRoster } from './crewSeats';
import {
  checkTACTrigger,
  processTAC,
  resolveCriticalHits,
} from './criticalHitResolution';
import { lostThisPhase } from './criticalHitResolution/phaseLosses';
import {
  armorNegatedHit,
  hardenedCriticalModifier,
  PILOT_DEATH_WOUND_THRESHOLD,
  resolveDamage,
  resolvePilotConsciousnessCheck,
} from './damage';
import {
  fallDirectionToArc,
  type IFallDamageCluster,
  type IFallResult,
  coreSeatbeltFor,
  resolveFall,
  resolveFallPilotDamageAvoidance,
} from './fallMechanics';
import { firingArcToString } from './firingArc';
import {
  createFacingChangedEvent,
  createPilotHitEvent,
  createUnitFellEvent,
} from './gameEvents';
import {
  appendCritInducedAmmoExplosionEvents,
  appendDumpingAmmoExplosions,
} from './gameSessionAttackResolution.ammoExplosions';
import {
  emitLocationDamageEvents,
  emitPilotAndDestructionEvents,
} from './gameSessionAttackResolution.damageEvents';
import {
  appendUnitDestroyedEvent,
  buildDamageStateFromUnit,
  emitCriticalEvents,
} from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { physicalCriticalLocationEvents } from './gameSessionPhysicalCriticals';
import { appendFallMines } from './minefields/sessionMines';
import { fallWaterDepth } from './movement/fallDrop';
import { calculatePSRModifiers } from './pilotingSkillRolls';
import { type IRollGround } from './pilotingSkillRolls/ground';
import { buildPsrUnitModifierInputs } from './pilotingSkillRolls/unitModifierInputs';
import { effectiveSessionGrid } from './sessionTerrain';
import { criticalSlotsNow } from './weaponExplosion';

/** Mass of a unit whose state carries none (synthetic battles only). */
const UNKNOWN_TONNAGE = 65;

export interface IUnitFall {
  readonly unitId: string;
  /**
   * The piloting target the unit failed, without any automatic failure. The
   * pilot rolls against it to avoid a wound, unless the Core seatbelt house
   * rule is on.
   */
  readonly pilotingTarget: number;
  /**
   * Omitted: the unit falls where it stands. Water defaults to what is in the
   * hex the unit is in.
   */
  readonly drop?: IFallDrop;
  /** Mass to use when neither the unit's state nor the roster records it. */
  readonly tonnage?: number;
  /** Set when the fall direction is fixed instead of rolled. */
  readonly fallRoll?: number;
  readonly d6Roller: D6Roller;
  /** The live board. Omitted: the board the battle recorded. */
  readonly grid?: IHexGrid;
  readonly location?: string;
  readonly reason?: string;
  readonly reasonCode?: PSRTrigger;
}

interface IFallStep {
  readonly session: ICombatLog;
  readonly unitId: string;
  readonly d6Roller: D6Roller;
}

interface IFallHitStep extends IFallStep {
  readonly phase: GamePhase;
  /** The log's length before the fall, whose own events are not stamped yet. */
  readonly began: number;
}

/**
 * The piloting target of a check, for a fall that never rolled it: the skill
 * plus the unit's damage, quirks, the ground and the check's own modifier.
 */
export function pilotingTargetFor(
  unit: IUnitGameState,
  piloting: number,
  psr: IPendingPSR,
  optionalRules: readonly string[] | undefined,
  ground: IRollGround,
): number {
  return calculatePSRModifiers({
    psr,
    componentDamage: unit.componentDamage ?? buildDefaultComponentDamageState(),
    pilotWounds: unit.pilotWounds,
    ...buildPsrUnitModifierInputs(unit, ground),
    optionalRules,
    pilotingSkill: piloting,
  }).reduce((target, modifier) => target + modifier.value, piloting);
}

/** What a unit weighs: its state, else the roster, else the fallback. */
export function unitMass(
  unit: Pick<IUnitGameState, 'id' | 'tonnage'>,
  roster?: readonly IGameUnit[],
  fallback = UNKNOWN_TONNAGE,
): number {
  return (
    unit.tonnage ??
    roster?.find(({ id }) => id === unit.id)?.tonnage ??
    fallback
  );
}

/** Append a fall to a session. */
export function appendUnitFall(
  session: IGameSession,
  fall: IUnitFall,
): IGameSession {
  return unitFallEvents(session, fall).reduce(appendEvent, session);
}

/**
 * Every event of one fall, in MegaMek 48fcb2f64 order (`doEntityFall`,
 * TWGameManager.java:24785-25174): the unit goes prone and turns, each 5-point
 * group hits with its criticals, then the pilot rolls to avoid a wound.
 *
 * Dice, in order: the side (d6), a location (2d6) for each group, then for
 * each group whatever its damage and criticals need, then the pilot (2d6) and
 * any consciousness roll, then a mine in the hex. A destroyed unit stops there.
 */
export function unitFallEvents(
  session: ICombatLog,
  fall: IUnitFall,
): readonly IGameEvent[] {
  const { d6Roller, unitId } = fall;
  const { phase, turn } = session.currentState;
  const unit = session.currentState.units[unitId];
  if (!unit || unit.destroyed) return [];

  const height = fall.drop?.height ?? 0;
  const waterDepth =
    fall.drop?.waterDepth ?? standingWaterDepth(session, unit, fall.grid);
  const result = resolveFall(
    unitMass(unit, session.units, fall.tonnage),
    unit.facing,
    d6Roller,
    {
      height,
      waterDepth,
      gravity: session.config.environmentalConditions?.gravity,
      fallRoll: fall.fallRoll,
      isTripod: unit.isTripod,
      edge: {
        pilotAbilities: unit.abilities,
        edgePointsRemaining: unit.edgePointsRemaining,
        turn,
        unitId,
      },
    },
  );
  const edgeSpends = result.clusters.flatMap(({ edge }) => edge ?? []);

  let current: ICombatLog = appendEvent(
    session,
    createUnitFellEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId,
      fallDamage: result.totalDamage,
      newFacing: result.newFacing,
      pilotDamage: 0,
      location: fall.location,
      reason: fall.reason,
      reasonCode: fall.reasonCode,
      ...(edgeSpends.length > 0
        ? {
            edgeRerolls: edgeSpends.map((spend) => ({
              edgeTrigger: spend.edgeTrigger,
              edgeSupersededLocation: spend.edgeSupersededLocation,
            })),
            edgePointsRemaining: itemAt(edgeSpends, edgeSpends.length - 1)
              .edgePointsRemaining,
          }
        : {}),
    }),
  );
  const fellId = itemAt(current.events, current.events.length - 1).id;
  // The torso turns with the hips (TWRulesPSR.java:92-95). UnitFell has never
  // carried the torso, so an older log must not start turning it.
  const { secondaryFacing } = entryAt(current.currentState.units, unitId);
  if (secondaryFacing !== undefined && secondaryFacing !== result.newFacing) {
    current = appendEvent(
      current,
      createFacingChangedEvent({
        gameId: session.id,
        sequence: current.events.length,
        turn,
        phase,
        unitId,
        payload: {
          facing: result.newFacing,
          secondaryFacing: result.newFacing,
        },
      }),
    );
  }

  for (const cluster of result.clusters) {
    if (entryAt(current.currentState.units, unitId).destroyed) break;
    current = appendFallCluster(
      {
        session: current,
        unitId,
        d6Roller,
        phase,
        began: session.events.length,
      },
      cluster,
      result,
    );
  }

  const landed = entryAt(current.currentState.units, unitId);
  const pilotDamage = landed.destroyed
    ? 0
    : resolveFallPilotDamageAvoidance(
        fall.pilotingTarget,
        height,
        d6Roller,
        landed.abilities,
        landed.pilotConscious,
        coreSeatbeltFor(session.config.optionalRules, landed, session.units),
      ).pilotDamage;
  if (pilotDamage > 0) {
    current = appendPilotDamage(
      { session: current, unitId, d6Roller },
      pilotDamage,
      'fall',
    );
  }
  // TWGameManager.java:25160-25162.
  current = appendFallMines(current, {
    unitId,
    grid: fall.grid,
    d6Roller,
  });

  // Any swarming squad comes off the fallen unit (TWGameManager.java:25036).
  current = dislodgeByFall(current, unitId, { d6Roller, waterDepth });

  return current.events
    .slice(session.events.length)
    .map((event) =>
      fallEventInPhase(event, phase, event.id === fellId ? pilotDamage : null),
    );
}

/**
 * The shared weapon-attack emitters stamp the weapon phase. Every event of a
 * fall belongs to the phase it happened in, and `UnitFell` tells the reader
 * what the pilot's roll decided.
 */
function fallEventInPhase(
  event: IGameEvent,
  phase: GamePhase,
  pilotDamage: number | null,
): IGameEvent {
  if (pilotDamage === null) return { ...event, phase };
  return {
    ...event,
    phase,
    payload: { ...(event.payload as IUnitFellPayload), pilotDamage },
  };
}

function standingWaterDepth(
  session: ICombatLog,
  unit: IUnitGameState,
  grid: IHexGrid | undefined,
): number {
  const board = effectiveSessionGrid(session, grid);
  return board ? fallWaterDepth(board, unit.position) : 0;
}

/** One 5-point group: armor and structure, then each critical it earns. */
function appendFallCluster(
  step: IFallHitStep,
  cluster: IFallDamageCluster,
  fall: IFallResult,
): ICombatLog {
  const { d6Roller, unitId } = step;
  const { phase, turn } = step.session.currentState;
  // Before the group's own damage (TWDamageManager.java:950-960).
  const session = appendDumpingAmmoExplosions({
    session: step.session,
    unitId,
    locations: [cluster.location],
    phase,
    d6Roller,
  });
  const struck = entryAt(session.currentState.units, unitId);
  if (struck.destroyed) return session;
  const damageState = buildDamageStateFromUnit(struck);
  const damageResult = resolveDamage(
    { ...damageState, turn },
    cluster.location,
    cluster.damage,
    d6Roller,
    { rollCriticalHits: false, hitKind: 'physical' },
  );
  let current = emitLocationDamageEvents({
    session,
    damageResult,
    previousDestroyedLocations: damageState.destroyedLocations,
    turn,
    targetId: unitId,
    d6Roller,
  });
  current = emitPilotAndDestructionEvents({
    session: current,
    damageResult,
    turn,
    targetId: unitId,
  });

  for (const damaged of damageResult.result.locationDamages) {
    if (damaged.structureDamage <= 0 || damaged.destroyed) continue;
    current = appendFallCritical(
      { ...step, session: current },
      damaged.location as CombatLocation,
      false,
    );
  }

  const [firstHit] = damageResult.result.locationDamages;
  const throughArmorLocation =
    cluster.throughArmor && firstHit && !armorNegatedHit(firstHit)
      ? checkTACTrigger(
          2,
          firingArcToString(fallDirectionToArc(fall.fallDirection)),
        )
      : null;
  return throughArmorLocation
    ? appendFallCritical(
        { ...step, session: current },
        throughArmorLocation,
        true,
        hardenedCriticalModifier(
          itemAt(damageResult.result.locationDamages, 0),
          damageState.armorTypeByLocation,
        ),
        itemAt(damageResult.result.locationDamages, 0)
          .location as CombatLocation,
      )
    : current;
}

/**
 * Roll one critical check and append what it does, including a lost limb or
 * head and exploding ammunition. The piloting checks a critical would queue
 * are dropped: a fall clears every check the unit still owes
 * (TWGameManager.java:25158).
 */
function appendFallCritical(
  step: IFallHitStep,
  location: CombatLocation,
  throughArmor: boolean,
  criticalHitModifier = 0,
  struckLocation = location,
): ICombatLog {
  const { d6Roller, session, unitId } = step;
  const { turn } = session.currentState;
  const unit = entryAt(session.currentState.units, unitId);
  if (unit.destroyed) return session;

  const manifest = criticalSlotsNow(unit);
  const components = unit.componentDamage ?? buildDefaultComponentDamageState();
  const edge = {
    optionalRules: session.config.optionalRules,
    pilotAbilities: unit.abilities,
    edgePointsRemaining: unit.edgePointsRemaining,
    armor: unit.armor,
    destroyedLocations: unit.destroyedLocations,
    lostThisPhase: lostThisPhase(
      session.events,
      unitId,
      turn,
      step.phase,
      step.began,
    ),
    turn,
    unitId,
    criticalHitModifier,
    target: unit,
    struckLocation,
    crewSeats: unit.crewSeats,
  };
  const result = throughArmor
    ? processTAC(unitId, location, manifest, components, d6Roller, edge)
    : resolveCriticalHits(
        unitId,
        location,
        manifest,
        components,
        d6Roller,
        undefined,
        edge,
      );
  let current = emitCriticalEvents(
    session,
    result.events.filter((event) => event.type !== 'psr_triggered'),
    turn,
    unitId,
    { sourceUnitId: unitId, emitCriticalHitPrelude: true },
  );
  current = physicalCriticalLocationEvents({
    gameId: current.id,
    sequence: current.events.length,
    turn,
    unitId,
    location,
    result,
  }).reduce(appendEvent, current);
  return appendCritInducedAmmoExplosionEvents({
    session: current,
    criticalEvents: result.events,
    targetId: unitId,
    d6Roller,
  });
}

/** Wounds a pilot, who rolls to stay awake; the sixth wound ends the unit. */
export function appendPilotDamage(
  step: IFallStep,
  wounds: number,
  source: IPilotHitPayload['source'],
): ICombatLog {
  const { d6Roller, session, unitId } = step;
  const { phase, turn } = session.currentState;
  const unit = entryAt(session.currentState.units, unitId);
  const totalWounds = unit.pilotWounds + wounds;
  const check = resolvePilotConsciousnessCheck(
    totalWounds,
    wounds,
    unit.abilities ?? [],
    d6Roller,
    unit.pilotToughness,
    {
      edgePointsRemaining: unit.edgePointsRemaining,
      turn,
      unitId,
      pilotConscious: unit.pilotConscious,
      crew: crewRoster(unit),
    },
  );
  const killed = totalWounds >= PILOT_DEATH_WOUND_THRESHOLD;
  const current = appendEvent(
    session,
    createPilotHitEvent(
      session.id,
      session.events.length,
      turn,
      phase,
      unitId,
      wounds,
      totalWounds,
      source,
      check.consciousnessCheckRequired,
      !killed && unit.pilotConscious && (check.conscious ?? true),
      {
        knockedOutRoles: check.knockedOutRoles,
        pilotExtraHits: check.pilotExtraHits,
        edgeReroll: check.edgeReroll,
        edgeSuperseded: check.edgeSuperseded,
        edgeTrigger: check.edgeTrigger,
        edgePointsRemaining: check.edgePointsRemaining,
      },
    ),
  );
  return killed
    ? appendUnitDestroyedEvent(current, {
        turn,
        phase,
        unitId,
        cause: 'pilot_death',
      })
    : current;
}
