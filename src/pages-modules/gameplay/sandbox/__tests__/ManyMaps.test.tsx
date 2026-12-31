import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import type { IMadeMap } from '@/lib/sandbox/makeMap';
import type {
  BattlefieldResult,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';

import { makeMap } from '@/lib/sandbox/makeMap';
import { readMapMark, saveMapMark } from '@/lib/sandbox/mapMarks';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import {
  TRIAL_SITES,
  trialSite,
} from '@/utils/gameplay/battlefield/trialSites';

import { ManyMaps } from '../ManyMaps';
import { MapReport } from '../MapReport';

/** One run that the sheet asked for. */
interface IRun {
  readonly seeds: readonly number[];
  readonly onMap: (map: IMadeMap) => void;
  stopped: boolean;
}
const mockRuns: IRun[] = [];
jest.mock('@/lib/sandbox/mapBatch', () => ({
  makeMaps: (
    _site: unknown,
    _radius: unknown,
    seeds: readonly number[],
    onMap: (map: unknown) => void,
  ) => {
    const run = { seeds, onMap, stopped: false };
    mockRuns.push(run as never);
    return () => {
      run.stopped = true;
    };
  },
}));
jest.mock('../useStartCheck', () => ({
  useStartCheck: () => ({ checking: false }),
}));

const site = trialSite('valley', 'river', { woods: 'usual', hills: 'usual' });
const recipe: IBattlefieldRecipe = {
  site,
  seed: 1,
  radius: 5,
  generatorVersion: GENERATOR_VERSION,
};
const real = makeMap(site, 5, 1);
const battlefield = (() => {
  if (!real.result.ok) throw new Error('the first map must be playable');
  return real.result.battlefield;
})();

/** The answer for a seed: the real ground, under that seed's recipe. */
function answer(seed: number, change: object = {}): IMadeMap {
  return {
    seed,
    ms: 40,
    result: {
      ok: true,
      battlefield: {
        ...battlefield,
        recipe: { ...recipe, seed },
        warnings: [],
        uneven: false,
        settlementDropped: false,
        ...change,
      },
    },
  };
}
const failed = (seed: number): IMadeMap => ({
  seed,
  ms: 40,
  result: {
    ok: false,
    recipe: { ...recipe, seed },
    faults: [{ guarantee: 'start_room', text: 'The north side has no room.' }],
  },
});
/** Four tenths less cover for the player: over the warning. */
const uncovered = {
  warnings: ['coverDifference'],
  figures: {
    ...battlefield.figures,
    coverDifference: 0.41,
    behind: { ...battlefield.figures.behind, coverDifference: 'south' },
  },
};

const onOpen = jest.fn();
const onChange = jest.fn();
const onFightOn = jest.fn();
function Sheet(props: {
  readonly recipe?: IBattlefieldRecipe;
  readonly fightReason?: string;
}) {
  return (
    <ManyMaps
      recipe={props.recipe ?? recipe}
      onChange={onChange}
      onOpen={onOpen}
      forces={{ player: [], opponent: [] }}
      fightReason={props.fightReason}
      onFightOn={onFightOn}
    />
  );
}

const run = () => mockRuns.at(-1)!;
/** Lets the sheet start its run. */
const start = () => act(() => jest.advanceTimersByTime(500));
const send = (...maps: IMadeMap[]) =>
  act(() => maps.forEach((map) => run().onMap(map)));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const tiles = () => screen.queryAllByTestId('map-tile');
const numbers = () =>
  tiles().map(
    (tile) => within(tile).getByTestId('map-tile-number').textContent,
  );
const tile = (seed: number) =>
  tiles().find(
    (one) =>
      within(one).getByTestId('map-tile-number').textContent === `Map ${seed}`,
  )!;
const all = () => run().seeds.map((seed) => answer(seed));

beforeEach(() => {
  jest.useFakeTimers();
  mockRuns.length = 0;
  localStorage.clear();
  onOpen.mockReset();
  onChange.mockReset();
  onFightOn.mockReset();
});
afterEach(() => {
  cleanup();
  delete TRIAL_SITES.plain;
  jest.useRealTimers();
});

it('asks for 24 maps from the map number and shows each as it comes', () => {
  render(<Sheet />);
  start();
  expect(run().seeds).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  expect(screen.getByText('0 of 24')).toBeInTheDocument();
  send(answer(1), answer(2));
  expect(screen.getByText('2 of 24')).toBeInTheDocument();
  expect(numbers()).toEqual(['Map 1', 'Map 2']);
  expect(screen.getByRole('img', { name: 'Map 1' })).toBeInTheDocument();
});

it('shows a failed map in its place with a reason, and the others go on', () => {
  render(<Sheet />);
  start();
  send(answer(1), failed(2), answer(3));
  expect(numbers()).toEqual(['Map 1', 'Map 2', 'Map 3']);
  expect(tile(2)).toHaveTextContent('No playable map');
  expect(tile(2)).toHaveTextContent('The north side has no room.');
  expect(screen.getByRole('img', { name: 'Map 3' })).toBeInTheDocument();
});

it('lists the worst first once all are made, and sums them up', () => {
  render(<Sheet />);
  start();
  send(
    ...all().map((map) =>
      map.seed === 20
        ? failed(20)
        : map.seed === 9
          ? answer(9, uncovered)
          : map,
    ),
  );
  expect(numbers().slice(0, 2)).toEqual(['Map 20', 'Map 9']);
  expect(
    screen.getByText('24 maps, 1 with warnings, 1 without a map, 40 ms each.'),
  ).toBeInTheDocument();
});

it('words a warning as the report of one map does', () => {
  const map = answer(1, uncovered);
  render(
    <MapReport result={map.result} onNewMap={jest.fn()} onRated={jest.fn()} />,
  );
  const said = screen.getByText(/less cover/).textContent!;
  expect(said).toBe('Your side has 41 points less cover. Limit 35 points.');
  cleanup();
  render(<Sheet />);
  start();
  send(map);
  expect(tile(1)).toHaveTextContent(said);
});

it('shows no map of an earlier choice, however late it answers', () => {
  const view = render(<Sheet />);
  start();
  const old = run();
  send(answer(1));
  view.rerender(
    <Sheet
      recipe={{
        ...recipe,
        site: { ...site, relief: 0.7 },
      }}
    />,
  );
  expect(tiles()).toHaveLength(0);
  expect(old.stopped).toBe(true);
  start();
  act(() => old.onMap(answer(2)));
  expect(tiles()).toHaveLength(0);
  send(answer(1));
  expect(numbers()).toEqual(['Map 1']);
});

it('ends the run when the sheet is left', () => {
  const view = render(<Sheet />);
  start();
  view.unmount();
  expect(run().stopped).toBe(true);
});

it('keeps what is there on Stop, and makes the following seeds on Next 24', () => {
  render(<Sheet />);
  start();
  send(answer(1), answer(2));
  fireEvent.click(button('Stop'));
  expect(run().stopped).toBe(true);
  expect(numbers()).toEqual(['Map 1', 'Map 2']);
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  fireEvent.click(button('Next 24'));
  start();
  expect(run().seeds[0]).toBe(25);
  expect(run().seeds).toHaveLength(24);
  expect(tiles()).toHaveLength(0);
});

it('takes a mark on a map, keeps it in this browser and counts it', () => {
  const view = render(<Sheet />);
  start();
  send(...all());
  fireEvent.click(button('Good, Map 3'));
  fireEvent.click(button('Bad, Map 4'));
  expect(button('Good, Map 3')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('1 good, 1 bad')).toBeInTheDocument();
  expect(readMapMark(recipeText({ ...recipe, seed: 3 }))?.mark).toBe('good');
  // Pressed again it is taken back.
  fireEvent.click(button('Bad, Map 4'));
  expect(readMapMark(recipeText({ ...recipe, seed: 4 }))).toBeUndefined();
  view.unmount();
  render(<Sheet />);
  start();
  send(...all());
  expect(button('Good, Map 3')).toHaveAttribute('aria-pressed', 'true');
});

it('keeps the note of a map whose rating it changes', () => {
  const code = recipeText({ ...recipe, seed: 1 });
  saveMapMark({ recipe: code, mark: 'good', note: 'wide ford' });
  render(<Sheet />);
  start();
  send(answer(1));
  fireEvent.click(button('Bad, Map 1'));
  expect(readMapMark(code)).toEqual({
    recipe: code,
    mark: 'bad',
    note: 'wide ford',
  });
});

it('copies one line for each marked map: recipe, mark, note', async () => {
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  saveMapMark({ recipe: 'mekmap1-a', mark: 'good', note: 'wide ford' });
  saveMapMark({ recipe: 'mekmap1-b', mark: 'bad' });
  render(<Sheet />);
  await act(async () => fireEvent.click(button('Copy All Marks')));
  expect(writeText).toHaveBeenCalledWith(
    'mekmap1-a\tgood\twide ford\nmekmap1-b\tbad\t',
  );
});

it('shows the lines to copy by hand where copying is not allowed', async () => {
  Object.assign(navigator, {
    clipboard: { writeText: jest.fn().mockRejectedValue(new Error('no')) },
  });
  saveMapMark({ recipe: 'mekmap1-a', mark: 'good' });
  render(<Sheet />);
  await act(async () => fireEvent.click(button('Copy All Marks')));
  expect(screen.getByRole('textbox', { name: 'All Marks' })).toHaveValue(
    'mekmap1-a\tgood\t',
  );
});

it('opens a pressed map with its recipe and the first seed of the sheet', () => {
  render(<Sheet />);
  start();
  send(...all());
  fireEvent.click(button('Open Map 7'));
  expect(onOpen).toHaveBeenCalledWith({ ...recipe, seed: 7 }, 1);
});

it('offers no Fight of its own on a tile', () => {
  render(<Sheet />);
  start();
  send(...all());
  expect(screen.queryByRole('button', { name: /Fight/ })).toBeNull();
});

/**
 * Marks maps of two landforms and opens the list of marked maps. This build
 * offers valleys alone, so a plain is offered for the test.
 */
function marked() {
  TRIAL_SITES.plain = { none: { ...site, landform: 'plain', water: 'none' } };
  const plain = {
    ...recipe,
    site: TRIAL_SITES.plain.none!,
  };
  const codes = [
    recipeText(plain),
    recipeText({ ...recipe, seed: 1 }),
    recipeText({ ...recipe, seed: 2 }),
  ];
  saveMapMark({ recipe: codes[0]!, mark: 'good' });
  saveMapMark({ recipe: codes[1]!, mark: 'good', note: 'wide ford' });
  saveMapMark({ recipe: codes[2]!, mark: 'bad' });
  saveMapMark({ recipe: 'mekmap1-unreadable', mark: 'good' });
  const view = render(<Sheet />);
  const list = screen.getByTestId('marked-maps');
  act(() => {
    (list as HTMLDetailsElement).open = true;
    fireEvent(list, new Event('toggle'));
  });
  return { view, list, codes };
}
const compared = () => screen.queryAllByTestId('compared-map');

it('totals Good and Bad for each landform', () => {
  const { list } = marked();
  expect(list).toHaveTextContent('Plain: 1 good, 0 bad');
  expect(list).toHaveTextContent('Valley: 1 good, 1 bad');
});

it('opens two marked maps side by side, the newest two first', () => {
  const { codes } = marked();
  expect(compared()).toHaveLength(2);
  expect(screen.getByLabelText('First Map')).toHaveValue(codes[2]);
  expect(screen.getByLabelText('Second Map')).toHaveValue(codes[1]);
  expect(compared()[1]).toHaveTextContent('Good: wide ford');
  fireEvent.change(screen.getByLabelText('Second Map'), {
    target: { value: codes[0] },
  });
  expect(compared()[1]).toHaveTextContent('Map 1, Plain, None, Radius 5');
  expect(compared()[0]).toHaveTextContent('Map 2, Valley, River, Radius 5');
});

it('fights on the compared map that was chosen', () => {
  marked();
  fireEvent.click(
    within(compared()[1]!).getByRole('button', { name: 'Fight on This Map' }),
  );
  expect(onFightOn).toHaveBeenCalledWith({ ...recipe, seed: 1 });
});

it('holds Fight on This Map while a side has no unit, and says why', () => {
  saveMapMark({ recipe: recipeText(recipe), mark: 'good' });
  render(<Sheet fightReason="Choose at least one unit for each side." />);
  const list = screen.getByTestId('marked-maps');
  act(() => {
    (list as HTMLDetailsElement).open = true;
    fireEvent(list, new Event('toggle'));
  });
  const fight = button('Fight on This Map');
  expect(fight).toBeDisabled();
  expect(fight).toHaveAccessibleDescription(
    'Choose at least one unit for each side.',
  );
});

it('totals the marks as they change in the sheet', () => {
  render(<Sheet />);
  start();
  send(answer(1));
  expect(screen.queryByTestId('marked-maps')).toBeNull();
  fireEvent.click(button('Good, Map 1'));
  expect(screen.getByTestId('marked-maps')).toHaveTextContent('Marked Maps');
});

// The type keeps the answers above of the generator's own shape.
const _typed: BattlefieldResult = real.result;
