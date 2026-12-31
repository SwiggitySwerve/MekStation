/**
 * Watches the sandbox battle. At the start of each new turn it puts back what
 * the setup names, or starts the battle again when a unit was lost.
 */
import { useCallback, useEffect, useState } from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { lostUnit, putBack } from '@/engine/sandboxResets';
import { readSandboxSetup, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameSide, GameStatus, type IGameSession } from '@/types/gameplay';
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
  /** Which battle this is since the player last started one, from 1. */
  readonly number: number;
  /** When this battle was first seen. */
  readonly since: number;
  /**
   * Why this battle was started again, until it is closed, or a turn passes
   * after `READABLE_MS`.
   */
  message?: string;
}

/** Two computer players finish a round in a second, which nobody can read. */
const READABLE_MS = 5000;

const watched = new WeakMap<InteractiveSession, IWatched>();
/** What a restart carries over to the battle that it loads, and to no other. */
let carried: { readonly number: number; readonly message: string } | undefined;
useGameplayStore.subscribe((now, before) => {
  if (now.isLoading && !before.isLoading) carried = undefined;
});

/** Adds every unit now lost to `known` and returns those added. */
function noteLost(session: IGameSession, known: Set<string>): string[] {
  const added: string[] = [];
  let next: string | undefined;
  while ((next = lostUnit(session, known))) {
    known.add(next);
    added.push(next);
  }
  return added;
}

/**
 * One sentence naming the battle, the first unit lost, whose it was and the
 * round, and how many more were lost with it.
 */
function whyStartedAgain(
  session: IGameSession,
  [first, ...more]: readonly string[],
  battle: number,
  round: number,
): string {
  const unit = session.units.find(({ id }) => id === first);
  const side = unit?.side === GameSide.Opponent ? 'enemy' : 'your';
  const who = `${side} ${unit?.name ?? 'unit'}`;
  const ejected =
    getUnitExitReason(session.currentState.units[first!]) === 'ejected';
  const what = more.length
    ? `${who} and ${more.length} more were lost`
    : ejected
      ? `${who}’s pilot ejected`
      : `${who} was destroyed`;
  return `Battle ${battle}: ${what} in round ${round}.`;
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
      number: carried?.number ?? 1,
      message: carried?.message,
      since: Date.now(),
    };
    noteLost(session, first.lost);
    watched.set(battle, first);
    return first.message;
  }
  const newTurn = turn > seen.turn;
  if (!newTurn && !(over && !seen.over)) return seen.message;
  // The round that was played since the last look.
  const round = seen.turn;
  seen.turn = turn;
  seen.over = over;
  if (Date.now() - seen.since >= READABLE_MS) seen.message = undefined;

  const setup = readSandboxSetup();
  const resets = setup?.resets;
  const lost = noteLost(session, seen.lost);
  if (lost.length && setup && resets?.unitLost === 'restart') {
    const next = {
      number: seen.number + 1,
      message: whyStartedAgain(session, lost, seen.number, round),
    };
    // Other dice, or two computer players would fight the same battle for ever.
    // Reset Battle keeps the dice.
    saveSandboxSetup({ ...setup, seed: newMapNumber() });
    // After the order that is being carried out has written the store.
    queueMicrotask(() => {
      void useGameplayStore.getState().loadSession(SANDBOX_BATTLE_ID);
      // That load has just cleared what was carried; this is for its battle.
      carried = next;
    });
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
