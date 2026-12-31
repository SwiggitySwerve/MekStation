/**
 * Watches the sandbox battle. At the start of each new turn it puts back what
 * the setup names, or starts the battle again when a unit was lost.
 */
import { useCallback, useEffect, useState } from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { lostUnit, putBack } from '@/engine/sandboxResets';
import { readSandboxSetup, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameStatus, type IGameSession } from '@/types/gameplay';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { getUnitExitReason } from '@/utils/gameplay/unitOperability';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

/** What has been handled of one battle. It outlives the menu that watches. */
interface IWatched {
  /** The last turn handled. */
  turn: number;
  /** Whether the end of the battle has been handled. */
  over: boolean;
  readonly lost: Set<string>;
  /** Why this battle was started again, until it is closed or a turn passes. */
  message?: string;
}

const watched = new WeakMap<InteractiveSession, IWatched>();
/** Carries the reason over to the battle that a restart loads. */
let reason: string | undefined;

/** Adds every unit now lost to `known` and returns the first of them. */
function noteLost(
  session: IGameSession,
  known: Set<string>,
): string | undefined {
  let first: string | undefined;
  let next: string | undefined;
  while ((next = lostUnit(session, known))) {
    known.add(next);
    first ??= next;
  }
  return first;
}

/** One sentence naming the unit and how it was lost. */
function whyStartedAgain(session: IGameSession, unitId: string): string {
  const name =
    session.units.find((unit) => unit.id === unitId)?.name ?? 'A unit';
  const ejected =
    getUnitExitReason(session.currentState.units[unitId]) === 'ejected';
  return ejected
    ? `Started again: ${name}’s pilot ejected.`
    : `Started again: ${name} was destroyed.`;
}

/**
 * Acts on a new turn, and once when the battle ends; any other change of the
 * store is left alone. Returns the message the battle shows.
 */
function follow(battle: InteractiveSession): string | undefined {
  const session = battle.getSession();
  const { turn, status } = session.currentState;
  const over = status === GameStatus.Completed;
  const seen = watched.get(battle);
  if (!seen) {
    const first: IWatched = {
      turn,
      over,
      lost: new Set(),
      message: reason,
    };
    reason = undefined;
    noteLost(session, first.lost);
    watched.set(battle, first);
    return first.message;
  }
  const newTurn = turn > seen.turn;
  if (!newTurn && !(over && !seen.over)) return seen.message;
  seen.turn = turn;
  seen.over = over;
  seen.message = undefined;

  const setup = readSandboxSetup();
  const resets = setup?.resets;
  const lost = noteLost(session, seen.lost);
  if (lost && setup && resets?.unitLost === 'restart') {
    reason = whyStartedAgain(session, lost);
    // Other dice, or two computer players would fight the same battle for ever.
    // Reset Battle keeps the dice.
    saveSandboxSetup({ ...setup, seed: newMapNumber() });
    // After the order that is being carried out has written the store.
    queueMicrotask(
      () => void useGameplayStore.getState().loadSession(SANDBOX_BATTLE_ID),
    );
  } else if (newTurn && !over && resets) {
    const before = session.events.length;
    putBack(battle, resets.eachTurn);
    if (battle.getSession().events.length > before)
      useGameplayStore.getState().setSession(battle.getSession());
  }
  return seen.message;
}

/** The sandbox battle the store holds, or undefined. */
function sandboxBattle({
  session,
  interactiveSession,
}: ReturnType<typeof useGameplayStore.getState>) {
  return session?.id === SANDBOX_BATTLE_ID &&
    interactiveSession?.getSession().id === SANDBOX_BATTLE_ID
    ? interactiveSession
    : undefined;
}

/** The message of a restart, and how to close it. */
export function useSandboxResets(): {
  readonly message: string | undefined;
  readonly dismiss: () => void;
} {
  const [message, setMessage] = useState<string>();
  useEffect(() => {
    const onChange = (
      state: ReturnType<typeof useGameplayStore.getState>,
    ): void => {
      const battle = sandboxBattle(state);
      if (battle) setMessage(follow(battle));
    };
    onChange(useGameplayStore.getState());
    return useGameplayStore.subscribe(onChange);
  }, []);
  const dismiss = useCallback(() => {
    const battle = sandboxBattle(useGameplayStore.getState());
    const seen = battle && watched.get(battle);
    if (seen) seen.message = undefined;
    setMessage(undefined);
  }, []);
  return { message, dismiss };
}
