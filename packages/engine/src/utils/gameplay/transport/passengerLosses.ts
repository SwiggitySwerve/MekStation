/**
 * What becomes of the units aboard a vehicle that is hit or lost (MegaMek
 * 48fcb2f64). A cargo hit wounds one of them; from a wreck each gets out on a
 * roll, or is lost with it. Ground vehicles only: nothing else carries yet.
 *
 * Two differences: a vehicle that sinks has the cause of any other loss here, so
 * its passengers roll too, and so do those of one whose crew is killed, which
 * counts as destroyed.
 */
import type {
  Facing,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IGameSession,
  IHexCoordinate,
  IUnitDestroyedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { FiringArc, GameEventType, MovementType } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import type { D6Roller } from '../diceTypes';

import { selectSlotFromLocation } from '../criticalHitResolution/selection';
import { createEventBase } from '../gameEvents/base';
import { appendUnitDestroyedEvent } from '../gameSessionAttackResolutionHelpers';
import { appendEvent } from '../gameSessionEvents';
import { passengersOf } from '../gameState/passengerState';
import { hexNeighbors } from '../hexMath';
import {
  getMaxMP,
  getMovementStepCostBreakdown,
  movementCostContextForCapability,
} from '../movement/calculations';
import { pilotMovementFacts } from '../movement/costContext';
import { movementModeForPath } from '../movement/mode';
import { isLargeSupportTank } from '../movement/stacking';
import { resolveNativeMeleeHitEvents } from '../nativeAttackHitEvents';
import { directionFromAdjacent } from '../physicalAttacks/displacementValidationCore';
import { getOffRefusal, type ICargoField } from './cargoOrder';

type IScene = Pick<ICargoField, 'grid' | 'movementByUnit'> & {
  readonly d6Roller: D6Roller;
};

/**
 * The losses among passengers owed for the events from `fromEvent` on. Draws no
 * dice for a battle in which nobody rides.
 */
export function withPassengerLosses(
  session: IGameSession,
  fromEvent: number,
  scene: IScene,
): IGameSession {
  if (!session.currentState.passengers) return session;
  let next = session;
  session.events.slice(fromEvent).forEach((event, index) => {
    if (event.type === GameEventType.CriticalHitResolved) {
      const hit = event.payload as ICriticalHitResolvedPayload;
      if (hit.cargoDamage)
        next = cargoHit(next, hit.unitId, hit.cargoDamage, scene);
    } else if (event.type === GameEventType.UnitDestroyed) {
      const lost = event.payload as IUnitDestroyedPayload;
      next = leaveWreck(
        next,
        lost,
        blewUp(session, lost, fromEvent + index),
        scene,
      );
    }
  });
  return next;
}

/**
 * One passenger at random takes the whole damage (TWGameManager.java:
 * 22373-22384). It is in no hex, so not in the open, and nobody gets the kill.
 */
function cargoHit(
  session: IGameSession,
  carrierId: string,
  damage: number,
  { d6Roller }: IScene,
): IGameSession {
  const aboard = passengersOf(session.currentState, carrierId);
  const struck =
    aboard.length > 1
      ? selectSlotFromLocation(aboard, d6Roller, () => true)
      : aboard[0];
  if (!struck) return session;
  const events: readonly IGameEvent[] =
    resolveNativeMeleeHitEvents({
      gameId: session.id,
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      history: session.events,
      roster: session.units,
      attackerId: struck.unit.id,
      attackerPosition: undefined,
      targetState: struck.unit,
      damage,
      hitArc: FiringArc.Front,
      fromFront: true,
      aboard: true,
      d6Roller,
    }) ?? [];
  return events.reduce(appendEvent, session);
}

/** Whether a blast inside took the vehicle, which nobody aboard survives. */
function blewUp(
  { events, currentState }: IGameSession,
  { unitId, cause }: IUnitDestroyedPayload,
  at: number,
): boolean {
  if (cause === 'ammo_explosion' || cause === 'fire') return true;
  const combat = currentState.units[unitId]?.combatState;
  if (
    combat?.kind === 'vehicle' &&
    combat.state.destructionCause === 'fuel_tank_explosion'
  )
    return true;
  // A gun that went up and took the last structure of its side: of all that
  // befell the vehicle, the last damage follows the critical hit on that gun.
  const [gun, blast] = events
    .slice(0, at)
    .filter(
      ({ type, payload }) =>
        (type === GameEventType.DamageApplied ||
          type === GameEventType.CriticalHitResolved) &&
        (payload as IDamageAppliedPayload).unitId === unitId,
    )
    .slice(-2);
  return (
    blast?.type === GameEventType.DamageApplied &&
    gun?.type === GameEventType.CriticalHitResolved &&
    (gun.payload as ICriticalHitResolvedPayload).explosionDamage !== undefined
  );
}

/** The highest die with which `unit` gets out (TWGameManager.java:24222-24252). */
function escapesOn(
  carrier: IUnitGameState,
  unit: IUnitGameState,
  { movementByUnit }: IScene,
): number {
  const { combatState } = carrier;
  if (combatState?.kind !== 'vehicle') return 0;
  const { motionType } = combatState.state;
  const moves = movementByUnit.get(unit.id);
  switch (motionType) {
    case GroundMotionType.NAVAL:
    case GroundMotionType.HYDROFOIL:
      if (moves?.movementMode === 'umu') return 3;
      if (moves?.movementMode === 'vtol') return 2;
      return (moves?.jumpMP ?? 0) > 0 ? 1 : 0;
    case GroundMotionType.SUBMARINE:
      return moves?.movementMode === 'umu' ? 1 : 0;
    default:
      return 4;
  }
}

/** Everyone still aboard a lost vehicle, in the order they boarded. */
function leaveWreck(
  session: IGameSession,
  { unitId: carrierId }: IUnitDestroyedPayload,
  hopeless: boolean,
  scene: IScene,
): IGameSession {
  let next = session;
  for (const { unit } of passengersOf(session.currentState, carrierId)) {
    const { turn, phase, units } = next.currentState;
    const carrier = units[carrierId];
    if (!carrier) return next;
    const highest = hopeless ? 0 : escapesOn(carrier, unit, scene);
    const escapeRoll = highest > 0 ? scene.d6Roller() : undefined;
    const position =
      escapeRoll !== undefined && escapeRoll <= highest
        ? wayOut(next, carrier, unit, scene)
        : undefined;
    if (!position) {
      next = appendUnitDestroyedEvent(next, {
        turn,
        phase,
        unitId: unit.id,
        cause: 'damage',
      });
      continue;
    }
    next = appendEvent(next, {
      ...createEventBase(
        next.id,
        next.events.length,
        GameEventType.UnitGotOff,
        turn,
        phase,
        carrierId,
      ),
      payload: {
        unitId: unit.id,
        carrierId,
        position,
        facing: (directionFromAdjacent(carrier.position, position) ??
          0) as Facing,
        turn,
        escapeRoll,
      },
    });
  }
  return next;
}

/**
 * Where a survivor stands: beside the wreck or, from a large support vehicle,
 * in the hex around it that costs the least of its run
 * (`findLegalDismount`, TWGameManager.java:24346-24430).
 */
function wayOut(
  { currentState, config }: IGameSession,
  carrier: IUnitGameState,
  unit: IUnitGameState,
  { grid, movementByUnit }: IScene,
): IHexCoordinate | undefined {
  const field = { grid, movementByUnit, config };
  const standsAt = (position: IHexCoordinate): boolean =>
    getOffRefusal(currentState, { ...carrier, position }, unit.id, field) ===
    undefined;
  if (standsAt(carrier.position)) return carrier.position;
  const capability = movementByUnit.get(unit.id);
  if (!isLargeSupportTank(carrier) || !capability) return undefined;
  let best: { readonly hex: IHexCoordinate; readonly cost: number } | undefined;
  for (const hex of hexNeighbors(carrier.position)) {
    const { mpCost: cost, blockedReason } = getMovementStepCostBreakdown(
      grid,
      hex,
      movementModeForPath(MovementType.Walk, capability),
      carrier.position,
      {
        ...movementCostContextForCapability(MovementType.Walk, capability),
        ...pilotMovementFacts(unit),
      },
    );
    if (
      blockedReason === undefined &&
      cost <= getMaxMP(capability, MovementType.Run) &&
      (!best || cost < best.cost) &&
      standsAt(hex)
    )
      best = { hex, cost };
  }
  return best?.hex;
}
