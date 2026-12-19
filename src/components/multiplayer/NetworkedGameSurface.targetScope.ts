/**
 * Weapon-target choice scoped to one server-named sequenced activation.
 *
 * In sequenced hosted play the server decides who acts. A target the
 * player picked belongs to that activation only - match, turn, phase and
 * actor - so a broadcast that moves any of them drops the choice and the
 * next shooter must choose again, even if the server later returns to
 * that activation. Ordinary rerenders of the same
 * activation keep it. Legacy simultaneous play keeps one unscoped choice.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import { useCallback, useState } from 'react';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';

interface IScopedValue<T> {
  readonly scope: string | null;
  readonly value: T;
}

export function sequencedActivationKey(
  session: IGameSession | null,
): string | null {
  if (!session?.currentState.sequencedTurns) return null;
  const { turn, phase } = session.currentState;
  const activeId = getActivePhaseUnitId(session);
  return [session.id, turn, phase, activeId].map(String).join('|');
}

/**
 * A value that belongs to one scope key. When the key changes the value is
 * forgotten, not just hidden: otherwise a rewind or re-entry to that scope
 * would revive the stale value. A null key is one unscoped value.
 */
export function useActivationScoped<T>(
  scope: string | null,
): readonly [T | null, (value: T | null) => void] {
  const [held, setHeld] = useState<IScopedValue<T> | null>(null);
  if (held !== null && held.scope !== scope) setHeld(null);
  const setValue = useCallback(
    (value: T | null) => setHeld(value === null ? null : { scope, value }),
    [scope],
  );
  return [held?.scope === scope ? held.value : null, setValue];
}

export function useActivationTarget(
  session: IGameSession | null,
): readonly [string | null, (unitId: string | null) => void] {
  return useActivationScoped<string>(sequencedActivationKey(session));
}
