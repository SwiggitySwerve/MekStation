/**
 * Takes the steps with nothing to choose, one per battle position, until the
 * player has a choice, is hurt, or sees an enemy for the first time. Remembers
 * the events of the last run so all of them can still be read.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { GameStatus } from '@/types/gameplay';
import { beginTiming } from '@/utils/timing';

import type { INextStepInput, NextStep } from './nextStep';

import { nextStep } from './nextStep';
import { injuryReasons } from './stopReasons';

interface IAutomaticStepsInput {
  readonly sessionId: string;
  /** Changes with every accepted command, even one that logs nothing visible. */
  readonly position: string;
  readonly enabled: boolean;
  readonly next: NextStep;
  /** Only what this player may see. */
  readonly events: readonly IGameEvent[];
  readonly hiddenEnemyIds: readonly string[];
  readonly isMine: (unitId: string) => boolean;
  readonly nameOf: (unitId: string) => string;
}

export interface IAutomaticSteps {
  /** Automatic steps taken since the last choice. */
  readonly steps: number;
  /** Everything that happened in that run. */
  readonly skipped: readonly IGameEvent[];
  /** Why the run waits, until the player goes on. */
  readonly stoppedBy: readonly string[];
}

interface IRun {
  readonly sessionId: string;
  readonly steps: number;
  /** The run holds the events after `from`, up to `to`. */
  readonly from: number;
  readonly to: number;
  readonly stoppedBy: readonly string[];
}

interface ISeen {
  readonly sessionId: string;
  /** Last event the player has seen, at a choice or a stop. */
  readonly sequence: number;
  readonly hidden: readonly string[];
  readonly choice: number;
  readonly running: boolean;
}

const NOTHING: IAutomaticSteps = { steps: 0, skipped: [], stoppedBy: [] };

function useAutomaticSteps(input: IAutomaticStepsInput): IAutomaticSteps {
  const { sessionId, position, enabled, next, events, hiddenEnemyIds } = input;
  const [run, setRun] = useState<IRun | null>(null);
  const seen = useRef<ISeen | null>(null);
  const taken = useRef('');
  const names = useRef(input);
  names.current = input;

  useEffect(() => {
    if (next === 'waiting') return;
    const sequence = events.at(-1)?.sequence ?? -1;
    const atChoice: ISeen = {
      sessionId,
      sequence,
      hidden: hiddenEnemyIds,
      choice: sequence,
      running: false,
    };
    if (seen.current?.sessionId !== sessionId) seen.current = atChoice;
    const last = seen.current;
    const waitsForPlayer = next === 'choice' || !enabled;
    if (!waitsForPlayer && taken.current === position) return;

    const { isMine, nameOf } = names.current;
    const stoppedBy = [
      ...injuryReasons(
        events.filter((event) => event.sequence > last.sequence),
        isMine,
        nameOf,
      ),
      ...last.hidden
        .filter((id) => !hiddenEnemyIds.includes(id))
        .map((id) => `${nameOf(id)}: Enemy revealed`),
    ];
    if (waitsForPlayer) {
      if (last.running)
        setRun((held) => held && { ...held, to: sequence, stoppedBy });
      seen.current = atChoice;
      return;
    }
    taken.current = position;
    const stop = stoppedBy.length > 0;
    setRun((held) => ({
      sessionId,
      steps: (last.running && held ? held.steps : 0) + (stop ? 0 : 1),
      from: last.choice,
      to: Infinity,
      stoppedBy,
    }));
    // After a stop the player presses the button; the run then goes on.
    seen.current = stop
      ? { ...atChoice, choice: last.choice, running: true }
      : { ...last, running: true };
    if (!stop) next();
  }, [sessionId, position, enabled, next, events, hiddenEnemyIds]);

  return useMemo(
    () =>
      run?.sessionId === sessionId
        ? {
            steps: run.steps,
            stoppedBy: run.stoppedBy,
            skipped: events.filter(
              (event) => event.sequence > run.from && event.sequence <= run.to,
            ),
          }
        : NOTHING,
    [run, sessionId, events],
  );
}

/** The automatic steps of one battle, while the player keeps them on. */
export function useBattleAutomaticSteps(
  input: INextStepInput & {
    /** False where another person, not this player, sets the pace. */
    readonly allowed: boolean;
    readonly events: readonly IGameEvent[];
    readonly names: Readonly<Record<string, string>>;
  },
): IAutomaticSteps {
  const { allowed, session, side, activeUnitId, isHidden, events, names } =
    input;
  const enabled = useTacticalSettingsStore((s) => s.automaticSteps) && allowed;
  const state = session.currentState;
  const hiddenEnemyIds = useMemo(
    () =>
      Object.values(state.units)
        .filter((unit) => unit.side !== side && isHidden(unit.id))
        .map((unit) => unit.id),
    [state.units, side, isHidden],
  );
  const next = enabled ? nextStep(input) : 'choice';
  const automatic = useAutomaticSteps({
    sessionId: session.id,
    position: [
      session.id,
      state.turn,
      state.phase,
      state.activationIndex,
      activeUnitId,
      state.initiativeWinner,
      session.events.length,
    ].join('|'),
    enabled,
    next,
    events,
    hiddenEnemyIds,
    isMine: (unitId) =>
      state.units[unitId]?.side === side && !input.commandedBy(unitId),
    nameOf: (unitId) => names[unitId] ?? unitId,
  });
  // Until the player can choose again, an order's result is not all there.
  const goesOn =
    next !== 'choice' &&
    automatic.stoppedBy.length === 0 &&
    state.status === GameStatus.Active;
  useLayoutEffect(() => (goesOn ? beginTiming('battle') : undefined), [goesOn]);
  return automatic;
}
