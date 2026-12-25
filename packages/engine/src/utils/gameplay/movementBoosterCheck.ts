/**
 * The failure checks of MASC and Supercharger, as events. The interactive
 * session, the server's match host, campaign battles, the AI and the
 * simulation runner all make them here, just before a unit moves.
 *
 * MegaMek 48fcb2f64 makes the checks on the first step, before the unit has
 * moved (MovePathHandler.java:2456-2470). A failure is not a fall: the unit
 * takes its damage where it stands and gets another turn to plot its move
 * (MovePathHandler.java:1868-1900).
 */
import type {
  CombatLocation,
  IGameEvent,
  IMovementCapability,
  IPendingPSR,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { MovementType } from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';

import { buildDefaultComponentDamageState } from './componentDamage';
import {
  applyCriticalHitEffect,
  buildDefaultCriticalSlotManifest,
  type CriticalHitEvent,
  selectCriticalSlot,
} from './criticalHitResolution';
import { defaultD6Roller } from './diceTypes';
import {
  createCriticalHitResolvedEvent,
  createMotiveDamagedEvent,
  createPSRResolvedEvent,
  createPSRTriggeredEvent,
} from './gameEvents';
import { appendCritInducedAmmoExplosionEvents } from './gameSessionAttackResolution.ammoExplosions';
import { emitCriticalEvents } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { computeEffectiveMP, motiveMPPenalty } from './motiveDamage';
import {
  hasWorkingMASC,
  hasWorkingSupercharger,
} from './movement/movementBoosterState';
import { calculateRunMP, getMaxMP } from './movement/movementCapability';
import { isSuperchargerName } from './movement/movementEnhancementFailure';
import {
  boosterMPFigures,
  type IMovementEnhancementCheck,
  planMovementEnhancementChecks,
} from './movement/movementEnhancementPlan';
import {
  type IMovementEnhancementResolution,
  resolveMovementEnhancementChecks,
} from './movement/movementEnhancementResolution';
import {
  createMASCFailurePSR,
  createSuperchargerFailurePSR,
} from './pilotingSkillRolls';
import { appendPilotDamage } from './unitFall';

/** A move about to be made, with the MP its route costs. */
interface IBoostedMove {
  readonly unit: IUnitGameState;
  /** The capability the move was validated with. */
  readonly capability: IMovementCapability | undefined;
  readonly movementType: MovementType;
  readonly mpUsed: number;
  /** Heat still to be taken off `capability`; 0 when it already is. */
  readonly heatPenalty: number;
  readonly optionalRules?: readonly string[];
}

/** The booster checks this move owes, in the order they are rolled. */
export function movementBoosterChecks(
  move: IBoostedMove,
): readonly IMovementEnhancementCheck[] {
  const { capability, unit } = move;
  const mascArmed = unit.activeMASC === true && hasWorkingMASC(unit);
  const superchargerArmed =
    unit.activeSupercharger === true && hasWorkingSupercharger(unit);
  if (!capability || (!mascArmed && !superchargerArmed)) return [];
  // A sprint no farther than a boosted run uses the booster as that run does
  // (MoveStep.java:2499-2517).
  const withinRun =
    move.movementType === MovementType.Sprint &&
    move.mpUsed <= getMaxMP(capability, MovementType.Run, move.heatPenalty);
  return planMovementEnhancementChecks({
    movementType: withinRun ? MovementType.Run : move.movementType,
    mpUsed: move.mpUsed,
    unitType: unit.unitType,
    masc: {
      armed: mascArmed,
      level: unit.mascTurnsUsed ?? 0,
      usedThisTurn: unit.mascUsedThisTurn === true,
    },
    supercharger: {
      armed: superchargerArmed,
      level: unit.superchargerTurnsUsed ?? 0,
      usedThisTurn: unit.superchargerUsedThisTurn === true,
    },
    mp: boosterMPFigures(capability, move.heatPenalty),
    optionalRules: move.optionalRules,
  });
}

/** The pending roll one check stands for; also what a forecast shows. */
export function movementBoosterPsr(
  unit: IUnitGameState,
  check: IMovementEnhancementCheck,
  optionalRules?: readonly string[],
): IPendingPSR {
  return check.enhancement === 'MASC'
    ? createMASCFailurePSR(unit.id, check.level, optionalRules)
    : createSuperchargerFailurePSR(unit.id, check.level, optionalRules);
}

/**
 * Whether a ProtoMech runs farther than it could without its myomer booster.
 * Its pilot is then wounded on a 2 of 2d6; the ProtoMech still moves
 * (MovePathHandler.java:1301-1320, ProtoMek.java:454-481).
 */
function strainsMyomerBooster(move: IBoostedMove): boolean {
  const { capability, unit } = move;
  return (
    unit.combatState?.kind === 'proto' &&
    unit.combatState.state.hasMyomerBooster === true &&
    capability !== undefined &&
    move.movementType === MovementType.Run &&
    move.mpUsed > calculateRunMP(getMaxMP(capability, MovementType.Walk))
  );
}

/**
 * Roll the checks a move owes and append what they do. `mayMove` is false
 * after a failure: nothing was declared, and the unit may plot again.
 */
export function appendMovementBoosterChecks<Log extends ICombatLog>(
  session: Log,
  move: IBoostedMove,
  d6Roller: () => D6Roller | undefined,
): { readonly session: Log; readonly mayMove: boolean } {
  if (strainsMyomerBooster(move)) {
    const roller = d6Roller() ?? defaultD6Roller;
    if (roller() + roller() > 2) return { session, mayMove: true };
    const strained = { session, unitId: move.unit.id, d6Roller: roller };
    return {
      session: appendPilotDamage(strained, 1, 'myomer_booster') as Log,
      mayMove: true,
    };
  }
  const checks = movementBoosterChecks(move);
  if (checks.length === 0) return { session, mayMove: true };

  const roller = d6Roller() ?? defaultD6Roller;
  const { unit, optionalRules } = move;
  const { resolutions, passed } = resolveMovementEnhancementChecks({
    checks,
    roller,
    edge: {
      abilities: unit.abilities ?? [],
      pointsRemaining: unit.edgePointsRemaining ?? 0,
      turn: session.currentState.turn,
      unitId: unit.id,
    },
  });
  const rolled = resolutions.reduce(
    (log, resolution) =>
      appendCheckEvents(
        log,
        unit.id,
        movementBoosterPsr(unit, resolution.check, optionalRules),
        resolution,
      ),
    session,
  );
  const { failure } = itemAt(resolutions, resolutions.length - 1);
  return {
    session: failure
      ? appendFailureDamage(rolled, unit.id, failure, roller)
      : rolled,
    mayMove: passed,
  };
}

function appendCheckEvents<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  psr: IPendingPSR,
  resolution: IMovementEnhancementResolution,
): Log {
  const { phase, turn } = session.currentState;
  const base = { gameId: session.id, turn, phase, unitId };
  const append = (log: Log, event: IGameEvent): Log => appendEvent(log, event);
  // A penalty on the dice is recorded as the same penalty on the target.
  const penalty = -resolution.check.rollModifier || 0;
  const triggered = append(
    session,
    createPSRTriggeredEvent({
      ...base,
      sequence: session.events.length,
      reason: psr.reason,
      reasonCode: psr.reasonCode,
      additionalModifier: penalty,
      triggerSource: psr.triggerSource,
      fixedTargetNumber: resolution.check.targetNumber,
    }),
  );
  const usedEdge = resolution.attempts.length > 1;
  return resolution.attempts.reduce(
    (log, attempt) =>
      append(
        log,
        createPSRResolvedEvent({
          ...base,
          sequence: log.events.length,
          targetNumber: resolution.check.targetNumber + penalty,
          roll: attempt.roll,
          modifiers: penalty,
          passed: attempt.passed,
          reason: psr.reason,
          reasonCode: psr.reasonCode,
          ...(usedEdge
            ? {
                edgeTrigger: 'edge_when_masc_fails',
                edgePointsRemaining: resolution.edgePointsRemaining,
                edgeSuperseded: attempt.edgeSuperseded,
                edgeReroll: attempt.edgeReroll,
              }
            : {}),
        }),
      ),
    triggered,
  );
}

