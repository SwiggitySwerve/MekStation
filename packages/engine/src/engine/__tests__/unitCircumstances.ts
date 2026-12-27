/** What a unit did or suffered this turn, recorded as the engine records it. */
import type { InteractiveSession } from '@/engine/InteractiveSession';

import { Facing, type MovementType } from '@/types/gameplay';
import {
  createMovementDeclaredEvent,
  createShutdownCheckEvent,
  createUnitEjectedEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';

import { recordEvent } from './recordEvent';

/** Moved this many hexes, ending where it stands. */
export function hasMoved(
  session: InteractiveSession,
  unitId: string,
  movementType: MovementType,
  hexesMoved: number,
): void {
  const { facing, position } = session.getSession().currentState.units[unitId];
  recordEvent(session, ({ id, currentState: { turn } }, sequence) =>
    createMovementDeclaredEvent({
      gameId: id,
      sequence,
      turn,
      unitId,
      from: position,
      to: position,
      facing,
      movementType,
      mpUsed: hexesMoved,
      heatGenerated: 0,
      options: { hexesMoved },
    }),
  );
}

export function hasShutDown(session: InteractiveSession, unitId: string): void {
  recordEvent(session, ({ id, currentState: { turn, phase } }, sequence) =>
    createShutdownCheckEvent({
      gameId: id,
      sequence,
      turn,
      phase,
      unitId,
      heatLevel: 30,
      targetNumber: 12,
      roll: 2,
      shutdownOccurred: true,
    }),
  );
}

export function hasFallen(
  session: InteractiveSession,
  unitId: string,
  newFacing = Facing.South,
): void {
  recordEvent(session, ({ id, currentState: { turn, phase } }, sequence) =>
    createUnitFellEvent({
      gameId: id,
      sequence,
      turn,
      phase,
      unitId,
      fallDamage: 0,
      newFacing,
      pilotDamage: 0,
    }),
  );
}

export function hasEjected(session: InteractiveSession, unitId: string): void {
  recordEvent(session, ({ id, currentState: { turn, phase } }, sequence) =>
    createUnitEjectedEvent(
      id,
      sequence,
      turn,
      phase,
      unitId,
      'player_declared',
    ),
  );
}
