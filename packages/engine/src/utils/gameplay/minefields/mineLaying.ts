/**
 * A dispenser lays its mines: at once, or where the unit's move ended. Rules:
 * mineDispensers.RULES.md.
 */
import type {
  GameSide,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IMovementDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType, LockState, MovementType } from '@/types/gameplay';

import { battleSides } from '../battleSides';
import { resolveSessionCombatLineOfSightContext } from '../combatProjection.los';
import { createEventBase } from '../gameEvents/base';
import { appendEvent } from '../gameSessionEvents';
import { hexEquals } from '../hexMath';
import { calculateOccupiedLOS } from '../lineOfSight.occupied';
import { getUnitOperability } from '../unitOperability';
import { mineLoadsLeft } from './mineDispensers';
import { layMines } from './scatteredMines';

/** Strength of one load (MinefieldManager.java:348). */
const LOAD_DENSITY = 10;

/**
 * The sides that learn of the mines: the unit's own, and each with a unit that
 * can see the hex (TWGameManager.java:8659-8704). Without a board everyone does.
 */
function sidesSeeing(
  session: IGameSession,
  unit: IUnitGameState,
  grid: IHexGrid | undefined,
): readonly GameSide[] {
  const { units } = session.currentState;
  const sight = grid && resolveSessionCombatLineOfSightContext(session, grid);
  return battleSides(units).filter(
    (side) =>
      side === unit.side ||
      !sight ||
      Object.values(units).some(
        (watcher) =>
          watcher.side === side &&
          getUnitOperability(watcher).crewActive &&
          calculateOccupiedLOS(
            sight,
            watcher.position,
            unit.position,
            watcher.id,
            unit.id,
            units,
          ).hasLOS,
      ),
  );
}

/** Spends a load and lays its mines in the unit's hex. */
export function layMinesByOrder(
  session: IGameSession,
  unitId: string,
  grid: IHexGrid | undefined,
): IGameSession {
  const { turn, phase, units } = session.currentState;
  const unit = units[unitId];
  if (!unit) return session;
  const ordered = appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.UnitOrderGiven,
      turn,
      phase,
      unitId,
    ),
    payload: { unitId, order: 'lay-mines' },
  });
  return layMines(ordered, [unit.position], {
    density: LOAD_DENSITY,
    sourceUnitId: unitId,
    grid,
    seenBy: sidesSeeing(session, unit, grid),
  });
}

/** The unit's last order to move this turn, and whether something cut it short. */
function lastMove(
  { events, currentState }: IGameSession,
  unitId: string,
): { readonly move?: IMovementDeclaredPayload; readonly cutShort: boolean } {
  let move: IMovementDeclaredPayload | undefined;
  let cutShort = false;
  for (const { type, turn, payload } of events) {
    if (turn !== currentState.turn) continue;
    if ((payload as { unitId?: string } | undefined)?.unitId !== unitId)
      continue;
    if (type === GameEventType.MovementDeclared) {
      move = payload as IMovementDeclaredPayload;
      cutShort = false;
    } else if (
      type === GameEventType.MovementInterrupted ||
      type === GameEventType.UnitFell
    )
      cutShort = true;
  }
  return { move, cutShort };
}

const stoodStill = (from: IHexCoordinate, move: IMovementDeclaredPayload) =>
  hexEquals(from, move.to) && (move.path?.length ?? 0) <= 1;

/**
 * Battle armor lays mines only from its first hex or where a jump or a flight
 * ends (MoveStep.java:3004-3015).
 */
function mayLayWhereItEnded(
  { combatState }: IUnitGameState,
  move: IMovementDeclaredPayload | undefined,
): boolean {
  return (
    combatState?.kind !== 'squad' ||
    !move ||
    move.movementType === MovementType.Jump ||
    combatState.state.motion === 'vtol' ||
    stoodStill(move.from, move)
  );
}

/**
 * Carries out an order to lay mines after the move, once that move is over. It
 * lapses when the unit fell, was stopped on the way or can no longer act.
 */
export function layMinesAfterMove(
  session: IGameSession,
  unitId: string,
  grid: IHexGrid | undefined,
): IGameSession {
  const unit = session.currentState.units[unitId];
  if (
    unit?.minelaying !== 'ordered' ||
    unit.lockState !== LockState.Locked ||
    !getUnitOperability(unit).canAct ||
    mineLoadsLeft(unit) === 0
  )
    return session;
  const { move, cutShort } = lastMove(session, unitId);
  return cutShort || !mayLayWhereItEnded(unit, move)
    ? session
    : layMinesByOrder(session, unitId, grid);
}
