/** The whole picker with the real star map: picture, planet and failures. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';

import type { IMapChoice } from '@/types/battlefield/MapChoice';

import { climateFactsOf } from '@/lib/starmap/climateFacts';
import { loadStarMap } from '@/lib/starmap/starMap';
import { TerrainPreset } from '@/types/encounter';
import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { firstRecipe, readSite } from '@/utils/gameplay/battlefield/siteChoice';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

import { MapPicker } from '../MapPicker';
import { type IAskedMap, useBattlefield } from '../useBattlefield';
import { usePlanets } from '../usePlanets';

const mockLoad = jest.fn();
let mockLoaded = true;
jest.mock('@/lib/starmap/starMap', () => {
  const actual = jest.requireActual<typeof import('@/lib/starmap/starMap')>(
    '@/lib/starmap/starMap',
  );
  return {
    ...actual,
    isStarMapLoaded: () => mockLoaded,
    loadStarMap: () => mockLoad(),
  };
});
const actualLoad = jest.requireActual<typeof import('@/lib/starmap/starMap')>(
  '@/lib/starmap/starMap',
).loadStarMap;

let mockBroken = false;
jest.mock('@/utils/gameplay/battlefield/generate', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/generate')
  >('@/utils/gameplay/battlefield/generate');
  return {
    ...actual,
    battlefieldOf: (...args: Parameters<typeof actual.battlefieldOf>) => {
      if (mockBroken) throw new Error('broken');
      return actual.battlefieldOf(...args);
    },
  };
});
const mockPictured = jest.fn();
jest.mock('@/components/gameplay/DeploymentZonePreview', () => {
  const actual = jest.requireActual<
    typeof import('@/components/gameplay/DeploymentZonePreview')
  >('@/components/gameplay/DeploymentZonePreview');
  return {
    DeploymentZonePreview: (
      props: React.ComponentProps<typeof actual.DeploymentZonePreview>,
    ) => {
      mockPictured(props);
      return <actual.DeploymentZonePreview {...props} />;
    },
  };
});

const FIRST = firstRecipe({
  climate: 'temperate',
  landform: 'valley',
  water: 'river',
});
let value: IMapChoice;
function Picker({
  first = { recipe: FIRST },
}: {
  readonly first?: IMapChoice;
}) {
  const [choice, setChoice] = useState<IAskedMap>(first);
  value = choice;
  const planets = usePlanets(choice.place);
  return (
    <MapPicker
      value={choice}
      onChange={(next, typed) => setChoice({ ...next, typed })}
      planets={planets}
      battlefield={useBattlefield(choice)}
      open
      onOpen={jest.fn()}
    />
  );
}
const drawn = () => act(() => jest.advanceTimersByTimeAsync(1000));
const planet = () => screen.getByRole('combobox', { name: 'Planet' });
const list = (name: string) => screen.getByRole('combobox', { name });
const pick = (name: string, label: RegExp) => {
  fireEvent.click(list(name));
  fireEvent.click(screen.getByRole('option', { name: label }));
};
const goTo = async (name: string) => {
  fireEvent.focus(planet());
  await drawn();
  fireEvent.change(planet(), { target: { value: name } });
  fireEvent.click(screen.getAllByRole('option')[0]!);
  await drawn();
};
beforeAll(async () => {
  await actualLoad();
});
beforeEach(() => {
  jest.useFakeTimers();
  mockLoaded = true;
  mockBroken = false;
  mockLoad.mockReset().mockImplementation(actualLoad);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('asks for the star map only once the planet field is opened', async () => {
  mockLoaded = false;
  render(<Picker />);
  await drawn();
  expect(planet()).toHaveAttribute('placeholder', 'Search Planets');
  expect(screen.queryByLabelText('Date')).toBeNull();
  pick('Climate', /^Wet/);
  await drawn();
  expect(mockLoad).not.toHaveBeenCalled();
  fireEvent.focus(planet());
  await drawn();
  expect(mockLoad).toHaveBeenCalledTimes(1);
});

it('goes to a planet and back, keeps what it can and draws the site', async () => {
  render(<Picker />);
  await goTo('Tharkad');
  expect(value.place).toEqual({ system: 'tharkad', date: '3025-01-01' });
  const facts = climateFactsOf('tharkad', new Date('3025-01-01'));
  expect(readSite(value, facts).choices).toEqual({
    landform: 'valley',
    water: 'river',
  });
  expect(screen.getByText('Climate now follows the planet.')).toBeVisible();
  // The picture is of the hexes the battle has.
  const { radius } = value.recipe;
  const terrain = TerrainPreset.Clear;
  const { board } = mockPictured.mock.calls.at(-1)![0];
  expect(createEncounterGrid({ radius, terrain, board }).hexes).toEqual(
    createEncounterGrid({
      radius,
      recipe: value.recipe,
      deployRow: undefined,
    }).hexes,
  );

  fireEvent.click(screen.getByRole('button', { name: 'No Planet' }));
  await drawn();
  expect(value.place).toBeUndefined();
  expect(readSite(value).choices).toEqual({
    landform: 'valley',
    water: 'river',
  });
});

it('lets another planet decide the climate, and says what has no place', async () => {
  render(<Picker />);
  const climate = () =>
    readSite(
      value,
      climateFactsOf(value.place!.system, new Date(value.place!.date)),
    ).choices.climate;
  const follows = () => screen.queryByText('Climate now follows the planet.');
  await goTo('Tharkad');
  // Chosen after the planet, it stays, on another day too.
  pick('Climate', /^Frozen/);
  expect(follows()).toBeNull();
  fireEvent.change(screen.getByLabelText('Date'), {
    target: { value: '3050-05-20' },
  });
  expect(climate()).toBe('frozen');
  expect(follows()).toBeNull();

  await goTo('Hot Springs');
  expect(climate()).toBeUndefined();
  expect(follows()).toBeVisible();
  expect(value.recipe.site.landform).toBe('valley');
});

it('takes another day of the planet, and says why one cannot be', async () => {
  render(<Picker />);
  await goTo('Tharkad');
  const date = () => screen.getByLabelText('Date');
  fireEvent.change(date(), { target: { value: '3050-05-20' } });
  expect(value.place).toEqual({ system: 'tharkad', date: '3050-05-20' });
  fireEvent.change(date(), { target: { value: '3500-01-01' } });
  expect(value.place!.date).toBe('3050-05-20');
  expect(screen.getByRole('alert')).toHaveTextContent('2755 to 3152');
  fireEvent.blur(date());
  expect(date()).toHaveValue('3050-05-20');
});

it('says when the star map cannot be loaded, and tries again', async () => {
  mockLoaded = false;
  mockLoad.mockRejectedValueOnce(new Error('offline'));
  render(<Picker />);
  fireEvent.focus(planet());
  await drawn();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'The star map could not be loaded.',
  );
  // Everything without a planet still works.
  expect(list('Climate')).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
  await drawn();
  expect(screen.queryByRole('alert')).toBeNull();
  await goTo('Tharkad');
  expect(value.place!.system).toBe('tharkad');
});

it('draws a stored planet map at once and holds its choices until the facts are here', async () => {
  render(<Picker />);
  await goTo('Tharkad');
  const stored = { recipe: value.recipe, place: value.place };
  document.body.innerHTML = '';
  mockLoaded = false;
  let arrive = () => {};
  mockLoad.mockImplementation(
    () =>
      new Promise((done) => {
        arrive = () => void actualLoad().then(done);
      }),
  );
  render(<Picker first={stored} />);
  await drawn();
  expect(screen.getByRole('img', { name: 'Map preview' })).toBeVisible();
  expect(list('Climate')).toBeDisabled();
  expect(screen.getByLabelText('Map Number')).toBeDisabled();
  expect(value.recipe).toBe(stored.recipe);
  arrive();
  await drawn();
  expect(list('Climate')).toBeEnabled();
  expect(planet()).toHaveValue('Tharkad');
  expect(screen.getByLabelText('Woods')).toHaveDisplayValue('Usual');
  expect(value.recipe).toBe(stored.recipe);
});

it('drops the planet for a code of another place, and keeps it for its own', async () => {
  render(<Picker />);
  await goTo('Tharkad');
  const { place, recipe } = value;
  const useCode = async (code: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'More Map Actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Use Map Code' }));
    fireEvent.change(screen.getByLabelText('Map Code'), {
      target: { value: code },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use Code' }));
    await drawn();
  };
  await useCode(recipeText(recipe));
  expect(value.place).toEqual(place);
  await useCode(recipeText(FIRST));
  expect(value.place).toBeUndefined();
  expect(value.recipe).toEqual(FIRST);
});

it('keeps the last map when one cannot be made, and makes it on Try Again', async () => {
  render(<Picker />);
  await drawn();
  mockBroken = true;
  fireEvent.change(screen.getByLabelText('Map Number'), {
    target: { value: '5' },
  });
  await drawn();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Map 5 could not be drawn. The last map stays in view.',
  );
  expect(screen.getByRole('img', { name: 'Map preview' })).toBeVisible();
  mockBroken = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
  await drawn();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(value.recipe.seed).toBe(5);
});

it('marks the ramparts of the map in its picture', async () => {
  const works = { kind: 'ramparts', holder: 'south' } as const;
  render(<Picker first={{ recipe: { ...FIRST, works } }} />);
  await drawn();
  const { board } = mockPictured.mock.lastCall![0];
  expect(
    board.hexes.filter(({ features }: IHexTerrain) =>
      features.some(({ type }) => type === TerrainType.Rampart),
    ).length,
  ).toBeGreaterThan(1);
});
