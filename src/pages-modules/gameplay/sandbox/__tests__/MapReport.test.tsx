import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type {
  BattlefieldResult,
  IBattlefield,
  IBattlefieldFigures,
} from '@/types/battlefield/Battlefield';

import { readMapMark } from '@/lib/sandbox/mapMarks';
import { figureWarnings } from '@/utils/gameplay/battlefield/figures';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { trialSite } from '@/utils/gameplay/battlefield/trialSites';

import { MapReport } from '../MapReport';

const recipe = {
  site: trialSite('valley', 'river', { woods: 'usual', hills: 'usual' }),
  seed: 1,
  radius: 8 as const,
  generatorVersion: GENERATOR_VERSION,
};
const moves = { walk: 1, tracked: 1, wheeled: 1, hover: 1 };
const figures = (
  change: Partial<IBattlefieldFigures> = {},
): IBattlefieldFigures => ({
  startHexes: { north: moves, south: moves },
  routes: moves,
  crossing: moves,
  walkDifference: 0,
  coverDifference: 0,
  heightDifference: 0,
  sightBlocked: 0,
  halfBlockedRange: 15,
  ...change,
});
const made = (
  change: Partial<IBattlefieldFigures> = {},
  extra: Partial<IBattlefield> = {},
): BattlefieldResult => ({
  ok: true,
  battlefield: {
    recipe,
    hexes: [],
    figures: figures(change),
    warnings: figureWarnings(figures(change)),
    tries: 1,
    uneven: false,
    settlementDropped: false,
    ...extra,
  },
});
const checks = () => screen.getByTestId('map-checks');
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => localStorage.clear());

it('says only Playable for a map with nothing worth saying', () => {
  render(<MapReport result={made()} />);
  expect(checks()).toHaveTextContent(/^ChecksPlayable$/);
});

it('gives the faults of a map that cannot be fought on', () => {
  render(
    <MapReport
      result={{
        ok: false,
        recipe,
        faults: [
          { guarantee: 'tracked_route', text: 'Tracks have no way across.' },
          { guarantee: 'start_room', text: 'The north side has no room.' },
        ],
      }}
    />,
  );
  expect(checks()).toHaveTextContent('Tracks have no way across.');
  expect(checks()).toHaveTextContent('The north side has no room.');
  expect(checks()).not.toHaveTextContent('Playable');
});

it('says when the map is uneven and when the town was left out', () => {
  render(
    <MapReport result={made({}, { uneven: true, settlementDropped: true })} />,
  );
  expect(checks()).toHaveTextContent('Uneven: no even map came in 8 tries.');
  expect(checks()).toHaveTextContent(
    'The town did not fit, so it was left out.',
  );
});

it('does not warn for a figure on the warning limit', () => {
  render(
    <MapReport
      result={made({
        walkDifference: 0.5,
        coverDifference: 0.35,
        heightDifference: 1.5,
      })}
    />,
  );
  expect(checks()).not.toHaveTextContent('Warning from');
});

it('gives each warning its value and limit', () => {
  render(
    <MapReport
      result={made({
        walkDifference: 0.62,
        coverDifference: 0.41,
        heightDifference: 1.74,
      })}
    />,
  );
  expect(checks()).toHaveTextContent(
    'Walk to the middle differs by 62%. Warning from 50%.',
  );
  expect(checks()).toHaveTextContent(
    'Cover differs by 41 points. Warning from 35 points.',
  );
  expect(checks()).toHaveTextContent(
    'Height differs by 1.7 levels. Warning from 1.5 levels.',
  );
});

it('never lets a value and its limit read the same', () => {
  render(
    <MapReport
      result={made({
        walkDifference: 0.5004,
        coverDifference: 0.3503,
        heightDifference: 1.53,
      })}
    />,
  );
  expect(checks()).toHaveTextContent(
    'Walk to the middle differs by 50.04%. Warning from 50.00%.',
  );
  expect(checks()).toHaveTextContent(
    'Cover differs by 35.03 points. Warning from 35.00 points.',
  );
  expect(checks()).toHaveTextContent(
    'Height differs by 1.53 levels. Warning from 1.50 levels.',
  );
});

it('keeps Good or Bad with its note, and takes it away again', () => {
  render(<MapReport result={made()} />);
  const note = screen.getByLabelText('Note');
  expect(note).toHaveAttribute('maxlength', '200');
  fireEvent.change(note, { target: { value: 'too open' } });
  expect(readMapMark(recipeText(recipe))).toBeUndefined();

  press('Bad');
  expect(screen.getByRole('button', { name: 'Bad' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(readMapMark(recipeText(recipe))).toMatchObject({
    mark: 'bad',
    note: 'too open',
  });
  fireEvent.change(note, { target: { value: 'fine after all' } });
  press('Good');
  expect(readMapMark(recipeText(recipe))).toMatchObject({
    mark: 'good',
    note: 'fine after all',
  });
  press('Good');
  expect(readMapMark(recipeText(recipe))).toBeUndefined();
});

it('shows the rating of the map that is on the screen', () => {
  const first = render(<MapReport result={made()} />);
  press('Good');
  first.rerender(
    <MapReport result={made({}, { recipe: { ...recipe, seed: 2 } })} />,
  );
  expect(screen.getByRole('button', { name: 'Good' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  first.rerender(<MapReport result={made()} />);
  expect(screen.getByRole('button', { name: 'Good' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
