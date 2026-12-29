import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { buildCommandRegistry } from '@/components/gameplay/TacticalActionDock/useCommandRegistry';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';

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
    expect(screen.getByText(/2 of 2 bomb points used/)).toHaveTextContent(
      'They add 25 to its Battle Value.',
    );
    expect(
      screen.getByRole('button', { name: 'Increase HE Bombs' }),
    ).toBeDisabled();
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
    expect(screen.getByText(/6 of 7 bomb points used/)).toHaveTextContent(
      'They add 75 to its Battle Value.',
    );
    expect(
      screen.getByRole('button', {
        name: 'Increase Light Air-to-Air Missiles',
      }),
    ).toBeDisabled();
    expect(screen.queryByText(/^Bay: TAG/)).toBeNull();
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
    expect(
      screen.getByText(/2 of 2 points used in the bomb bay/),
    ).toHaveTextContent('They add 24 to its Battle Value.');
    expect(
      screen.getByRole('button', { name: 'Increase Bay: Cluster Bombs' }),
    ).toBeDisabled();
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
      /Return turn \d+/,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Leave For Good' }));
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
