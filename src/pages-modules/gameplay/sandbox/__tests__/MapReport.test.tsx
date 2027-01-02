import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type {
  BattlefieldResult,
  IBattlefield,
  IBattlefieldFigures,
} from '@/types/battlefield/Battlefield';
import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import { ReasonSelect } from '@/components/ui';
import {
  readMapMark,
  removeMapMark,
  saveMapMark,
} from '@/lib/sandbox/mapMarks';
import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { figureWarnings } from '@/utils/gameplay/battlefield/figures';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';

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
  behind: {
    walkDifference: 'south',
    coverDifference: 'south',
    heightDifference: 'south',
  },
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
const onNewMap = jest.fn();
const onPrevious = jest.fn();
const onRated = jest.fn();
function Report(
  props: Partial<React.ComponentProps<typeof MapReport>> & {
    readonly result: BattlefieldResult;
  },
) {
  return <MapReport onNewMap={onNewMap} onRated={onRated} {...props} />;
}
const wide = (matches: boolean) =>
  (window.matchMedia as jest.Mock).mockImplementation((media: string) => ({
    matches,
    media,
  }));
const button = (name: string) => screen.getByRole('button', { name });
const checks = () => screen.getByTestId('map-checks');
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  localStorage.clear();
  onNewMap.mockReset();
  onPrevious.mockReset();
  onRated.mockReset();
  wide(true);
});

it('says what a playable map was checked for', () => {
  render(<Report result={made()} />);
  expect(checks()).toHaveTextContent(
    /^Playable: both sides can reach each other on foot, on wheels, on tracks and by hovercraft\.$/,
  );
});

