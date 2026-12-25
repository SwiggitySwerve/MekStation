import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { landingStrip } from '@/utils/gameplay/aerospace/landing';

import { FlightOrders } from '../FlightOrders';
import { draftedPath } from '../flightOrders.model';
import { RunwayObstacleMark } from '../LandingOrder';
import {
  fighterOf,
  flightBattle,
  gridOf,
  loadIntoStore,
} from './flightBattle.test-helpers';

const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

/** The panel and the map mark of a fighter low over the map. */
function open(...args: Parameters<typeof flightBattle>) {
  const session = flightBattle(...args);
  const fly = jest.spyOn(loadIntoStore(session), 'fly');
  render(
    <>
      <FlightOrders session={session} grid={gridOf(session)} unitId="fighter" />
      <svg>
        <RunwayObstacleMark session={session} unit={fighterOf(session)} />
      </svg>
    </>,
  );
  return { fly, session };
}

// Off the column the Atlas stands on.
const CLEAR = { position: { q: 1, r: 7 } };

it('shows the roll and its price, then lands', () => {
  const { fly } = open({ altitude: 1 }, CLEAR);
  press('Land');
  expect(fly).not.toHaveBeenCalled();
  expect(screen.getByTestId('landing-roll')).toHaveTextContent(
    'Lands over the 8 hexes ahead. Needs 7+ (58%). A miss costs 10 damage to the front for each point; it lands either way.',
  );
  expect(screen.queryByTestId('runway-obstacle')).toBeNull();
  press('Land');
  expect(fly).toHaveBeenCalledWith(
    'fighter',
    expect.objectContaining({ landing: 'runway' }),
  );
});

it('names and marks the first thing in the way', () => {
  open({ altitude: 1 });
  press('Land');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'It needs 8 hexes ahead, and at hex 8 a unit is in the way.',
  );
  expect(screen.getByTestId('runway-obstacle')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Land' })).toBeDisabled();
  press('Back to Flight');
  expect(screen.queryByTestId('runway-obstacle')).toBeNull();
  expect(screen.getByTestId('flight-summary')).toBeInTheDocument();
});

it('offers both ways always and says why one is not open', () => {
  open({ altitude: 5 }, CLEAR);
  press('Vertical Landing');
  expect(screen.getByRole('alert')).toHaveTextContent('VSTOL');
  press('Back to Flight');
  press('Land');
  expect(screen.getByRole('alert')).toHaveTextContent('from altitude 1');
});

it('draws the hexes the landing needs, blocked or not', () => {
  const session = flightBattle({ altitude: 1 });
  const unit = fighterOf(session);
  expect(
    draftedPath(unit, gridOf(session), {
      velocity: 0,
      altitude: 1,
      turns: [],
      landing: 'runway',
    }),
  ).toEqual([unit.position, ...landingStrip(unit, 'runway')]);
});
