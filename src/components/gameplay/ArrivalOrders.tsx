/**
 * Where the player's own reinforcements are to arrive. The list names each unit
 * still on its way; choosing its hex waits for a click on the map, which offers
 * only what the engine accepts (`arrivalHex`). Without an order the rule places
 * the unit.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  TacticalActionHandler,
} from '@/types/gameplay';

import { Button } from '@/components/ui/Button';
import { GameSide } from '@/types/gameplay';
import { arrivalHexes } from '@/utils/gameplay/arrivalHex';
import { hexEquals } from '@/utils/gameplay/hexMath';

/** A unit still on its way that the player at this screen commands. */
interface IArrivalOrder {
  readonly unitId: string;
  readonly name: string;
  readonly turn: number;
  readonly hex?: IHexCoordinate;
}

export interface IArrivalPick {
  readonly orders: readonly IArrivalOrder[];
  /** The orders may be changed now. */
  readonly open: boolean;
  /** The unit the next click on the map is for, and the hexes it may take. */
  readonly picking?: {
    readonly unitId: string;
    readonly name: string;
    readonly hexes: readonly IHexCoordinate[];
  };
  readonly pick: (unitId: string | null) => void;
  readonly clear: (unitId: string) => void;
}

const NO_ORDERS: readonly IArrivalOrder[] = [];

/** While a hex is being picked, a click on the map goes to it alone. */
export function useArrivalPick({
  session,
  grid,
  side,
  open,
  commandedBy,
  onAction,
  onHexClick,
}: {
  readonly session: IGameSession;
  readonly grid: IHexGrid | null;
  /** The side of the player at this screen; null for anyone else. */
  readonly side: GameSide | null;
  readonly open: boolean;
  /** Who commands a unit of this side that is not this player's to order. */
  readonly commandedBy?: (unitId: string) => string | undefined;
  readonly onAction: TacticalActionHandler;
  readonly onHexClick: ((hex: IHexCoordinate) => void) | undefined;
}): {
  readonly arrival: IArrivalPick;
  readonly onHexClick: ((hex: IHexCoordinate) => void) | undefined;
} {
  const [pickedId, pick] = useState<string | null>(null);
  const { units, currentState } = session;
  const { reinforcements } = currentState;
  const orders = useMemo(
    () =>
      reinforcements
        ? Object.entries(reinforcements)
            .filter(
              // Who comes inside a vehicle has no hex to choose.
              ([id, { unit, aboard }]) =>
                unit.side === side && !aboard && !commandedBy?.(id),
            )
            .map(([unitId, { turn, hex }]) => ({
              unitId,
              name: units.find(({ id }) => id === unitId)?.name ?? unitId,
              turn,
              ...(hex && { hex }),
            }))
        : NO_ORDERS,
    [reinforcements, units, side, commandedBy],
  );
  const order = open
    ? orders.find(({ unitId }) => unitId === pickedId)
    : undefined;
  const picking = useMemo(
    () =>
      order &&
      grid && {
        unitId: order.unitId,
        name: order.name,
        hexes: arrivalHexes(session, grid, order.unitId),
      },
    [order, grid, session],
  );
  const click = useCallback(
    (hex: IHexCoordinate) => {
      if (!picking?.hexes.some((may) => hexEquals(may, hex))) return;
      onAction('choose-arrival-hex', { unitId: picking.unitId, hex });
      pick(null);
    },
    [picking, onAction],
  );
  const clear = useCallback(
    (unitId: string) => onAction('choose-arrival-hex', { unitId, hex: null }),
    [onAction],
  );
  const arrival = useMemo(
    () => ({ orders, open, pick, clear, ...(picking && { picking }) }),
    [orders, open, clear, picking],
  );
  return { arrival, onHexClick: picking ? click : onHexClick };
}

/** The list in the panel that names the reinforcements. */
export function ArrivalOrders({
  arrival: { orders, open, pick, clear },
  onPick,
}: {
  readonly arrival: IArrivalPick;
  /** The map is wanted now: what covers it goes. */
  readonly onPick: () => void;
}): React.ReactElement | null {
  if (orders.length === 0) return null;
  return (
    <section
      aria-label="Your Reinforcements"
      data-testid="arrival-orders"
      className="border-tactical-border grid gap-2 border-t px-3 py-2"
    >
      <h3 className="text-sm font-semibold">Your Reinforcements</h3>
      <ul className="grid gap-2">
        {orders.map(({ unitId, name, turn, hex }) => (
          <li
            key={unitId}
            className="flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <span>
              {name}
              <span className="text-tactical-text-secondary block text-xs">
                {`Turn ${turn}, `}
                {hex ? `hex ${hex.q}, ${hex.r}` : 'middle of your edge'}
              </span>
            </span>
            <span className="flex gap-2">
              {hex && (
                <Button
                  variant="ghost"
                  disabled={!open}
                  aria-label={`Clear Hex for ${name}`}
                  onClick={() => clear(unitId)}
                >
                  Clear
                </Button>
              )}
              <Button
                disabled={!open}
                aria-label={`${hex ? 'Change' : 'Choose'} Hex for ${name}`}
                onClick={() => {
                  onPick();
                  pick(unitId);
                }}
              >
                {hex ? 'Change' : 'Choose Hex'}
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Says over the map what the next click does, and how to leave it. */
export function ArrivalPickPrompt({
  arrival: { picking, pick },
  marked,
}: {
  readonly arrival: IArrivalPick;
  /** The board on the screen marks the hexes. */
  readonly marked: boolean;
}): React.ReactElement | null {
  const active = picking !== undefined;
  useEffect(() => {
    if (!active) return undefined;
    const leave = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      pick(null);
    };
    document.addEventListener('keydown', leave, true);
    return () => document.removeEventListener('keydown', leave, true);
  }, [active, pick]);
  if (!picking) return null;
  return (
    <div
      role="status"
      data-testid="arrival-pick-prompt"
      className="bg-tactical-surface text-tactical-text flex items-center justify-between gap-2 rounded-md p-2 text-sm"
    >
      <span>
        {picking.hexes.length === 0
          ? `No hex at your edge suits ${picking.name}.`
          : marked
            ? `Choose a marked hex for ${picking.name}.`
            : `Choose a hex at your edge for ${picking.name}. The flat map marks them.`}
      </span>
      <Button variant="ghost" onClick={() => pick(null)}>
        Cancel
      </Button>
    </div>
  );
}
