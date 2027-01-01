import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import React from 'react';

import type { IMapBattles } from '@/lib/sandbox/mapBattles';
import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';

import { MapBattles } from '../MapBattles';

/** One request that is under way. */
interface IAsked {
  readonly recipe: IBattlefieldRecipe;
  readonly battles: number;
  readonly options: {
    seed: number;
    signal: AbortSignal;
    onProgress: (done: number) => void;
    playRuns: unknown;
  };
  readonly answer: (result: IMapBattles) => void;
  readonly fail: (error: Error) => void;
}
const mockAsked: IAsked[] = [];
jest.mock('@/lib/sandbox/mapBattles', () => ({
  fightMap: (
    recipe: unknown,
    _forces: unknown,
    battles: number,
    options: unknown,
  ) =>
    new Promise((answer, fail) => {
      mockAsked.push({ recipe, battles, options, answer, fail } as never);
    }),
}));
jest.mock('@/lib/encounters/playRunsInWorker', () => ({
  playRunsInWorker: 'in the worker',
}));

const recipe: IBattlefieldRecipe = {
  site: trialSite('valley', 'river', { woods: 'usual', hills: 'usual' }),
  seed: 7,
  radius: 8,
  generatorVersion: GENERATOR_VERSION,
};
const unit = (unitId: string) => ({
  unitId,
  designation: unitId,
  tonnage: 50,
  bv: 1,
  pilot: null,
});
const forces = { player: [unit('a')], opponent: [unit('b')] };
const result = (battles: number): IMapBattles => ({
  recipe: 'mekmap1-a',
  battles,
  southWins: battles,
  northWins: 0,
  draws: 0,
  stopped: 0,
  medianTurns: 9,
  yourWins: battles,
  enemyWins: 0,
});

const view = (props: Partial<React.ComponentProps<typeof MapBattles>> = {}) => (
  <MapBattles recipe={recipe} forces={forces} {...props} />
);
const start = async () => {
  fireEvent.click(
    screen.getByRole('button', { name: 'Test With Computer Battles' }),
  );
  await act(async () => {});
};
const asked = () => mockAsked.at(-1)!;
const said = () => screen.queryByTestId('map-battles-result');

beforeEach(() => {
  mockAsked.length = 0;
});
afterEach(cleanup);

it('fights 100 battles in the worker, from the map number', async () => {
  render(view());
  await start();
  expect(asked()).toMatchObject({ battles: 100, recipe });
  expect(asked().options).toMatchObject({ seed: 7, playRuns: 'in the worker' });
  expect(screen.getByText('0 of 100')).toBeInTheDocument();
  act(() => asked().options.onProgress(37));
  expect(screen.getByText('37 of 100')).toBeInTheDocument();
  await act(async () => asked().answer(result(100)));
  expect(said()).toHaveTextContent('South won 100, north 0, 0 drawn.');
  expect(said()).toHaveTextContent('Your units won 100, enemy units 0.');
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
});

it('names the ends of a long map by where they lie', async () => {
  render(view({ recipe: { ...recipe, radius: 19, halfWidth: 11 } }));
  await start();
  await act(async () => asked().answer(result(100)));
  expect(said()).toHaveTextContent('West won 100, east 0, 0 drawn.');
  expect(said()).toHaveTextContent('West may have the better end');
});

it('fights 400 where that is chosen', async () => {
  render(view());
  fireEvent.change(screen.getByLabelText('Battles'), {
    target: { value: '400' },
  });
  await start();
  expect(asked().battles).toBe(400);
});

it('keeps what was fought on Stop', async () => {
  render(view());
  await start();
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  expect(asked().options.signal.aborted).toBe(true);
  await act(async () => asked().answer(result(12)));
  expect(said()).toHaveTextContent('Stopped after 12 of 100 battles.');
  expect(said()).toHaveTextContent('South won 12');
});

it.each([
  ['the map', { recipe: { ...recipe, seed: 8 } }],
  ['a force', { forces: { ...forces, opponent: [unit('c')] } }],
  ['the crippled units rule', { forces: { ...forces, finishCrippled: false } }],
])('drops the run and its result when %s changes', async (_, change) => {
  const shown = render(view());
  await start();
  const old = asked();
  shown.rerender(view(change));
  expect(old.options.signal.aborted).toBe(true);
  await act(async () => old.answer(result(100)));
  expect(said()).toBeNull();
  // Going back does not bring it back.
  shown.rerender(view());
  expect(said()).toBeNull();
});

it('drops the result when the number of battles changes', async () => {
  render(view());
  await start();
  await act(async () => asked().answer(result(100)));
  fireEvent.change(screen.getByLabelText('Battles'), {
    target: { value: '400' },
  });
  expect(said()).toBeNull();
});

it('ends the run when the page is left', async () => {
  const shown = render(view());
  await start();
  shown.unmount();
  expect(asked().options.signal.aborted).toBe(true);
});

it('is off while a battle cannot be opened', () => {
  render(view({ reason: 'Choose at least one unit for each side.' }));
  expect(
    screen.getByRole('button', { name: 'Test With Computer Battles' }),
  ).toBeDisabled();
});

it('says why no battle could be fought', async () => {
  render(view());
  await start();
  await act(async () => asked().fail(new Error("Couldn't load a.")));
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load a.");
});

it('shows a short name on a phone and keeps the full one as its name', () => {
  render(view());
  const button = screen.getByRole('button', {
    name: 'Test With Computer Battles',
  });
  expect(button.querySelector('.md\\:hidden')).toHaveTextContent(
    'Test Battles',
  );
});
