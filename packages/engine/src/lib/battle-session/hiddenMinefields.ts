/**
 * What a player's device may hold of a battle with hidden mines.
 * A field is unknown to a side until it goes off, which everybody is told of,
 * or until a unit of that side finds it, which only that side is told of
 * (MegaMek 48fcb2f64 TWGameManager.java:8621-8647). The `MinefieldChanged`
 * event that says so carries the field, which the reducer takes whether or not
 * the reader ever heard of it. The server keeps the full log; these functions
 * make the copies it hands to players.
 *
 * That a side found something is no secret, only which field: others may see a
 * number missing in the log, and that the finder moves on. MegaMek's report
 * tells whoever sees the finder even the hex (ServerHelper.java:292-296,
 * TWGameManager.java:26151-26219), and everybody hears of its extra turn
 * (MovePathHandler.java:1894-1898).
 */
import type {
  IGameCreatedPayload,
  IGameEvent,
  IMinefieldChangedPayload,
  IRepresentedMinefieldState,
} from '@/types/gameplay';
import type { FogAudience } from '@/types/gameplay/FogView';

import { GameEventType, type GameSide } from '@/types/gameplay';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';

/**
 * Who reads, in a battle between these sides. Friends at one computer hold
 * several sides, and it receives what any of them finds.
 */
export interface IMineReader {
  readonly audience: FogAudience | readonly GameSide[];
  readonly sides: readonly GameSide[];
}

/** Knows only of the fields everybody was shown. */
export const NO_SIDE: IMineReader = {
  audience: 'watcher',
  sides: ALL_GAME_SIDES,
};

/** The sides the reader holds; none for a watcher. */
const heldSides = ({ audience }: IMineReader): readonly GameSide[] =>
  audience === 'watcher' ? [] : [audience].flat();

/**
 * Whether this field has not been shown to everybody. A side may still have
 * found it: `minefieldFor` says what one reader knows.
 */
export function isUnknownMinefield(field: IRepresentedMinefieldState): boolean {
  return field.hidden === true && !field.revealed;
}

/**
 * Whether a clearing took away a whole field that someone had been shown. A
 * thinned field stays, and any other field must not be named in a log.
 */
export function clearedInTheOpen(change: IMinefieldChangedPayload): boolean {
  return (
    change.operation === 'remove' &&
    change.reason === 'clearing' &&
    change.minefield !== undefined &&
    (!isUnknownMinefield(change.minefield) ||
      change.minefield.detectedBySides !== undefined)
  );
}

/**
 * Whether the battle whose log includes `events` can hold unknown mines: it
 * opened with some, or a unit can lay them.
 */
export function openingHidesMinefields(
  events: readonly Pick<IGameEvent, 'type' | 'payload'>[],
): boolean {
  const opening = events.find(({ type }) => type === GameEventType.GameCreated)
    ?.payload as IGameCreatedPayload | undefined;
  return (
    Object.values(opening?.minefields ?? {}).some(isUnknownMinefield) ||
    !!opening?.units?.some(({ mineDispensers }) => mineDispensers?.length)
  );
}

/**
 * The field as the reader knows it, or undefined. A side reads that it found
 * the field, never who else did. Watchers know what every side has found.
 */
export function minefieldFor(
  field: IRepresentedMinefieldState,
  reader: IMineReader,
): IRepresentedMinefieldState | undefined {
  const { detectedBySides: finders, ...plain } = field;
  if (!isUnknownMinefield(field)) return finders ? plain : field;
  if (reader.audience === 'watcher')
    return reader.sides.every((side) => finders?.includes(side))
      ? { ...plain, hidden: false, revealed: true }
      : undefined;
  const own = heldSides(reader).filter((side) => finders?.includes(side));
  return own.length > 0 ? { ...plain, detectedBySides: own } : undefined;
}

/**
 * Whether a probe found a field. Battles from before a find was the finder's
 * alone recorded it as a `set` of a field shown to everybody.
 */
