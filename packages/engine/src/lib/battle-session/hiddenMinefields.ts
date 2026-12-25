/**
 * What a player's device may hold of a battle that opened with hidden mines.
 * A field is unknown until the rules reveal it (MegaMek sends one to a player
 * only then, TWGameManager.java:8621-8638): it goes off, and the
 * `MinefieldChanged` event that says so carries the field, which the reducer
 * takes whether or not the reader ever heard of it. The server keeps the full
 * log; these functions make the copies it hands to players.
 */
import type {
  IGameCreatedPayload,
  IGameEvent,
  IMinefieldChangedPayload,
  IRepresentedMinefieldState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

/** Whether nobody has been shown where this field is. */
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
    !isUnknownMinefield(change.minefield)
  );
}

/** Whether the battle whose log includes `events` opened with unknown mines. */
export function openingHidesMinefields(
  events: readonly Pick<IGameEvent, 'type' | 'payload'>[],
): boolean {
  const opening = events.find(({ type }) => type === GameEventType.GameCreated)
    ?.payload as IGameCreatedPayload | undefined;
  return Object.values(opening?.minefields ?? {}).some(isUnknownMinefield);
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

/** A whole log as a player may hold it. Unchanged when it hides no mines. */
export function playerMinefieldEvents(
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  if (!openingHidesMinefields(events)) return events;
  return events.map((event) =>
    withoutDiceRecord(withoutHiddenMinefields(event)),
  );
}