it('gives the faults of a map that cannot be fought on', () => {
  render(
    <Report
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
  // First line, in its own colour and with its own icon.
  expect(checks()).toHaveTextContent(/^Not Playable/);
  expect(screen.getByText('Not Playable')).toHaveClass('text-red-400');
  expect(checks().querySelector('[data-icon-name="error"]')).toHaveClass(
    'text-red-400',
  );
  expect(checks().querySelector('[data-icon-name="warning"]')).toBeNull();
});

it('is one state, with its warnings counted and no line of reach', () => {
  const view = render(
    <Report result={made({}, { uneven: true, tries: 24 })} />,
  );
  expect(checks()).toHaveTextContent('Playable, 1 Warning');
  expect(checks()).not.toHaveTextContent('Playable:');
  expect(checks()).toHaveTextContent(
    'One side has more height, woods or water.',
  );
  for (const settlement of ['town', 'farmland'] as const) {
    const asked = { ...recipe, site: { ...recipe.site, settlement } };
    view.rerender(
      <Report
        result={made(
          {},
          { recipe: asked, uneven: true, settlementDropped: true },
        )}
      />,
    );
    expect(checks()).toHaveTextContent('Playable, 2 Warnings');
    expect(checks()).toHaveTextContent(
      `The ${settlement} did not fit, so the map has no buildings.`,
    );
  }
});

it('does not warn for a figure on the warning limit', () => {
  render(
    <Report
      result={made({
        walkDifference: 0.5,
        coverDifference: 0.35,
        heightDifference: 1.5,
      })}
    />,
  );
  expect(checks()).not.toHaveTextContent('Limit');
});

const warned = {
  walkDifference: 0.54,
  coverDifference: 0.41,
  heightDifference: 1.74,
};

it('names your side where it is worse off', () => {
  render(<Report result={made(warned)} />);
  expect(checks()).toHaveTextContent(
    "Your side has the longer walk to the middle: the enemy's is 54% shorter. Limit 50%.",
  );
  expect(checks()).toHaveTextContent(
    'Your side has 41 points less cover. Limit 35 points.',
  );
  expect(checks()).toHaveTextContent(
    'Your half is 1.7 levels lower on average. Limit 1.5 levels.',
  );
});

it('names the enemy where it is worse off', () => {
  const north = {
    walkDifference: 'north',
    coverDifference: 'north',
    heightDifference: 'north',
  } as const;
  render(<Report result={made({ ...warned, behind: north })} />);
  expect(checks()).toHaveTextContent(
    'The enemy has the longer walk to the middle: yours is 54% shorter.',
  );
  expect(checks()).toHaveTextContent('The enemy has 41 points less cover.');
  expect(checks()).toHaveTextContent(
    "The enemy's half is 1.7 levels lower on average.",
  );
});

it('never lets a value and its limit read the same', () => {
  render(
    <Report
      result={made({
        walkDifference: 0.5004,
        coverDifference: 0.3503,
        heightDifference: 1.53,
      })}
    />,
  );
  expect(checks()).toHaveTextContent('50.04% shorter. Limit 50.00%.');
  expect(checks()).toHaveTextContent(
    '35.03 points less cover. Limit 35.00 points.',
  );
  expect(checks()).toHaveTextContent(
    '1.53 levels lower on average. Limit 1.50 levels.',
  );
});

const note = () => screen.getByLabelText('Note');
const write = (value: string) =>
  fireEvent.change(note(), { target: { value } });
const pressed = (name: string) =>
  button(name).getAttribute('aria-pressed') === 'true';
const stored = () => readMapMark(recipeText(recipe));
const next = made({}, { recipe: { ...recipe, seed: 2 } });

it('keeps a note written before the mark once a mark is given', () => {
  render(<Report result={made()} />);
  expect(note()).toHaveAttribute('maxlength', '200');
  expect(note()).toHaveAccessibleDescription('Kept once you rate the map.');
  write('too open');
  expect(stored()).toBeUndefined();
  press('Bad');
  expect(stored()).toMatchObject({ mark: 'bad', note: 'too open' });
  expect(note()).not.toHaveAccessibleDescription('Kept once you rate the map.');
  write('fine after all');
  press('Good');
  expect(stored()).toMatchObject({ mark: 'good', note: 'fine after all' });
  press('Good');
  expect(stored()).toBeUndefined();
  expect(note()).toHaveAccessibleDescription('Kept once you rate the map.');
});

it('clears note and mark together on another map and brings both back', () => {
  const view = render(<Report result={made()} />);
  write('too open');
  press('Bad');
  view.rerender(<Report result={next} />);
  expect([pressed('Good'), pressed('Bad')]).toEqual([false, false]);
  expect(note()).toHaveValue('');
  view.rerender(<Report result={made()} />);
  expect([pressed('Good'), pressed('Bad')]).toEqual([false, true]);
  expect(note()).toHaveValue('too open');
});

it('fills Good green and Bad red, at once', () => {
  render(<Report result={made()} />);
  expect(button('Good')).toHaveClass(
    'aria-pressed:bg-green-700',
    'transition-none',
  );
  expect(button('Bad')).toHaveClass(
    'aria-pressed:bg-red-600',
    'transition-none',
  );
});

it('says how many maps are rated on this device', () => {
  const view = render(<Report result={made()} />);
  expect(screen.queryByText(/maps? rated|Your Rating/)).toBeNull();
  press('Good');
  expect(screen.getByText('Saved, 1 map rated on this device')).toBeVisible();
  expect(screen.queryByText(/Your Rating/)).toBeNull();
  view.rerender(<Report result={next} />);
  press('Bad');
  expect(screen.getByText('Saved, 2 maps rated on this device')).toBeVisible();
});

it('tells of a mark only when one is given', () => {
  render(<Report result={made()} />);
  press('Bad');
  press('Bad');
  expect(onRated.mock.calls).toEqual([['bad']]);
});

it('takes no mark for the old picture while the next is drawn', () => {
  wide(true);
  const view = render(<Report result={made()} />);
  press('Good');
  write('old');
  view.rerender(<Report result={made()} drawing={27} />);
  expect(pressed('Good')).toBe(false);
  expect(note()).toHaveValue('');
  removeMapMark(recipeText(recipe));
  onRated.mockReset();
  expect(screen.getByText('Drawing Map 27...')).toBeVisible();
  // The old result keeps its room but cannot be seen.
  expect(screen.getByText(/^Playable:/).closest('.invisible')).not.toBeNull();
  expect(button('Good')).toBeDisabled();
  expect(button('Bad')).toBeDisabled();
  expect(note()).toBeDisabled();
  press('Good');
  fireEvent.keyDown(document.body, { key: 'b' });
  expect(stored()).toBeUndefined();
  expect(onRated).not.toHaveBeenCalled();
});

it('has New Map last, and Previous Map only with a map to go back to', () => {
  const view = render(<Report result={made()} />);
  expect(screen.queryByRole('button', { name: 'Previous Map' })).toBeNull();
  press('New Map');
  expect(onNewMap).toHaveBeenCalledTimes(1);
  view.rerender(<Report result={made()} onPrevious={onPrevious} />);
  expect(
    button('Previous Map').querySelector('[data-icon-name="arrow-left"]'),
  ).not.toBeNull();
  press('Previous Map');
  expect(onPrevious).toHaveBeenCalledTimes(1);
  expect(
    screen.getAllByRole('button').map((b) => b.textContent || b.title),
  ).toEqual(['Good', 'Bad', 'Previous Map', 'New Map']);
});

it('rates and draws with G, B and N, named in the tooltips', () => {
  render(<Report result={made()} />);
  expect(button('Good')).toHaveAttribute('title', 'Good (G)');
  expect(button('Bad')).toHaveAttribute('title', 'Bad (B)');
  expect(button('New Map')).toHaveAttribute('title', 'New Map (N)');
  fireEvent.keyDown(document.body, { key: 'g' });
  expect(stored()?.mark).toBe('good');
  fireEvent.keyDown(document.body, { key: 'B' });
  expect(stored()?.mark).toBe('bad');
  fireEvent.keyDown(document.body, { key: 'n' });
  expect(onNewMap).toHaveBeenCalledTimes(1);
});

it('leaves the keys alone in a field, with a modifier and when narrow', () => {
  const view = render(<Report result={made()} />);
  fireEvent.keyDown(note(), { key: 'g' });
  expect(stored()).toBeUndefined();
  // Checked one by one: two ratings in a row would take each other back.
  for (const held of ['ctrlKey', 'metaKey', 'altKey', 'repeat']) {
    fireEvent.keyDown(document.body, { key: 'g', [held]: true });
    expect(stored()).toBeUndefined();
  }
  wide(false);
  fireEvent.keyDown(document.body, { key: 'g' });
  fireEvent.keyDown(document.body, { key: 'n' });
  expect(stored()).toBeUndefined();
  expect(onNewMap).not.toHaveBeenCalled();
  view.unmount();
});

it('leaves the keys to a list, open or closed', () => {
  render(
    <>
      <Report result={made()} />
      <ReasonSelect
        label="Landform"
        options={[{ value: 'a', label: 'Anything' }]}
        value="a"
        onChange={jest.fn()}
      />
    </>,
  );
  const list = screen.getByRole('combobox', { name: 'Landform' });
  for (const open of ['false', 'true']) {
    expect(list).toHaveAttribute('aria-expanded', open);
    for (const key of ['g', 'b', 'n']) fireEvent.keyDown(list, { key });
    expect(stored()).toBeUndefined();
    expect(onNewMap).not.toHaveBeenCalled();
    fireEvent.click(list);
  }
});

it('shows what was saved with a way back', () => {
  const onUndo = jest.fn();
  render(
    <Report
      result={made()}
      saved={{ seed: 12, mark: 'bad' }}
      onUndo={onUndo}
    />,
  );
  expect(screen.getByText('Map 12 saved as Bad.')).toBeVisible();
  expect(button('Undo')).toHaveClass('text-text-theme-primary!');
  press('Undo');
  expect(onUndo).toHaveBeenCalledTimes(1);
});

const fullStorage = () =>
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
const NOT_SAVED = 'Not saved: this browser did not store it.';

it('does not show a mark that could not be saved', () => {
  const write = fullStorage();
  render(<Report result={made()} />);
  press('Good');
  expect(pressed('Good')).toBe(false);
  expect(screen.getByRole('alert')).toHaveTextContent(NOT_SAVED);
  expect(screen.queryByText(/maps? rated/)).toBeNull();
  expect(onRated).not.toHaveBeenCalled();
  write.mockRestore();
  press('Good');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(pressed('Good')).toBe(true);
});

it('says when an edited note or a removal is not saved', () => {
  render(<Report result={made()} />);
  press('Bad');
  const write = fullStorage();
  write.mockClear();
  write.mockImplementation(() => {
    throw new Error('full');
  });
  press('Bad');
  expect(pressed('Bad')).toBe(true);
  expect(screen.getByRole('alert')).toHaveTextContent(NOT_SAVED);
  write.mockRestore();
});

it('saves a note edited after the mark, and shows it again', () => {
  const first = render(<Report result={made()} />);
  press('Bad');
  write('no way round');
  expect(stored()).toMatchObject({ mark: 'bad', note: 'no way round' });
  first.unmount();
  render(<Report result={made()} />);
  expect(note()).toHaveValue('no way round');
});

it('shows a mark from another tab when the window gets the focus', () => {
  render(<Report result={made()} />);
  write('mine');
  fireEvent.focus(window);
  expect(note()).toHaveValue('mine');
  saveMapMark({ recipe: recipeText(recipe), mark: 'good', note: 'theirs' });
  expect(pressed('Good')).toBe(false);
  fireEvent.focus(window);
  expect(pressed('Good')).toBe(true);
  expect(note()).toHaveValue('theirs');
  expect(screen.getByText('Saved, 1 map rated on this device')).toBeVisible();
  removeMapMark(recipeText(recipe));
  fireEvent.focus(window);
  expect(pressed('Good')).toBe(false);
  expect(note()).toHaveValue('');
});

const opening = (change: Partial<IOpeningFigures> = {}): IOpeningFigures => ({
  heightGap: 0,
  seen: 16,
  pairs: 16,
  ...change,
});

it('tells how many pairs see each other, without a warning', () => {
  const view = render(<Report result={made()} opening={opening()} />);
  expect(checks()).toHaveTextContent(
    /^Playable: .*At the start 16 of 16 pairs of units see each other\.$/,
  );
  view.rerender(<Report result={made()} opening={opening({ seen: 0 })} />);
  expect(checks()).toHaveTextContent('No unit sees an enemy at the start.');
  view.rerender(
    <Report result={made()} opening={opening({ seen: 1, pairs: 1 })} />,
  );
  expect(checks()).toHaveTextContent(
    'At the start 1 of 1 pair of units sees each other.',
  );
});

it('says nothing of the opening before it is known', () => {
  render(<Report result={made()} />);
  expect(checks()).not.toHaveTextContent('at the start');
});

it('warns for your units standing lower, above the limit', () => {
  const view = render(
    <Report
      result={made()}
      opening={opening({ heightGap: 3, lower: 'south' })}
    />,
  );
  expect(checks()).toHaveTextContent(
    'Playable, 1 WarningYour units start 3.0 levels lower on average. Limit 2.0 levels.',
  );
  view.rerender(
    <Report
      result={made()}
      opening={opening({ heightGap: 2, lower: 'south' })}
    />,
  );
  expect(checks()).not.toHaveTextContent('Limit');
  expect(checks()).toHaveTextContent(/^Playable:/);
});

it('names the enemy where its units stand lower', () => {
  render(
    <Report
      result={made()}
      opening={opening({ heightGap: 2.04, lower: 'north' })}
    />,
  );
  expect(checks()).toHaveTextContent(
    "The enemy's units start 2.04 levels lower on average. Limit 2.00 levels.",
  );
});

it('says of a climb who holds the top and its price, and warns of no height', () => {
  // The way down may cost more, which the crossing counts.
  const crossing = { ...moves, walk: 47, wheeled: 59 };
  const wayUp = { ...moves, walk: 46, wheeled: 58 };
  const climb = (high?: 'south') =>
    made(
      { crossing, wayUp, startRise: 12, walkDifference: 0.6 },
      {
        recipe: {
          ...recipe,
          site: {
            ...recipe.site,
            landform: 'mountain_climb',
            ...(high && { high }),
          },
        },
      },
    );
  const price =
    "The way up costs a 'Mech 46 and a wheeled vehicle 58 movement points.";
  const view = render(
    <Report
      result={climb()}
      opening={opening({ heightGap: 12, lower: 'south' })}
    />,
  );
  expect(checks()).toHaveTextContent(
    `The enemy holds the top, 12 levels above you. ${price}`,
  );
  // Of the height nothing, of a longer walk as on any map.
  expect(checks()).toHaveTextContent('Playable, 1 Warning');
  expect(checks()).not.toHaveTextContent('levels lower');
  view.rerender(<Report result={climb('south')} />);
  expect(checks()).toHaveTextContent(
    `You hold the top, 12 levels above the enemy. ${price}`,
  );
  view.rerender(<Report result={made()} />);
  expect(checks()).not.toHaveTextContent('The way up');
});

it('keeps the opening out of sight while the next map is drawn', () => {
  render(<Report result={made()} drawing={5} opening={opening()} />);
  expect(
    screen.getByText(/pairs of units/).closest('.invisible'),
  ).not.toBeNull();
});

it('says that the ramparts were left out', () => {
  render(<Report result={made({}, { worksDropped: true })} />);
  expect(checks()).toHaveTextContent(
    'Playable, 1 WarningThe ramparts did not fit, so they were left out.',
  );
});

it('says that the trenches alone were left out', () => {
  render(<Report result={made({}, { trenchesDropped: true })} />);
  expect(checks()).toHaveTextContent(
    'Playable, 1 WarningThe trenches did not fit, so they were left out.',
  );
});

it('says that the trenches were left out with them', () => {
  const works = { kind: 'ramparts_and_trenches', holder: 'south' } as const;
  render(
    <Report
      result={made({}, { recipe: { ...recipe, works }, worksDropped: true })}
    />,
  );
  expect(checks()).toHaveTextContent(
    'The ramparts and trenches did not fit, so they were left out.',
  );
});
