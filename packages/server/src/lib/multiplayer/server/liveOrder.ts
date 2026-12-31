/**
 * The order in which a player who is always there is sent the events of a
 * battle. It is the order of the record, except for an order that is secret at
 * first: that is sent when it opens. Delivery numbers follow this order in a
 * replay too. So numbers given again after a loss are the ones given before,
 * and a tab that still counts by those misses nothing. The known exceptions are
 * in docs/OPEN-WORK.md, "After delivery numbers were lost".
 */
import type { IMatchCommandReceipt } from '@/lib/multiplayer/server/matchCommandBatchTypes';

import {
  isKeptBack,
  sealedDeclarationsRevealedBy,
} from '@/lib/battle-session/sealedChoices';
import {
  GameEventType,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

/**
 * Only alternating movement releases a declaration at its own unit lock. The
 * move is sent before its lock, just as reconnect reads the two rows. The end
 * of the battle likewise comes after the orders it opens. A phase-wide reveal
 * is sent before its orders.
 */
export const comesAfterItsOrders = ({
  type,
}: Pick<IGameEvent, 'type'>): boolean =>
  type === GameEventType.MovementLocked || type === GameEventType.GameEnded;

/**
 * The record as it was when `event` was sent: up to the next command. What came
 * of a move can tell its order at once, but only if the move ended with the
 * same command. After a failed stand-up it can end with a later one.
 * Without a later receipt this is the whole record.
 */
export function recordWhenSent(
  history: readonly IGameEvent[],
  { sequence }: Pick<IGameEvent, 'sequence'>,
  receipts: readonly Pick<IMatchCommandReceipt, 'firstRevision'>[],
): readonly IGameEvent[] {
  const next = receipts.find(({ firstRevision }) => firstRevision > sequence);
  return next
    ? history.filter((event) => event.sequence < next.firstRevision)
    : history;
}

/**
 * The sequences in `owed`, in that order. `atOnce` tells whether the player is
 * sent an order as soon as it is given. Nothing before the first owed event is
 * looked at: it can only open what came before it.
 */
export function inLiveOrder(
  history: readonly IGameEvent[],
  owed: ReadonlySet<number>,
  atOnce: (order: IGameEvent) => boolean,
): readonly number[] {
  // A set keeps the place at which a sequence was first added.
  const sent = new Set<number>();
  const send = ({ sequence }: IGameEvent) => {
    if (owed.has(sequence)) sent.add(sequence);
  };
  const from = history.findIndex(({ sequence }) => owed.has(sequence));
  for (const event of from < 0 ? [] : history.slice(from)) {
    const opened = sealedDeclarationsRevealedBy(history, event);
    if (comesAfterItsOrders(event)) opened.forEach(send);
    if (owed.has(event.sequence) && (!isKeptBack(event) || atOnce(event)))
      send(event);
    opened.forEach(send);
  }
  return Array.from(sent);
}
