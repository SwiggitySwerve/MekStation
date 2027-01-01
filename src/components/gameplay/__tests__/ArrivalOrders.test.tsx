import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import React, { useState } from 'react';

import {
  GameSide,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
} from '@/types/gameplay';
import { chooseArrivalHex } from '@/utils/gameplay/arrivalHex';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import {
  ArrivalOrders,
  ArrivalPickPrompt,
  useArrivalPick,
} from '../ArrivalOrders';
import { useGameplayLayoutControls } from '../GameplayLayout.controls';
import { noopInteraction } from '../GameplayLayout.sections';
import { ArrivalHexLayer } from '../HexMapDisplay/ArrivalHexLayer';

const GRID = createHexGrid({ radius: 6 });
const OWN = { q: 0, r: 5 };
const FAR = { q: 0, r: 0 };

const unit = (
  id: string,
  name: string,
  side: GameSide,
  arrivesOnTurn?: number,
): IGameUnit => ({
  id,
  name,
  side,
  unitRef: id,
  pilotRef: `${id}-pilot`,
  gunnery: 4,
  piloting: 5,
  ...(arrivesOnTurn && { arrivesOnTurn }),
});

const start = startGame(
  createGameSession(
    {
      mapRadius: 6,
      turnLimit: 10,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      unit('p1', 'Atlas', GameSide.Player),
      unit('p2', 'Locust', GameSide.Player, 3),
      unit('p3', 'Wasp', GameSide.Player, 3),
      unit('o1', 'Stinger', GameSide.Opponent),
      unit('o2', 'Marauder', GameSide.Opponent, 3),
      // A spare waits for the sandbox to call it; it is no reinforcement.
      unit('p2-spare-1', 'Locust', GameSide.Player, 100000),
    ],
  ),
  GameSide.Player,
);

const onPick = jest.fn();
const onMapClick = jest.fn();

/** The parts of the battle screen the order runs through. */
function Battle({
  open = true,
  side = GameSide.Player,
  outside,
}: {
  readonly open?: boolean;
  readonly side?: GameSide | null;
  readonly outside?: Parameters<typeof useArrivalPick>[0]['outside'];
}) {
  const [session, setSession] = useState<IGameSession>(start);
  const { arrival, onHexClick } = useArrivalPick({
    session,
    grid: GRID,
    side,
    open,
    // A teammate commands the Wasp.
    commandedBy: (id) => (id === 'p3' ? 'Kim' : undefined),
    onAction: (action, payload) => {
      expect(action).toBe('choose-arrival-hex');
      const { unitId, hex } = payload as {
        unitId: string;
        hex: IHexCoordinate | null;
      };
      setSession((now) => chooseArrivalHex(now, GRID, unitId, hex));
    },
    onHexClick: onMapClick,
    outside,
  });
  return (
    <>
      <ArrivalOrders arrival={arrival} onPick={onPick} />
      <ArrivalPickPrompt arrival={arrival} marked />
      <button onClick={() => onHexClick?.(OWN)}>own edge</button>
      <button onClick={() => onHexClick?.(FAR)}>middle</button>
      <svg>
        <ArrivalHexLayer arrival={arrival} />
      </svg>
    </>
  );
}

const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const marked = () => screen.queryAllByTestId(/^arrival-hex--?\d/).length;

beforeEach(() => jest.clearAllMocks());

it('sends the own unit to the hex clicked on the map, and takes it back', () => {
  render(<Battle />);
  expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual(
    ['LocustRound 3, middle of your edge'],
  );
  expect(marked()).toBe(0);

  click('Choose Hex for Locust');
  expect(onPick).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Choose a marked hex for Locust.',
  );
  expect(marked()).toBeGreaterThan(0);
  // A hex it may not take is no answer, and gives no other order either.
  click('middle');
  expect(screen.getByRole('status')).toBeInTheDocument();
  click('own edge');
  expect(onMapClick).not.toHaveBeenCalled();
  expect(screen.queryByRole('status')).toBeNull();
  expect(marked()).toBe(0);
  expect(screen.getByRole('listitem')).toHaveTextContent('Round 3, hex 0, 5');
  expect(
    screen.getByRole('img', {
      name: 'Locust arrives at hex 0, 5 in round 3',
    }),
  ).toHaveTextContent('R3');

  click('Clear Hex for Locust');
  expect(screen.getByRole('listitem')).toHaveTextContent('middle of your edge');
  click('own edge');
  expect(onMapClick).toHaveBeenCalledWith(OWN);
});

it('leaves the choice by Escape or Cancel, and the map has its click back', () => {
  render(<Battle />);
  for (const leave of [
    () => fireEvent.keyDown(document.body, { key: 'Escape' }),
    () => click('Cancel'),
  ]) {
    click('Choose Hex for Locust');
    leave();
    expect(screen.queryByRole('status')).toBeNull();
  }
  click('middle');
  expect(onMapClick).toHaveBeenCalledWith(FAR);
});

it('takes a pick from outside, on its own hexes and with its own order', () => {
  const place = jest.fn();
  const cancel = jest.fn();
  render(
    <Battle
      open={false}
      outside={{
        unitId: 'o1-spare-1',
        name: 'Stinger',
        hexes: [OWN],
        place,
        cancel,
      }}
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'Choose a hex for Stinger. Outlined hexes can take it.',
  );
  expect(marked()).toBe(1);
  // The ground of a hex stays as it is.
  expect(screen.getByTestId(/^arrival-hex--?\d/)).toHaveAttribute(
    'fill',
    'none',
  );
  click('middle');
  expect(place).not.toHaveBeenCalled();
  expect(onMapClick).not.toHaveBeenCalled();
  click('own edge');
  expect(place).toHaveBeenCalledWith(OWN);
  expect(cancel).not.toHaveBeenCalled();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  click('Cancel');
  expect(cancel).toHaveBeenCalledTimes(2);
});

it('waits while orders are closed, and shows a watcher nothing', () => {
  const { rerender } = render(<Battle open={false} />);
  expect(screen.getByRole('button', { name: /^Choose Hex/ })).toBeDisabled();
  rerender(<Battle side={null} />);
  expect(screen.queryByTestId('arrival-orders')).toBeNull();
});

it('brings the hexes to choose from into view, once for each unit', () => {
  const centerOn = jest.fn();
  const mapInteraction = { ...noopInteraction, centerOn };
  const picking = (...columns: number[]) => ({
    unitId: 'p2',
    name: 'Locust',
    hexes: columns.map((q) => ({ q, r: 5 })),
  });
  const { rerender } = renderHook((pick?: ReturnType<typeof picking>) =>
    useGameplayLayoutControls({
      tokens: [],
      selectedUnitId: null,
      mapInteraction,
      onUnitSelect: jest.fn(),
      arrival: {
        orders: [],
        open: true,
        pick: jest.fn(),
        clear: jest.fn(),
        ...(pick && { picking: pick }),
      },
    }),
  );
  expect(centerOn).not.toHaveBeenCalled();
  rerender(picking(1, -4, -2));
  expect(centerOn).toHaveBeenCalledTimes(1);
  expect(centerOn).toHaveBeenCalledWith({ q: -2, r: 5 }, expect.anything());
  // Another player's move must not pull the map back.
  rerender(picking(1, -4));
  expect(centerOn).toHaveBeenCalledTimes(1);
  // A pick from outside is made on the map as it is seen.
  rerender({ ...picking(2, 3), unitId: 'spare', outside: true } as ReturnType<
    typeof picking
  >);
  expect(centerOn).toHaveBeenCalledTimes(1);
});
