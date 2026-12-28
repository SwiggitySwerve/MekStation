/**
 * Which of the player's units acts in a hosted match from before units took
 * turns (no `sequencedTurns`). There the server takes an order for any unit of
 * the side that is up, in any order, and refuses Pass. So the player picks the
 * unit, a unit that does nothing is set aside here, and the end of the phase
 * settles whatever is left.
 */
import { useCallback, useMemo, useState } from 'react';

import type { GameSide, IGameSession } from '@/types/gameplay';

import { hasPhaseQueue } from '@/hooks/gameplay/phaseQueueProjection';
import { activeSideFromSession } from '@/lib/multiplayer/turnOwnership';
import { GameStatus } from '@/types/gameplay';
import {
  getPhaseActivationOrder,
  isActivationComplete,
} from '@/utils/gameplay/gameSessionActivation';

export interface IFreeOrder {
  /** The unit that takes the orders now, or none. */
  readonly unitId: string | null;
  /** Another side is up, so nothing can be ordered or ended here. */
  readonly waiting: boolean;
  /** Units that can still be picked. */
  readonly open: readonly string[];
  readonly choose: (unitId: string) => void;
  /** Goes on to the next unit without telling the server anything. */
  readonly setAside: (unitId: string) => void;
}

/** The player's units that still owe an order, while their side is up. */
export function openOrders(
  session: IGameSession,
  side: GameSide,
  commands: (unitId: string) => boolean,
): readonly string[] {
  const { status, phase, units } = session.currentState;
  if (
    status !== GameStatus.Active ||
    !hasPhaseQueue(phase) ||
    activeSideFromSession(session) !== side
  )
    return [];
  return getPhaseActivationOrder(session).filter((id) => {
    const unit = units[id];
    return unit?.side === side && !isActivationComplete(unit) && commands(id);
  });
}

/** Undefined for a watcher and for a battle in which units take turns. */
export function useFreeOrder(
  session: IGameSession | null,
  side: GameSide | null,
  commands: (unitId: string) => boolean,
): IFreeOrder | undefined {
  const [held, setHeld] = useState<{
    readonly moment: string;
    readonly chosen?: string;
    readonly aside: readonly string[];
  }>({ moment: '', aside: [] });
  const state = session?.currentState;
  const moment = session
    ? [session.id, side, state?.turn, state?.phase].join('/')
    : '';
  const choose = useCallback(
    (unitId: string) =>
      setHeld((last) => ({
        moment,
        chosen: unitId,
        aside:
          last.moment === moment
            ? last.aside.filter((id) => id !== unitId)
            : [],
      })),
    [moment],
  );
  const setAside = useCallback(
    (unitId: string) =>
      setHeld((last) => ({
        moment,
        aside: [...(last.moment === moment ? last.aside : []), unitId],
      })),
    [moment],
  );
  return useMemo(() => {
    if (!session || !side || session.currentState.sequencedTurns)
      return undefined;
    const open = openOrders(session, side, commands);
    const now = held.moment === moment ? held : undefined;
    const chosen = open.find((id) => id === now?.chosen);
    const active = activeSideFromSession(session);
    return {
      unitId: chosen ?? open.find((id) => !now?.aside.includes(id)) ?? null,
      waiting: active !== null && active !== side,
      open,
      choose,
      setAside,
    };
  }, [session, side, commands, held, moment, choose, setAside]);
}
