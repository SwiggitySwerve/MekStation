import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { buildCommandRegistry } from '@/components/gameplay/TacticalActionDock/useCommandRegistry';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';

import { BoardDirectionsProvider } from '../../HexMapDisplay/BoardDirections';
import { FlightOrders } from '../FlightOrders';
import {
  flightBattle,
  gridOf,
  loadIntoStore,
} from './flightBattle.test-helpers';

function open(...args: Parameters<typeof flightBattle>) {
  const session = flightBattle(...args);
  const engine = loadIntoStore(session);
  const fly = jest.spyOn(engine, 'fly');
  const pass = jest.spyOn(engine, 'passActivation');
  render(
    <FlightOrders session={session} grid={gridOf(session)} unitId="fighter" />,
  );
  return { fly, pass };
}

const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));

describe('FlightOrders', () => {
  it('tracks the options separately from the fixed actions and uses bank controls', () => {
    open();
    const options = screen
      .getByRole('spinbutton', { name: 'Altitude' })
      .closest('[data-flight-options]')!;
    expect(options.previousElementSibling).toHaveAttribute('data-wheel-rim');
    expect(options).not.toContainElement(screen.getByTestId('flight-summary'));
    expect(options).not.toContainElement(
      screen.getByRole('button', { name: 'Fly' }),
    );
    for (const side of ['Left', 'Right']) {
      const turn = screen.getByRole('button', { name: 'Turn ' + side });
      expect(turn.querySelector('svg')).toHaveAttribute(
        'data-icon-name',
        'flight-' + side.toLowerCase(),
      );
    }
  });

  it('keeps the predicted altitude available after the altitude field scrolls away', () => {
    const original = window.IntersectionObserver;
    const observe = jest.fn();
    let report!: (ratio: number) => void;
    const observer = jest.fn((callback) => {
      report = (ratio) => act(() => callback([{ intersectionRatio: ratio }]));
      return { observe, disconnect: jest.fn() };
    });
    window.IntersectionObserver =
      observer as unknown as typeof IntersectionObserver;
    try {
      open();
      const altitude = screen.getByRole('spinbutton', { name: 'Altitude' });
      expect(observe).toHaveBeenCalledWith(
        altitude.closest('[data-flight-field]'),
      );
      expect(observer).toHaveBeenCalledWith(expect.any(Function), {
        root: altitude.closest('[data-flight-options]'),
        threshold: 1,
      });
      report(1);
      expect(screen.getByTestId('flight-summary')).not.toHaveTextContent(
        'Alt 5',
      );
      press('Decrease Altitude');
      report(0);
      expect(screen.getByTestId('flight-summary')).toHaveTextContent('Alt 4');
      report(1);
      expect(screen.getByTestId('flight-summary')).not.toHaveTextContent(
        'Alt 4',
      );
    } finally {
      window.IntersectionObserver = original;
    }
  });

  it('flies the velocity, altitude and turns that were ordered', () => {
    const { fly } = open();
    press('Increase Velocity');
    press('Decrease Altitude');
    press('Turn Left');
    press('Fly');
    expect(fly).toHaveBeenCalledWith('fighter', {
      velocity: 2,
      altitude: 4,
      turns: [{ afterHexes: 8, direction: 'left' }],
    });
  });

  it('turns after a later hex when asked, and takes a turn back', () => {
    const { fly } = open();
    press('Increase Turn After');
    press('Turn Right');
    expect(
      screen.getByRole('list', { name: 'Ordered Turns' }),
    ).toHaveTextContent('Right after 9 hexes');
    press(/^Remove Turn 1/);
    expect(screen.queryByRole('list', { name: 'Ordered Turns' })).toBeNull();
    press('Fly');
    expect(fly).toHaveBeenCalledWith('fighter', {
      velocity: 1,
      altitude: 5,
      turns: [],
    });
  });

  it('shows why the engine refuses the orders and does not fly them', () => {
    const { fly } = open();
    for (let step = 0; step < 5; step++) press('Increase Altitude');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'It needs 11 thrust and has 9.',
    );
    expect(screen.getByRole('button', { name: 'Fly' })).toBeDisabled();
    expect(fly).not.toHaveBeenCalled();
  });

  it('says what the flight burns where fuel counts', () => {
    open({ fuelRate: 1 });
    expect(screen.getByText('Burns 1 of 40 fuel.')).toBeVisible();
    expect(screen.getByTestId('flight-summary')).toHaveTextContent('Alt 5');
  });

  it('keeps capacity and Finish Loading above the costs until the pilot returns to the draft', () => {
    const { fly, pass } = open({ bombCapacity: 20, flight: undefined });
    press('Decrease Altitude');
    press(/^Ordnance/);
    const heading = screen.getByRole('heading', { name: 'Ordnance 0 / 20' });
    const done = screen.getByRole('button', { name: 'Finish Loading' });
    const options = screen
      .getByRole('spinbutton', { name: 'HE Bombs' })
      .closest('[data-flight-options]')!;
    expect(options.previousElementSibling).toHaveAttribute('data-wheel-rim');
    expect(options).not.toContainElement(heading);
    expect(options).not.toContainElement(done);
    expect(done).toHaveFocus();
    expect(screen.queryByRole('spinbutton', { name: 'Velocity' })).toBeNull();
    expect(screen.queryByTestId('flight-summary')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fly' })).toBeNull();
    for (const [name, short, cost] of [
      ['HE Bombs', 'HE', '1 point'],
      ['Large Fuel-Air Bombs', 'Large Fuel-Air', '2 points'],
      ['Air-to-Air Arrow Missiles', 'AA Arrow', '5 points'],
    ]) {
      const field = screen.getByRole('spinbutton', { name });
      expect(field).toHaveAccessibleDescription(cost);
      expect(field.closest('[data-flight-field]')).toContainElement(
        screen.getByText(short),
      );
    }
    press('Increase Large Fuel-Air Bombs');
    expect(heading).toHaveTextContent('Ordnance 2 / 20');
    expect(screen.getByText(/Safe thrust 5/)).toBeVisible();
    press('Finish Loading');
    expect(
      screen.getByRole('button', { name: /^Ordnance 2 \/ 20/ }),
    ).toHaveFocus();
    expect(screen.getByRole('spinbutton', { name: 'Altitude' })).toHaveValue(4);
    press(/^Ordnance/);
    expect(
      screen.getByRole('spinbutton', { name: 'Large Fuel-Air Bombs' }),
    ).toHaveValue(1);
    press('Decrease Large Fuel-Air Bombs');
    press('Increase HE Bombs');
    press('Finish Loading');
    expect(fly).not.toHaveBeenCalled();
    expect(pass).not.toHaveBeenCalled();
    press('Fly');
    expect(fly).toHaveBeenCalledWith(
      'fighter',
      expect.objectContaining({
        altitude: 4,
        bombs: expect.objectContaining({ he: 1, fuelAirLarge: 0 }),
      }),
    );
  });

  it('loads bombs before the first flight, which cost thrust', () => {
    const { fly } = open({ bombCapacity: 2, flight: undefined });
    expect(screen.getByTestId('flight-summary')).toHaveTextContent(
      'Thrust 1 · Safe 6 · Max 9',
    );
    expect(
      screen.queryByRole('button', { name: 'Increase HE Bombs' }),
    ).toBeNull();
    press(/^Ordnance/);
    press('Increase HE Bombs');
    press('Increase Cluster Bombs');
    expect(screen.getByRole('heading')).toHaveTextContent('Ordnance 2 / 2');
    expect(screen.getByText(/\+25 BV/)).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Increase HE Bombs' }),
    ).toBeDisabled();
    press('Finish Loading');
    expect(screen.getByTestId('flight-summary')).toHaveTextContent(
      'Thrust 1 · Safe 5 · Max 8',
    );
    press('Fly');
    expect(fly).toHaveBeenCalledWith(
      'fighter',
      expect.objectContaining({ bombs: { he: 1, cluster: 1 } }),
    );
  });

  it('loads weapons on the bomb points outside, and none in the bay', () => {
    const { fly } = open(
      { bombCapacity: 7, bayCapacity: 5, flight: undefined },
      { unitQuirks: ['internal_bomb'] },
    );
    press(/^Ordnance/);
    press('Increase Air-to-Air Arrow Missiles');
    press('Increase Rocket Launcher Pods');
    expect(screen.getByText(/Wings 6 \/ 7/)).toBeVisible();
    expect(screen.getByText(/\+75 BV/)).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: 'Increase Light Air-to-Air Missiles',
      }),
    ).toBeDisabled();
    expect(screen.queryByRole('spinbutton', { name: /^Bay: TAG/ })).toBeNull();
    press('Finish Loading');
    press('Fly');
    expect(fly).toHaveBeenCalledWith(
      'fighter',
      expect.objectContaining({
        bombs: { he: 0, cluster: 0, airToAirArrow: 1, rocketPod: 1 },
      }),
    );
  });

  it('loads the bomb bay of an aircraft with the quirk, at no thrust', () => {
    const { fly } = open(
      { bayCapacity: 2, flight: undefined },
      { unitQuirks: ['internal_bomb'] },
    );
    expect(
      screen.queryByRole('button', { name: 'Increase HE Bombs' }),
    ).toBeNull();
    press(/^Ordnance/);
    press('Increase Bay: HE Bombs');
    press('Increase Bay: HE Bombs');
    expect(screen.getByText(/Bay 2 \/ 2/)).toBeVisible();
    expect(screen.getByText(/\+24 BV/)).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Increase Bay: Cluster Bombs' }),
    ).toBeDisabled();
    press('Finish Loading');
    expect(screen.getByTestId('flight-summary')).toHaveTextContent('Safe 6');
    press('Fly');
    expect(fly).toHaveBeenCalledWith(
      'fighter',
      expect.objectContaining({ bayBombs: { he: 2, cluster: 0 } }),
    );
  });

  it('loads no more of a bomb than the stores of the company hold', () => {
    open({
      bombCapacity: 5,
      bombStock: { he: 1, cluster: 0 },
      flight: undefined,
    });
    press(/^Ordnance/);
    press('Increase HE Bombs');
    for (const type of ['HE', 'Cluster'])
      expect(
        screen.getByRole('button', { name: `Increase ${type} Bombs` }),
      ).toBeDisabled();
    expect(
      screen.getByText(/stores hold 1 HE Bombs, 0 Cluster Bombs\./),
    ).toBeInTheDocument();
  });

  it('offers no bombs to an aircraft that has flown', () => {
    open();
    expect(screen.queryByText('HE Bombs')).toBeNull();
  });

  it('offers leaving for good only to a flight that leaves the map', () => {
    const { fly } = open();
    expect(screen.queryByRole('switch')).toBeNull();
    press('Increase Velocity');
    expect(screen.getByTestId('flight-summary')).toHaveTextContent(
      /Back in round \d+/,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Leave For Good' }));
    expect(
      screen.getByText('Leaves the battle at the end of the round.'),
    ).toBeVisible();
    press('Fly');
    expect(fly).toHaveBeenCalledWith('fighter', {
      velocity: 2,
      altitude: 5,
      turns: [],
      leaveForGood: true,
    });
  });

  it('asks a returning aircraft where to enter', () => {
    const { fly } = open(
      { offMap: true, returning: true, offMapReturnTurn: 1 },
      { position: { q: 0, r: -8 }, facing: 0 },
    );
    fireEvent.change(screen.getByLabelText('Entry Facing'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText('Entry Hex'), {
      target: { value: '1,-8' },
    });
    press('Fly');
    expect(fly).toHaveBeenCalledWith(
      'fighter',
      expect.objectContaining({
        entry: { position: { q: 1, r: -8 }, facing: 2 },
      }),
    );
  });

  it('names the entry facings as a long map lies and keeps their numbers', () => {
    const session = flightBattle(
      { offMap: true, returning: true, offMapReturnTurn: 1 },
      { position: { q: 0, r: -8 }, facing: 0 },
    );
    loadIntoStore(session);
    render(
      <BoardDirectionsProvider size={{ radius: 19, halfWidth: 11 }}>
        <FlightOrders
          session={session}
          grid={gridOf(session)}
          unitId="fighter"
        />
      </BoardDirectionsProvider>,
    );
    const names = ['NE', 'SE', 'S', 'SW', 'NW', 'N'];
    const options = within(
      screen.getByLabelText('Entry Facing'),
    ).getAllByRole<HTMLOptionElement>('option');
    expect(options).not.toHaveLength(0);
    for (const { value, text } of options)
      expect([value, text]).toEqual([value, names[Number(value)]]);
  });

  it('gives a spheroid hexes to drift in place of a velocity', () => {
    const { fly } = open({ spheroid: true });
    expect(screen.queryByRole('button', { name: /Velocity/ })).toBeNull();
    press('Increase Hexes');
    press('Fly');
    expect(fly).toHaveBeenCalledWith('fighter', {
      velocity: 0,
      altitude: 5,
      turns: [],
      hexes: 1,
    });
  });

  it('leaves an aircraft out of control only the pass', () => {
    const { fly, pass } = open({ outOfControl: true });
    expect(screen.getByRole('status')).toHaveTextContent(
      'It is out of control.',
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    press('Fly Straight On');
    expect(pass).toHaveBeenCalledWith('fighter');
    expect(fly).not.toHaveBeenCalled();
    expect(useGameplayStore.getState().ui.selectedUnitId).toBeNull();
  });
});

it('offers an aircraft in flight no ground moves or rotation', () => {
  const offered = (activeUnitInFlight: boolean) =>
    buildCommandRegistry(
      {
        phase: GamePhase.Movement,
        activeUnitId: 'fighter',
        canAct: true,
        activeUnitInFlight,
      } as Parameters<typeof buildCommandRegistry>[0],
      'combat',
    ).filter(
      ({ id, category }) =>
        category === 'movement' || id.startsWith('facing.rotate'),
    );
  expect(offered(false)).not.toHaveLength(0);
  expect(offered(true)).toHaveLength(0);
});
