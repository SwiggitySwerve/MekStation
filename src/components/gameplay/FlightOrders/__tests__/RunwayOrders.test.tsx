import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  useGameplaySelector,
  useGameplayStore,
} from '@/stores/useGameplayStore';
import { GameSide } from '@/types/gameplay';
import { landingStrip } from '@/utils/gameplay/aerospace/landing';

import { FlightOrders } from '../FlightOrders';
import { draftedPath, unitToFly } from '../flightOrders.model';
import { RunwayObstacleMark, TakeOffButtons } from '../RunwayOrders';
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
  expect(screen.getByTestId('runway-forecast')).toHaveTextContent(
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
  press('Back');
  expect(screen.queryByTestId('runway-obstacle')).toBeNull();
  expect(screen.getByTestId('flight-summary')).toBeInTheDocument();
});

it('offers both ways always and says why one is not open', () => {
  open({ altitude: 5 }, CLEAR);
  press('Vertical Landing');
  expect(screen.getByRole('alert')).toHaveTextContent('VSTOL');
  press('Back');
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

describe('on the ground', () => {
  const GROUNDED = { altitude: 0, airborneState: 'grounded' } as const;

  /** The board: ground moves and take-off buttons, or the drafted take-off. */
  function Board({
    session,
  }: {
    readonly session: ReturnType<typeof flightBattle>;
  }): React.ReactElement {
    const draft = useGameplaySelector((state) => state.flightOrders);
    const unit = fighterOf(session);
    return (
      <>
        {unitToFly(session, unit.id, GameSide.Player, draft) ? (
          <FlightOrders
            session={session}
            grid={gridOf(session)}
            unitId={unit.id}
          />
        ) : (
          <TakeOffButtons unit={unit} disabled={false} />
        )}
        <svg>
          <RunwayObstacleMark session={session} unit={unit} />
        </svg>
      </>
    );
  }

  function board(...args: Parameters<typeof flightBattle>) {
    const session = flightBattle(...args);
    const fly = jest.spyOn(loadIntoStore(session), 'fly');
    render(<Board session={session} />);
    return fly;
  }

  it('names the roll and the price of a vertical take-off first', () => {
    const fly = board(GROUNDED);
    press('Vertical Take-Off');
    // Piloting 5 and 2 for a fighter that goes straight up.
    expect(screen.getByTestId('runway-forecast')).toHaveTextContent(
      'Needs 7+ (58%). A miss damages the landing gear; by 3 or more it can also stay down with 20 to 100 damage.',
    );
    expect(fly).not.toHaveBeenCalled();
    press('Vertical Take-Off');
    expect(fly).toHaveBeenCalledWith('fighter', {
      velocity: 1,
      altitude: 1,
      turns: [],
      takeOff: 'vertical',
    });
  });

  it('takes off over 10 clear hexes with a short runway, without a roll', () => {
    const fly = board({ ...GROUNDED, stol: true }, CLEAR);
    press('Take Off');
    expect(screen.getByTestId('runway-forecast')).toHaveTextContent(
      'Takes off over the 10 hexes ahead, without a roll.',
    );
    press('Take Off');
    expect(fly).toHaveBeenCalledWith(
      'fighter',
      expect.objectContaining({ takeOff: 'runway' }),
    );
  });

  it('returns from loading to the same take-off without committing early', () => {
    const fly = board({ ...GROUNDED, bombCapacity: 2, flight: undefined });
    press('Vertical Take-Off');
    fireEvent.click(screen.getByRole('button', { name: /^Ordnance/ }));
    expect(
      screen.queryByRole('button', { name: 'Vertical Take-Off' }),
    ).toBeNull();
    press('Increase HE Bombs');
    press('Finish Loading');
    expect(fly).not.toHaveBeenCalled();
    press('Vertical Take-Off');
    expect(fly).toHaveBeenCalledWith(
      'fighter',
      expect.objectContaining({
        takeOff: 'vertical',
        bombs: { he: 1, cluster: 0 },
      }),
    );
  });

  it('marks what blocks the runway and goes back to the ground moves', () => {
    board(GROUNDED);
    press('Take Off');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'It needs 20 hexes ahead, and at hex 8 a unit is in the way.',
    );
    expect(screen.getByTestId('runway-obstacle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take Off' })).toBeDisabled();
    press('Back');
    expect(screen.queryByTestId('runway-obstacle')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Vertical Take-Off' }),
    ).toBeEnabled();
  });

  it('is told why it cannot take off', () => {
    board(GROUNDED, { shutdown: true });
    press('Vertical Take-Off');
    expect(screen.getByRole('alert')).toHaveTextContent('It is shut down.');
  });

  it('has no take-off in the air', () => {
    render(
      <TakeOffButtons unit={fighterOf(flightBattle())} disabled={false} />,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});

it('keeps a draft with the aircraft it was made for', () => {
  const { session } = open({ altitude: 1 }, CLEAR);
  press('Land');
  const draft = useGameplayStore.getState().flightOrders;
  expect(draft).toMatchObject({ unitId: 'fighter' });
  expect(unitToFly(session, 'atlas', GameSide.Opponent, draft)).toBeNull();
});
