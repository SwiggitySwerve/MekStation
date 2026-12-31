/**
 * Watches the sandbox battle. At the start of each new turn it brings lost
 * units back or starts the battle again, as the setup says, and then puts back
 * what the setup names.
 */
import { useCallback, useEffect, useState } from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { lostUnit, putBack } from '@/engine/sandboxResets';
import { respawn, sandboxSlots } from '@/engine/sandboxSlots';
import { useSandboxPlacing } from '@/lib/sandbox/sandboxPlacing';
import { readSandboxSetup, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameSide, GameStatus, type IGameSession } from '@/types/gameplay';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { plural } from '@/utils/formatting/plural';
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
/** The speed the computers are watched at, once one was chosen. */
let chosenSpeed: 1 | 2 | 4 | undefined;
useGameplayStore.subscribe((now, before) => {
  if (now.isLoading && !before.isLoading) {
    carried = undefined;
    chosenSpeed = undefined;
  }
});

/** Keeps the watched speed for a battle that starts again by itself. */
export const rememberSpeed = (speed: 1 | 2 | 4): void => {
  chosenSpeed = speed;
};
/** The speed chosen in this battle or the one it started again from. */
export const keptSpeed = (): 1 | 2 | 4 | undefined => chosenSpeed;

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

/** "a", "a and b" or "a, b and c". */
const listed = (parts: readonly string[]): string =>
  [parts.slice(0, -1).join(', '), parts.at(-1)].filter(Boolean).join(' and ');

/**
 * The new battle and why it was started: the first unit lost and the round, and
 * how many more of each side were lost with it. The player's own come first.
 */
function whyStartedAgain(
  session: IGameSession,
  lost: readonly string[],
  battle: number,
  round: number,
): string {
  const units = lost
    .map((id) => session.units.find((unit) => unit.id === id)!)
    .sort(
      (a, b) =>
        Number(a.side === GameSide.Opponent) -
        Number(b.side === GameSide.Opponent),
    );
  const [first, ...more] = units;
  const enemy = first!.side === GameSide.Opponent;
  const who = `${enemy ? 'Enemy' : 'Your'} ${first!.name}`;
  const theirs = more.filter((unit) => unit.side === GameSide.Opponent).length;
  const mine = more.length - theirs;
  const ejected =
    getUnitExitReason(session.currentState.units[first!.id]!) === 'ejected';
  const what = more.length
    ? `${listed(
        [
          who,
          mine ? `${mine} more of yours` : '',
          theirs
            ? plural(theirs, enemy ? 'more enemy unit' : 'enemy unit')
            : '',
        ].filter(Boolean),
      )} were lost`
    : ejected
      ? `${who}’s pilot ejected`
      : `${who} was destroyed`;
  return `Battle ${battle} started. ${what} in round ${round}.`;
}

/**
 * The places whose unit was lost and is to come back, or null when one of them
 * has no spare or the battle is over, so that only a new battle brings it back.
 */
function toRespawn(session: IGameSession, lost: readonly string[]) {
  const slots = sandboxSlots(session, useSandboxPlacing.getState().removed);
  const due = slots.filter((slot) => slot.wanted && lost.includes(slot.unitId));
  const over = session.currentState.status === GameStatus.Completed;
  return due.some((slot) => over || slot.spares.length === 0) ? null : due;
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
  const respawns =
    resets?.unitLost === 'respawn' ? toRespawn(session, lost) : [];
  if (
    setup &&
    (respawns === null || (lost.length && resets?.unitLost === 'restart'))
  ) {
    const next = {
      number: seen.number + 1,
      message: whyStartedAgain(session, lost, seen.number + 1, round),
    };
    // Other dice, or two computer players would fight the same battle for ever.
    // Reset Battle keeps the dice.
    saveSandboxSetup({ ...setup, seed: newMapNumber() });
    // After the order that is being carried out has written the store.
    queueMicrotask(() => {
      const speed = chosenSpeed;
      void useGameplayStore.getState().loadSession(SANDBOX_BATTLE_ID);
      // That load has just cleared what was carried; this is for its battle.
      carried = next;
      chosenSpeed = speed;
    });
  } else if (newTurn && !over && resets) {
    const before = session.events.length;
    // Before anything is put back, so that nothing is done to the fresh unit
    // that a correction of the lost one would have done.
    for (const slot of respawns ?? [])
      // Without a free hex it is lost anew at the next round, and tried again.
      if (respawn(battle, slot)) seen.lost.delete(slot.unitId);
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
