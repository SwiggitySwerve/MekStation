/** What led to an event and what followed from it. */

import type { IBaseEvent } from '@/types/events';

export interface IEventChain {
  /** The steps back to the first cause, the first cause first. */
  readonly causes: readonly IBaseEvent[];
  /** The chain goes back further than the log holds. */
  readonly startsEarlier: boolean;
  /** Everything that followed, each under its own cause, `depth` steps in. */
  readonly followers: readonly {
    readonly event: IBaseEvent;
    readonly depth: number;
  }[];
}

/**
 * The chain of `event` within `history`. Each event appears once, so causes
 * that lead round in a circle end where they meet again.
 */
export function eventChain(
  event: IBaseEvent,
  history: readonly IBaseEvent[],
): IEventChain {
  const byId = new Map(history.map((one) => [one.id, one]));
  const broughtBy = new Map<string, IBaseEvent[]>();
  for (const one of history) {
    const cause = one.causedBy?.eventId;
    if (cause) broughtBy.set(cause, [...(broughtBy.get(cause) ?? []), one]);
  }

  const seen = new Set([event.id]);
  const causes: IBaseEvent[] = [];
  let startsEarlier = false;
  let back = event.causedBy?.eventId;
  while (back && !seen.has(back)) {
    seen.add(back);
    const cause = byId.get(back);
    if (cause) causes.unshift(cause);
    else startsEarlier = true;
    back = cause?.causedBy?.eventId;
  }

  const followers: { event: IBaseEvent; depth: number }[] = [];
  const follow = (id: string, depth: number): void => {
    for (const next of broughtBy.get(id) ?? []) {
      if (seen.has(next.id)) continue;
      seen.add(next.id);
      followers.push({ event: next, depth });
      follow(next.id, depth + 1);
    }
  };
  follow(event.id, 0);

  return { causes, startsEarlier, followers };
}
