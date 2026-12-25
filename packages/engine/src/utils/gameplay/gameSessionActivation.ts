import {
  GameEventType,
  GamePhase,
  GameStatus,
  GameSide,
  LockState,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import { alternatingOrder } from './alternatingOrder';
import {
  isEarlyPhysical,
  physicalWindowStart,
  physicalResolutionStarted,
  participatesInPhysicalWindow,
  type IActivationSource,
} from './physicalTiming';
import { isPhaseActivationEligible } from './unitOperability';

export function assertActiveUnit(session: IGameSession, unitId: string): void {
  if (
    session.currentState.sequencedTurns &&
    (session.currentState.status !== GameStatus.Active ||
      getActivePhaseUnitId(session) !== unitId)
  ) {
    throw new Error('Only the active unit can declare or lock an action');
  }
}

/** A refused proposal can be corrected or passed. Engine failures propagate. */
export class GameplayActionRefused extends Error {}

export const COMMITTED_DECLARATION_REASON = 'unit-already-committed';

export function isActivationComplete(unit: IUnitGameState): boolean {
  return (
    unit.lockState === LockState.Locked ||
    unit.lockState === LockState.Revealed ||
    unit.lockState === LockState.Resolved
  );
}

export const PHASE_LOCK_EVENTS: Readonly<
  Partial<Record<GamePhase, GameEventType>>
> = {
  [GamePhase.Movement]: GameEventType.MovementLocked,
  [GamePhase.WeaponAttack]: GameEventType.AttackLocked,
  [GamePhase.PhysicalAttack]: GameEventType.PhysicalAttackLocked,
};

/**
 * Actors with a phase-lock event in the current window: this turn and phase,
 * and after the entry edge of the current early or ordinary physical window.
 * An ejection resolves lockState even if the unit never acted, so only an
 * actual phase-lock event proves its slot was consumed before it left.
 */
export function phaseLockedActors(session: IGameSession): Set<string> {
  return phaseCommitments(session).locked;
}

function phaseCommitments(
  session: Pick<IActivationSource, 'currentState' | 'events'>,
) {
  const { phase, turn, sequencedTurns } = session.currentState;
  const start = physicalWindowStart(session.currentState);
  const locked = new Set<string>();
  let volleyStarted = false;
  for (const event of session.events ?? []) {
    if (
      event.turn !== turn ||
      event.phase !== phase ||
      (start && event.sequence <= start)
    )
      continue;
    if (event.actorId && event.type === PHASE_LOCK_EVENTS[phase])
      locked.add(event.actorId);
    // The last actor may eject without triggering AttacksRevealed. A resolved
    // shot always precedes its damage and cannot admit another shooter.
    if (
      sequencedTurns &&
      phase === GamePhase.WeaponAttack &&
      event.type === GameEventType.AttackResolved
    )
      volleyStarted = true;
  }
  return { locked, volleyStarted };
}

/** ProtoMechs of a Point (TWGameManager.java:26394-26410). */
const POINT_SIZE = 5;

/**
 * The activations of one side: a unit each, except that the ProtoMechs of a
 * Point act one after the other in a single activation. A Point is five
 * ProtoMechs in roster order, whoever of them is left
 * (TWGameManager.java:2020-2050, 3160-3190).
 */
function activationsOf(
  unitIds: readonly string[],
  units: Readonly<Record<string, IUnitGameState>>,
): readonly (readonly string[])[] {
  const side = units[unitIds[0] ?? '']?.side;
  const protoMechs = Object.values(units)
    .filter((unit) => unit.side === side && unit.combatState?.kind === 'proto')
    .map(({ id }) => id);
  const activations: string[][] = [];
  const points = new Map<number, string[]>();
  for (const id of unitIds) {
    const place = protoMechs.indexOf(id);
    const number = Math.floor(place / POINT_SIZE);
    const point = place < 0 ? undefined : points.get(number);
    if (point) {
      point.push(id);
      continue;
    }
    const activation = [id];
    if (place >= 0) points.set(number, activation);
    activations.push(activation);
  }
  return activations;
}

/** The two sides' units in the order they act, the leading side first. */
export function alternatingActivations(
  leading: readonly string[],
  replying: readonly string[],
  units: Readonly<Record<string, IUnitGameState>>,
): string[] {
  return alternatingOrder(
    activationsOf(leading, units),
    activationsOf(replying, units),
  ).flat();
}

/** Eligible actors in alternating order, preserving slots already consumed. */
export function getPhaseActivationOrder(session: IActivationSource): string[] {
  const { phase, units } = session.currentState;
  const early = isEarlyPhysical(session.currentState);
  const { locked, volleyStarted } = phaseCommitments(session);
  const resolving = volleyStarted || physicalResolutionStarted(session);
  const firstMover = session.currentState.firstMover ?? GameSide.Player;
  const opposingSide =
    firstMover === GameSide.Player ? GameSide.Opponent : GameSide.Player;
  const firstMoverUnits: string[] = [];
  const opposingUnits: string[] = [];
  for (const gameUnit of session.units) {
    const unit = units[gameUnit.id];
    if (
      !locked.has(gameUnit.id) &&
      (resolving ||
        !isPhaseActivationEligible(unit, phase) ||
        (phase === GamePhase.PhysicalAttack &&
          !participatesInPhysicalWindow(session, unit, early)))
    )
      continue;
    const side = unit?.side ?? gameUnit.side ?? null;
    if (side === firstMover) firstMoverUnits.push(gameUnit.id);
    else if (side === opposingSide) opposingUnits.push(gameUnit.id);
  }
  const order = alternatingActivations(firstMoverUnits, opposingUnits, units);
  return order.filter((unitId) =>
    isPhaseActivationEligible(units[unitId], phase),
  );
}

/** Lock state identifies unfinished work; a shrinking roster cannot skip it. */
export function getActivePhaseUnitId(
  session: IActivationSource,
): string | null {
  // A fogged view lacks units, so the server's answer replaces the count.
  const { fogView } = session.currentState;
  if (fogView) return fogView.activeUnitId;
  const { sequencedTurns, phase, status } = session.currentState;
  if (
    sequencedTurns &&
    (status !== GameStatus.Active || !PHASE_LOCK_EVENTS[phase])
  )
    return null;
  return (
    getPhaseActivationOrder(session).find((unitId) => {
      const lock = entryAt(session.currentState.units, unitId).lockState;
      return lock === LockState.Pending || lock === LockState.Planning;
    }) ?? null
  );
}