export function isMinefieldFound({
  operation,
  reason,
  minefield,
}: IMinefieldChangedPayload): boolean {
  return (
    reason === 'detection' &&
    (operation === 'detect' || minefield?.revealed === true)
  );
}

/** What the reader is told of a side finding a field, if anything. */
function findFor(
  payload: IMinefieldChangedPayload,
  reader: IMineReader,
): IMinefieldChangedPayload | undefined {
  const { hex, minefield, detectingSide, reason } = payload;
  if (
    detectingSide !== undefined &&
    heldSides(reader).includes(detectingSide)
  ) {
    const { detectedBySides: _finders, ...plain } = minefield ?? {};
    return minefield
      ? { ...payload, minefield: plain as IRepresentedMinefieldState }
      : payload;
  }
  if (reader.audience !== 'watcher' || !minefield || !detectingSide)
    return undefined;
  const found = minefieldFor(
    {
      ...minefield,
      detectedBySides: [...(minefield.detectedBySides ?? []), detectingSide],
    },
    reader,
  );
  return found && { operation: 'set', hex, minefield: found, reason };
}

/**
 * A change of the minefields as the reader may hold it, or undefined when the
 * reader is told nothing: not even that something happened. Of a field that is
 * still hidden, such as one a shell clears, only those who know it are told
 * (TWGameManager.java:8609-8614).
 */
export function minefieldChangeFor(
  payload: IMinefieldChangedPayload,
  reader: IMineReader,
): IMinefieldChangedPayload | undefined {
  if (payload.operation === 'detect') return findFor(payload, reader);
  const { minefield } = payload;
  if (!minefield) return payload;
  const known = minefieldFor(minefield, reader);
  if (known === minefield) return payload;
  return known && { ...payload, minefield: known };
}

/** The event with `minefieldChangeFor`; every other event unchanged. */
export function minefieldEventFor<
  Event extends Pick<IGameEvent, 'type' | 'payload'>,
>(event: Event, reader: IMineReader): Event | undefined {
  if (event.type !== GameEventType.MinefieldChanged) return event;
  const recorded = event.payload as IMinefieldChangedPayload;
  const payload = minefieldChangeFor(recorded, reader);
  if (payload === recorded) return event;
  return payload && { ...event, payload };
}

/** The opening without the unknown fields; every other event unchanged. */
export function withoutHiddenMinefields<
  Event extends Pick<IGameEvent, 'type' | 'payload'>,
>(event: Event): Event {
  if (event.type !== GameEventType.GameCreated) return event;
  const payload = event.payload as IGameCreatedPayload;
  const fields = Object.entries(payload?.minefields ?? {});
  const known = fields.filter(([, field]) => !isUnknownMinefield(field));
  if (known.length === fields.length) return event;
  return {
    ...event,
    payload: { ...payload, minefields: Object.fromEntries(known) },
  };
}

/**
 * The event without its recorded dice. A unit that enters a hidden field and
 * does not set it off still draws dice, so the record would tell where to
 * look. recoverBattleDice reads every payload `rolls` except MotiveDamaged's,
 * whose two dice are that event's own damage detail.
 */
export function withoutDiceRecord<
  Event extends Pick<IGameEvent, 'type' | 'payload'>,
>(event: Event): Event {
  const { type, payload: recorded } = event;
  if (type === GameEventType.MotiveDamaged) return event;
  if (!recorded || !Object.hasOwn(recorded, 'rolls')) return event;
  const payload = Object.fromEntries(
    Object.entries(recorded).filter(([name]) => name !== 'rolls'),
  ) as unknown as Event['payload'];
  return { ...event, payload };
}

/** A whole log as the reader may hold it. Unchanged when it hides no mines. */
export function playerMinefieldEvents(
  events: readonly IGameEvent[],
  reader: IMineReader,
): readonly IGameEvent[] {
  if (!openingHidesMinefields(events)) return events;
  return events.flatMap((event) => {
    const told = minefieldEventFor(withoutHiddenMinefields(event), reader);
    return told ? [withoutDiceRecord(told)] : [];
  });
}
