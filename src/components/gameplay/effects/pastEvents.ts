import type { RefObject } from 'react';

import { createContext, useContext, useEffect, useMemo } from 'react';

import type { IGameEvent } from '@/types/gameplay';

const NO_EVENTS: readonly IGameEvent[] = [];

interface IDrawnLog {
  /** Ids of the log the map last drew. */
  ids: ReadonlySet<string>;
}

/** Outside a map nothing has been drawn yet, so every event is new. */
export const DrawnLogContext = createContext<IDrawnLog>({ ids: new Set() });

/** What a map had drawn when it left the page, and of which battle. */
interface IKeptLog extends IDrawnLog {
  mapId: string | undefined;
  /** When the last event drawn was recorded. */
  until: string;
}

/**
 * A screen that takes its map away for a while, as a match does when the
 * connection drops, provides a ref here. The next map of the same battle
 * carries on from it, so it plays what was missed in between. A match with
 * hidden information that ended meanwhile comes back as its full record, in
 * which every event has another id. That one is compared by time.
 */
export const KeptLogContext = createContext<RefObject<IKeptLog | null> | null>(
  null,
);

/**
 * The one record of which events a map has already drawn. The map owns it,
 * because tokens and effects mount late (a first wreck, a unit coming out of
 * fog, another view) and their own first render says nothing about age.
 *
 * It opens with the first log that has events, so a log still loading as an
 * empty list counts as past once it lands. In a replay the event at the
 * playhead is what the viewer opened, so it stays new.
 */
export function useDrawnLog(
  mapId: string | undefined,
  events: readonly IGameEvent[] = NO_EVENTS,
  playheadId: string | null,
): IDrawnLog {
  const kept = useContext(KeptLogContext);
  const hasEvents = events.length > 0;
  const log = useMemo<IDrawnLog>(
    () => {
      const before = kept?.current;
      if (before?.mapId !== mapId || !before?.ids.size)
        return { ids: idsOf(events.filter(({ id }) => id !== playheadId)) };
      if (events.some(({ id }) => before.ids.has(id)))
        return { ids: before.ids };
      return {
        ids: idsOf(events.filter(({ timestamp }) => timestamp <= before.until)),
      };
    },
    // Later events must not reopen the log.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapId, hasEvents],
  );
  // Runs after the effects of every child, which still see the earlier log.
  useEffect(() => {
    log.ids = idsOf(events);
    const until = events.at(-1)?.timestamp ?? '';
    if (kept) kept.current = { mapId, ids: log.ids, until };
  }, [log, events, kept, mapId]);
  return log;
}

/**
 * Whether an event had been drawn before the calling component mounted (or
 * its map opened). A rewound event leaves the drawn log and is new again when
 * the replay reaches it. Call the result from an effect or on first render.
 */
export function usePastEvents(): (eventId: string) => boolean {
  const log = useContext(DrawnLogContext);
  return useMemo(() => {
    const atMount = log.ids;
    return (eventId) => atMount.has(eventId) && log.ids.has(eventId);
  }, [log]);
}

function idsOf(events: readonly IGameEvent[]): ReadonlySet<string> {
  return new Set(events.map(({ id }) => id));
}
