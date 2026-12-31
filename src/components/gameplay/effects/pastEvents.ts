import type { RefObject } from 'react';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';

import type { IGameEvent } from '@/types/gameplay';

const NO_EVENTS: readonly IGameEvent[] = [];
const NO_NAMES: ReadonlyMap<string, string> = new Map();

interface IDrawnLog {
  /** Ids of the log the map last drew. */
  ids: ReadonlySet<string>;
}

/** Outside a map nothing has been drawn yet, so every event is new. */
export const DrawnLogContext = createContext<IDrawnLog>({ ids: new Set() });

interface IOpenLog extends IDrawnLog {
  /** Recorded id to the id an event was first drawn under, where they differ. */
  readonly names: ReadonlyMap<string, string>;
}

/** What a map drew last, and of which battle. */
interface IKeptLog {
  readonly mapId: string | undefined;
  readonly log: IOpenLog;
  readonly events: readonly IGameEvent[];
}

/**
 * A screen that takes its map away for a while, as a match does when the
 * connection drops, provides a ref here. The next map of the same battle
 * carries on from it, so it plays what was missed in between.
 */
export const KeptLogContext = createContext<RefObject<IKeptLog | null> | null>(
  null,
);

/**
 * The one record of which events a map has already drawn, and the events under
 * the ids they are drawn by. The map owns it, because tokens and effects mount
 * late (a first wreck, a unit coming out of fog, another view) and their own
 * first render says nothing about age.
 *
 * It opens with the first log that has events, so a log still loading as an
 * empty list counts as past once it lands. In a replay the event at the
 * playhead is what the viewer opened, so it stays new.
 */
export function useDrawnLog(
  mapId: string | undefined,
  events: readonly IGameEvent[] = NO_EVENTS,
  playheadId: string | null,
): {
  readonly log: IDrawnLog;
  readonly events: readonly IGameEvent[];
  /** Records the events as drawn: see `useRecordDrawn`. */
  readonly recordDrawn: () => void;
} {
  const own = useRef<IKeptLog | null>(null);
  const kept = useContext(KeptLogContext) ?? own;
  const firstId = events[0]?.id;
  const log = useMemo<IOpenLog>(
    () => {
      const before = kept.current;
      if (before?.mapId !== mapId || !before?.events.length)
        return {
          ids: idsOf(events.filter(({ id }) => id !== playheadId)),
          names: NO_NAMES,
        };
      const { ids, names } = before.log;
      const told = retold(before.events, named(events, names));
      if (!told) return { ids, names };
      const past = events.filter(({ id }) => told.past.has(id));
      return { ids: idsOf(named(past, told.names)), names: told.names };
    },
    // Only a log that begins with another event opens again, never a longer one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapId, firstId],
  );
  const drawn = useMemo(() => named(events, log.names), [events, log]);
  const recordDrawn = useCallback(() => {
    log.ids = idsOf(drawn);
    kept.current = { mapId, log, events: drawn };
  }, [log, drawn, kept, mapId]);
  return { log, events: drawn, recordDrawn };
}

/**
 * For the component that holds the board, after its other effects. It runs
 * after the effects of every child, which still see the earlier log. A commit
 * without the board has drawn nothing, so it records nothing.
 */
export function useRecordDrawn(
  framed: boolean | undefined,
  recordDrawn: () => void,
): void {
  useEffect(() => {
    if (framed) recordDrawn();
  }, [framed, recordDrawn]);
}

/**
 * Compares a log with what was drawn of the same battle. Null while it goes on
 * under the same ids. A match with hidden information ends with its full
 * record, in which every event has another id and the viewer finds what was
 * hidden from them. Then `names` gives the drawn id of each event that was
 * drawn, so a shot in the air flies on, and `past` the ids of all that lies
 * before the last one of these, hidden or not. What comes after it is new.
 */
export function retold(
  drawn: readonly IGameEvent[],
  events: readonly IGameEvent[],
): {
  readonly names: ReadonlyMap<string, string>;
  readonly past: ReadonlySet<string>;
} | null {
  const ids = idsOf(drawn);
  if (!ids.size || !events.length || events.some(({ id }) => ids.has(id)))
    return null;
  // The recorded time stays; events of one volley share it.
  const waiting = new Map<string, IGameEvent[]>();
  for (const event of drawn) {
    const key = momentOf(event);
    waiting.set(key, [...(waiting.get(key) ?? []), event]);
  }
  const until = drawn.at(-1)!.timestamp;
  const names = new Map<string, string>();
  let last = -1;
  events.forEach((event, index) => {
    const same = waiting.get(momentOf(event)) ?? [];
    const at = same.findIndex(({ payload }) => isCutOf(payload, event.payload));
    if (at >= 0) names.set(event.id, same.splice(at, 1)[0].id);
    if (at >= 0 || event.timestamp < until) last = index;
  });
  return { names, past: idsOf(events.slice(0, last + 1)) };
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

function named(
  events: readonly IGameEvent[],
  names: ReadonlyMap<string, string>,
): readonly IGameEvent[] {
  if (!names.size) return events;
  return events.map((event) => {
    const id = names.get(event.id);
    return id === undefined ? event : { ...event, id };
  });
}

const momentOf = ({ timestamp, type }: IGameEvent): string =>
  `${timestamp} ${type}`;

/** Whether `shown` says nothing that `full` does not: a side is told less. */
function isCutOf(shown: unknown, full: unknown): boolean {
  if (typeof shown !== 'object' || shown === null) return shown === full;
  if (typeof full !== 'object' || full === null) return false;
  if (Array.isArray(shown))
    return (
      Array.isArray(full) &&
      shown.every((item) => full.some((other) => isCutOf(item, other)))
    );
  return Object.entries(shown).every(([key, value]) =>
    isCutOf(value, (full as Readonly<Record<string, unknown>>)[key]),
  );
}
