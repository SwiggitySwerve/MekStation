/**
 * Free-for-all initiative as one line: nobody chooses, so what matters is
 * each side's total in the order the sides act.
 */
import {
  GameEventType,
  type GameSide,
  type IGameEvent,
  type IInitiativeOrderSetPayload,
  type IInitiativeRolledPayload,
} from '@/types/gameplay';

import { freeForAllName } from '../sideLook';

/** The acting order recorded right after a roll, when the log has it. */
export function actingOrderAfter(
  events: readonly IGameEvent[],
  index: number,
): readonly GameSide[] | undefined {
  const next = events[index + 1];
  return next?.type === GameEventType.InitiativeOrderSet
    ? (next.payload as IInitiativeOrderSetPayload | undefined)?.order
    : undefined;
}

/**
 * "Charlie 4 · Alpha 6 · Bravo 9". Without a recorded order the sides stand
 * in seat order. A side that rolled again for a tie shows each roll ("7/3"),
 * or the order would look wrong. A side that hides its modifier shows its
 * bare roll.
 */
export function freeForAllInitiativeLine(
  { sideRolls = [] }: IInitiativeRolledPayload,
  order: readonly GameSide[] = [],
): string {
  return [...sideRolls]
    .sort((a, b) => order.indexOf(a.side) - order.indexOf(b.side))
    .map(({ side, rolls, modifier = 0 }) => {
      const totals = rolls.map((roll) => roll + modifier).join('/');
      return `${freeForAllName(side)} ${totals}`;
    })
    .join(' · ');
}