/**
 * A vehicle's failed Supercharger is destroyed, and each hit on the table
 * takes one step of motive damage, past heavy damage the engine
 * (Entity.java:16588-16637, TWGameManager.java:6636-6678).
 */
function appendVehicleFailureDamage<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  hits: number,
): Log {
  const { phase, turn } = session.currentState;
  const critical = (
    log: Log,
    componentType: string,
    componentName: string,
    effect: string,
  ): Log =>
    appendEvent(
      log,
      createCriticalHitResolvedEvent({
        gameId: log.id,
        sequence: log.events.length,
        turn,
        phase,
        unitId,
        location: VehicleLocation.BODY,
        slotIndex: 0,
        componentType,
        componentName,
        effect,
        destroyed: true,
      }),
    );

  let current = critical(
    session,
    'equipment',
    'Supercharger',
    'equipment_destroyed',
  );
  for (let hit = 0; hit < hits; hit++) {
    const { combatState } = entryAt(current.currentState.units, unitId);
    if (combatState?.kind !== 'vehicle') return current;
    const { motive } = combatState.state;
    const done = motive.steeringDamage ?? [];
    if (done.includes('heavy')) {
      current = critical(current, 'engine', 'Engine', 'engine_hit');
      continue;
    }
    const severity = done.includes('moderate')
      ? 'heavy'
      : done.includes('minor')
        ? 'moderate'
        : 'minor';
    current = appendEvent(
      current,
      createMotiveDamagedEvent({
        gameId: current.id,
        sequence: current.events.length,
        turn,
        phase,
        unitId,
        severity,
        mpPenalty: motiveMPPenalty(
          severity,
          computeEffectiveMP(motive).cruiseMP,
        ),
      }),
    );
  }
  return current;
}

