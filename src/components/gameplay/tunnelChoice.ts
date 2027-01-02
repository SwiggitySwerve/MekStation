/**
 * The exit being chosen for a unit that stands in a tunnel entrance. The order
 * and the map share it. Nothing is recorded before the order is given, so
 * leaving the choice takes it back whole.
 */
import { useMemo } from 'react';
import { create } from 'zustand';

import type {
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { hexEquals } from '@/utils/gameplay/hexMath';
import {
  type ITunnelExit,
  tunnelOffer,
  turnsAboveGround,
} from '@/utils/gameplay/tunnels';

import type { IOutsidePick } from './ArrivalOrders';

/** An exit as the player compares it. */
export interface IExitChoice extends ITunnelExit {
  /** The turns the unit needs over the ground; absent without a way. */
  readonly above?: number;
}

interface ITunnelChoice {
  readonly battleId: string;
  readonly unitId: string;
  readonly name: string;
  readonly exits: readonly IExitChoice[];
  /** The exit picked: at once where there is only one. */
  readonly exit?: IHexCoordinate;
  /** The exit last picked in the list, which may lie out of view. */
  readonly show?: IHexCoordinate;
}

export const useTunnelChoice = create<{
  readonly choice: ITunnelChoice | null;
}>(() => ({ choice: null }));

export const leaveTunnelChoice = (): void =>
  useTunnelChoice.setState({ choice: null });

export const pickTunnelExit = (exit: IHexCoordinate): void =>
  useTunnelChoice.setState(({ choice }) => ({
    choice: choice && { ...choice, exit },
  }));

/** Picks an exit in the list, which also brings it into view on the map. */
export const pickListedExit = (exit: IHexCoordinate): void =>
  useTunnelChoice.setState(({ choice }) => ({
    choice: choice && { ...choice, exit, show: { ...exit } },
  }));

/** Opens the choice. The ways over the ground are searched here, once. */
export function openTunnelChoice(
  session: IGameSession,
  grid: IHexGrid,
  unitId: string,
  capability: IMovementCapability | null,
): void {
  const offer = tunnelOffer(session, grid, unitId);
  const unit = session.currentState.units[unitId];
  if (!offer || offer.refusal || !unit) return;
  const exits = offer.exits.map((exit) => {
    const above =
      capability && turnsAboveGround(grid, unit.position, exit.hex, capability);
    return { ...exit, ...(above && { above }) };
  });
  const open = exits.filter(({ refusal }) => !refusal);
  useTunnelChoice.setState({
    choice: {
      battleId: session.id,
      unitId,
      name: session.units.find(({ id }) => id === unitId)?.name ?? unitId,
      exits,
      ...(open.length === 1 && { exit: open[0]!.hex }),
    },
  });
}

/** The choice in the battle on this screen. */
export function useTunnelChoiceIn(battleId: string): ITunnelChoice | null {
  return useTunnelChoice(({ choice }) =>
    choice?.battleId === battleId ? choice : null,
  );
}

/** While an exit is chosen, a tap on the map picks one of them. */
export function useTunnelPick(battleId: string): IOutsidePick | undefined {
  const choice = useTunnelChoiceIn(battleId);
  return useMemo(
    () =>
      choice
        ? {
            unitId: choice.unitId,
            name: choice.name,
            hexes: choice.exits.flatMap(({ hex, refusal }) =>
              refusal ? [] : [hex],
            ),
            prompt: `Choose where ${choice.name} comes up.`,
            ...(choice.show && { show: choice.show }),
            place: pickTunnelExit,
            cancel: leaveTunnelChoice,
          }
        : undefined,
    [choice],
  );
}

export const isPicked = (
  { exit }: ITunnelChoice,
  { hex }: IExitChoice,
): boolean => exit !== undefined && hexEquals(exit, hex);

// The choice was worked out for the battle and the unit as they were.
useGameplayStore.subscribe((now, before) => {
  if (
    useTunnelChoice.getState().choice &&
    (now.session !== before.session ||
      now.ui.selectedUnitId !== before.ui.selectedUnitId)
  )
    leaveTunnelChoice();
});
