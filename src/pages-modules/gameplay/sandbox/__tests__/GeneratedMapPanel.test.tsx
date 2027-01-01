/** New Map in the sandbox: what it keeps, and what it waits for. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';

import type { IPlanets } from '@/components/gameplay/mapPicker/usePlanets';
import type { IMapChoice } from '@/types/battlefield/MapChoice';
import type { IClimateFacts } from '@/types/battlefield/SiteOptions';

import {
  type IAskedMap,
  useBattlefield,
} from '@/components/gameplay/mapPicker/useBattlefield';
import { readMapMark } from '@/lib/sandbox/mapMarks';
import { FIRST_RECIPE } from '@/lib/sandbox/sandboxSetup';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import {
  changeSite,
  choiceOf,
  numberedMap,
} from '@/utils/gameplay/battlefield/siteChoice';

import { GeneratedMapPanel } from '../GeneratedMapPanel';

const HOT: IClimateFacts = {
  id: 'a-hot-world',
  pressure: 'standard',
  celsius: 45,
  water: 30,
  life: 'plants',
  kind: 'terrestrial',
};
const ANY = { climate: undefined, landform: undefined, water: undefined };
const MORE = { woods: 'more' } as const;
/** A map of the hot world on which everything is left to the number. */
const THERE = choiceOf({
  ...changeSite({ recipe: FIRST_RECIPE }, undefined, {
    world: { facts: HOT },
    choices: ANY,
    levels: MORE,
  }),
  place: { system: 'a-hot-world', date: '3025-01-01' },
});
const HERE = changeSite({ recipe: FIRST_RECIPE }, undefined, {
  choices: ANY,
  levels: MORE,
});

const planetsWith = (
  state: IPlanets['state'],
  facts?: IClimateFacts,
): IPlanets => ({
  state,
  facts,
  open: jest.fn(),
  retry: jest.fn(),
  systems: [],
  factsOf: () => HOT,
  placeOf: () => undefined,
});

let value: IMapChoice;
function Panel({
  first,
  planets,
}: {
  readonly first: IMapChoice;
  readonly planets: IPlanets;
}) {
  const [choice, setChoice] = useState<IAskedMap>(first);
  value = choice;
  return (
    <GeneratedMapPanel
      value={choice}
      battlefield={useBattlefield(choice)}
      planets={planets}
      onChange={setChoice}
      forces={{ player: [], opponent: [], finishCrippled: true }}
    />
  );
}
const drawn = () => act(() => jest.advanceTimersByTimeAsync(1000));
const open = async (first: IMapChoice, planets: IPlanets) => {
  render(<Panel first={first} planets={planets} />);
  await drawn();
};
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await drawn();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest
    .spyOn(window, 'matchMedia')
    .mockReturnValue({ matches: true } as MediaQueryList);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  localStorage.clear();
});

it('goes to another place of the planet', async () => {
  await open(THERE, planetsWith('ready', HOT));
  for (let time = 0; time < 4; time++) {
    await press('New Map');
    const { seed } = value.recipe;
    expect(seed).not.toBe(THERE.recipe.seed);
    expect(value).toEqual(numberedMap(THERE, seed, HOT));
    expect(value.place).toEqual(THERE.place);
  }
});

it.each(['loading', 'failed'] as const)(
  'draws no new map of a planet while the star map is %s',
  async (state) => {
    await open(THERE, planetsWith(state));
    const again = screen.getByRole('button', { name: 'New Map' });
    expect(again).toBeDisabled();
    expect(again).toHaveAccessibleDescription(/star map/);
    fireEvent.keyDown(document.body, { key: 'n' });
    expect(value).toBe(THERE);
    // A rating is kept, and brings no next map.
    fireEvent.click(
      screen.getByRole('switch', { name: 'Next Map After Rating' }),
    );
    await press('Good');
    expect(readMapMark(recipeText(THERE.recipe))?.mark).toBe('good');
    expect(value).toBe(THERE);
    expect(screen.queryByText(/saved as Good/)).toBeNull();
  },
);

it('keeps the woods chosen over a bare place, a new map and the way back', async () => {
  const bare = Array.from({ length: 200 }, (_, at) =>
    numberedMap(HERE, at + 1),
  ).find(({ recipe }) => recipe.site.vegetation === 0)!;
  await open(bare, planetsWith('closed'));
  expect(screen.getByLabelText('Woods')).toBeDisabled();
  expect(screen.getByLabelText('Woods')).toHaveDisplayValue('More');
  await press('New Map');
  expect(value.recipe).toEqual(numberedMap(HERE, value.recipe.seed).recipe);
  await press('New Map');
  await press('Previous Map');
  await press('Previous Map');
  expect(value.recipe).toEqual(bare.recipe);
  fireEvent.change(screen.getByLabelText('Map Number'), {
    target: { value: '77' },
  });
  await drawn();
  expect(value.recipe).toEqual(numberedMap(HERE, 77).recipe);
});