/**
 * The damage of a failure. MASC: one random slot in every leg the unit has
 * left, MASC itself unharmed (TWRulesEquipment.java:299-312). Supercharger:
 * its own slot, then as many engine slots as the hits roll gave
 * (TWGameManager.java:6636-6678).
 */
function appendFailureDamage<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  failure: NonNullable<IMovementEnhancementResolution['failure']>,
  d6Roller: D6Roller,
): Log {
  let current = session;
  const unit = entryAt(session.currentState.units, unitId);
  if (unit.combatState?.kind === 'vehicle') {
    return appendVehicleFailureDamage(session, unitId, failure.engineHits);
  }
  if (failure.destroyEnhancement) {
    current = hitSlot(current, unitId, d6Roller, superchargerSlot);
  }
  for (let hit = 0; hit < failure.engineHits; hit++) {
    current = hitSlot(current, unitId, d6Roller, engineSlot);
  }
  if (!failure.hitsEveryLeg) return current;

  for (const leg of legsOf(unit)) {
    if (unit.destroyedLocations.includes(leg)) continue;
    current = hitSlot(current, unitId, d6Roller, (manifest) => ({
      location: leg,
      slot: selectCriticalSlot(manifest, leg, d6Roller),
    }));
  }
  return current;
}

type Manifest = NonNullable<IUnitGameState['criticalSlotManifest']>;
type Slot = Manifest[string][number];
type SlotChoice = (
  manifest: Manifest,
) => { readonly location: string; readonly slot: Slot | null } | null;

const superchargerSlot: SlotChoice = (manifest) => {
  for (const [location, slots] of Object.entries(manifest)) {
    const slot = slots.find(
      (entry) =>
        !entry.destroyed &&
        entry.componentType === 'equipment' &&
        isSuperchargerName(entry.componentName),
    );
    if (slot) return { location, slot };
  }
  return null;
};

const engineSlot: SlotChoice = (manifest) => ({
  location: 'center_torso',
  slot:
    manifest.center_torso?.find(
      (entry) => !entry.destroyed && entry.componentType === 'engine',
    ) ?? null,
});

/** Destroy one chosen slot, with whatever its loss sets off. */
function hitSlot<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  d6Roller: D6Roller,
  choose: SlotChoice,
): Log {
  const unit = entryAt(session.currentState.units, unitId);
  if (unit.destroyed) return session;
  const choice = choose(
    unit.criticalSlotManifest ?? buildDefaultCriticalSlotManifest(),
  );
  if (!choice?.slot) return session;

  const criticalEvents: readonly CriticalHitEvent[] = applyCriticalHitEffect(
    choice.slot,
    unitId,
    choice.location,
    unit.componentDamage ?? buildDefaultComponentDamageState(),
  ).events;
  const { phase, turn } = session.currentState;
  return appendCritInducedAmmoExplosionEvents({
    session: emitCriticalEvents(session, criticalEvents, turn, unitId, {
      phase,
      sourceUnitId: unitId,
      emitCriticalHitPrelude: true,
    }),
    criticalEvents,
    targetId: unitId,
    d6Roller,
  });
}

/** Every leg location of the unit: a quad's front legs sit in the arm slots. */
function legsOf(unit: IUnitGameState): readonly CombatLocation[] {
  return [
    'left_leg',
    'right_leg',
    ...(unit.isTripod ? (['center_leg'] as const) : []),
    ...(unit.isQuad ? (['left_arm', 'right_arm'] as const) : []),
  ];
}
