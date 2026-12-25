import { useEffect, useRef } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { usePastEvents } from './pastEvents';

export type ScheduleEffect = (run: () => void, delayMs: number) => void;
type CancelEffect = () => void;
type StartEffect = (
  event: IGameEvent,
  schedule: ScheduleEffect,
) => CancelEffect | undefined;

/**
 * Keep deadlines across appends. A completed event stays in the map as null
 * until a rewind removes its ID. Dropping visibility alone is not a rewind.
 * Events the map had drawn before this effect mounted never start.
 */
export function useEventEffects(
  scope: string,
  events: readonly IGameEvent[] | undefined,
  start: StartEffect,
): void {
  const effects = useRef(new Map<string, CancelEffect | null>());
  const isPast = usePastEvents();

  useEffect(() => {
    const current = effects.current;
    return () => {
      current.forEach((cancel) => cancel?.());
      current.clear();
    };
  }, [scope]);

  useEffect(() => {
    const current = effects.current;
    if (current.size > 0) {
      const retained = new Set(events?.map(({ id }) => id));
      for (const [id, cancel] of current) {
        if (retained.has(id)) continue;
        cancel?.();
        current.delete(id);
      }
    }

    for (const event of events ?? []) {
      if (current.has(event.id) || isPast(event.id)) continue;
      const cancel = startTimedEffect(event, start, current);
      if (cancel) current.set(event.id, cancel);
    }
  }, [events, isPast, scope, start]);
}

function startTimedEffect(
  event: IGameEvent,
  start: StartEffect,
  current: Map<string, CancelEffect | null>,
): CancelEffect | undefined {
  // Unrelated events need neither a timer collection nor a retained closure.
  let timers: Set<ReturnType<typeof setTimeout>> | undefined;
  const cancel = start(event, (run, delayMs) => {
    timers ??= new Set();
    const timer = setTimeout(() => {
      timers?.delete(timer);
      run();
      // A flash can schedule its own end after the impact delay.
      if (!timers?.size) current.set(event.id, null);
    }, delayMs);
    timers.add(timer);
  });
  if (!cancel) return undefined;
  return () => {
    timers?.forEach((timer) => clearTimeout(timer));
    cancel();
  };
}
