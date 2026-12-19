import {
  declarationActorId,
  isMatchWireSealedDeclaration,
} from '@/lib/gameplay/sealedChoices';
import {
  GameEventType,
  LockState,
  type IGameEvent,
  type IGameSession,
  type IGameState,
} from '@/types/gameplay';

import { phaseLockedActors } from './gameSessionActivation';
import { applyEvent } from './gameState';

/**
 * A player receives a sealed declaration AFTER the public event that releases
 * it. The wire uses delivery numbers, so the normal fold can set that unit
 * back to Planning. Keep the delivered route, heat and event identities, but
 * never reopen a slot the viewer has already seen close. This adjustment is
 * confined to the read-only mirror. The authoritative log stays untouched.
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
export function projectRevealedLocks(session: IGameSession): IGameState {
  const { currentState: state, events } = session;
  if (
    !state.sequencedTurns ||
    !Object.values(state.units).some(
      (unit) => unit.lockState === LockState.Planning,
    )
  )
    return state;
  // Activation owns the lock window, including each physical window's start.
  const locked = phaseLockedActors(session);
  const start = events.findLastIndex(
    (event) => event.type === GameEventType.PhaseChanged,
  );
  const declarations = new Map<string, IGameEvent>();
  let reveal: IGameEvent | undefined;
  for (let index = start + 1; index < events.length; index++) {
    const event = events[index];
    if (event.turn !== state.turn) continue;
    if (event.type === GameEventType.AttacksRevealed) reveal = event;
    else if (isMatchWireSealedDeclaration(event)) {
      const actor = declarationActorId(event);
      if (actor) declarations.set(actor, event);
    }
  }
  const units = { ...state.units };
  let changed = false;
  for (const [id, event] of declarations) {
    const unit = units[id];
    if (unit?.lockState !== LockState.Planning) continue;
    // A declaration from the previous phase can follow its close. It is
    // history, not a draft for this unit in the newly opened phase.
    if (!locked.has(id) && event.phase === state.phase) continue;
    units[id] = {
      ...unit,
      lockState: locked.has(id) ? LockState.Locked : LockState.Pending,
    };
    changed = true;
  }
  if (!changed) return state;
  const restored = { ...state, units };
  // Use the same reveal reducer for its exact, viewer-visible list of units.
  return reveal ? applyEvent(restored, reveal) : restored;
}
