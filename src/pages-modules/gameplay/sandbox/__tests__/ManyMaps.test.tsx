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

import type { IPlanets } from '@/components/gameplay/mapPicker/usePlanets';
import type { IMadeMap } from '@/lib/sandbox/makeMap';
import type {
  BattlefieldResult,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';
import type { IMapPlace } from '@/types/battlefield/MapChoice';

import { makeMap } from '@/lib/sandbox/makeMap';
import { readMapMark, saveMapMark } from '@/lib/sandbox/mapMarks';
import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';

import { ManyMaps } from '../ManyMaps';
import { MapReport } from '../MapReport';

/** One run that the sheet asked for. */
interface IRun {
  readonly recipes: readonly IBattlefieldRecipe[];
  readonly seeds: readonly number[];
  readonly onMap: (map: IMadeMap) => void;
  stopped: boolean;
}
const mockRuns: IRun[] = [];
jest.mock('@/lib/sandbox/mapBatch', () => ({
  makeMaps: (
    recipes: readonly IBattlefieldRecipe[],
    onMap: (map: unknown) => void,
  ) => {
    const run = {
      recipes,
      seeds: recipes.map(({ seed }) => seed),
      onMap,
      stopped: false,
    };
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
const real = makeMap(recipe);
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
        worksDropped: false,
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
/** No planet is chosen or asked for. */
const NO_PLANET: IPlanets = {
  state: 'closed',
  open: jest.fn(),
  retry: jest.fn(),
  systems: [],
  factsOf: jest.fn(),
  placeOf: () => undefined,
};
function Sheet(props: {
  readonly recipe?: IBattlefieldRecipe;
  readonly place?: IMapPlace;
  readonly planets?: IPlanets;
  readonly fightReason?: string;
}) {
  return (
    <ManyMaps
      value={{ recipe: props.recipe ?? recipe, place: props.place }}
      planets={props.planets ?? NO_PLANET}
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

it('asks for the works of the recipe on each map', () => {
  const works = { kind: 'ramparts', holder: 'south' } as const;
  render(<Sheet recipe={{ ...recipe, radius: 8, works }} />);
  start();
  expect(run().recipes).toHaveLength(24);
  for (const asked of run().recipes) expect(asked.works).toEqual(works);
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
    screen.getByText(
      '24 maps, worst first. 1 with warnings, 1 without a map, 40 ms each.',
    ),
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
  expect(screen.getByTestId('sheet-sum')).toHaveTextContent(
    '2 maps, worst first. 0 with warnings, 0 without a map, 40 ms each.',
  );
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  fireEvent.click(button('Next 24'));
  start();
  expect(run().seeds[0]).toBe(25);
  expect(run().seeds).toHaveLength(24);
  expect(tiles()).toHaveLength(0);
});

it('claims no order for one map or none', () => {
  render(<Sheet />);
  start();
  send(answer(1));
  fireEvent.click(button('Stop'));
  expect(screen.getByTestId('sheet-sum').textContent).toBe(
    '1 map. 0 with warnings, 0 without a map, 40 ms each.',
  );
  fireEvent.click(button('Next 24'));
  start();
  fireEvent.click(button('Stop'));
  expect(screen.getByTestId('sheet-sum').textContent).toBe('No maps made.');
});

it('draws a tile with no words for each hex, and leaves it undrawn out of view', () => {
  render(<Sheet />);
  start();
  send(answer(1));
  const picture = within(tile(1)).getByTestId('deployment-zone-svg-container');
  expect(picture.querySelector('title')).toBeNull();
  expect(picture.querySelector('[data-testid^="hex-"]')).toBeNull();
  // One shape for each fill colour holds every hex of that colour.
  const shapes = Array.from(picture.querySelectorAll('svg > path'));
  const fills = shapes.map((shape) => shape.getAttribute('fill'));
  expect(new Set(fills).size).toBe(fills.length);
  const drawn = shapes.map((shape) => shape.getAttribute('d')).join('');
  expect(drawn.match(/M/g)).toHaveLength(battlefield.hexes.length);
  expect(picture.querySelectorAll('svg > polygon')).toHaveLength(0);
  expect(picture).toHaveClass('[content-visibility:auto]');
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
  expect(onOpen).toHaveBeenCalledWith({ recipe: { ...recipe, seed: 7 } }, 1);
});

it('offers no Fight of its own on a tile', () => {
  render(<Sheet />);
  start();
  send(...all());
  expect(screen.queryByRole('button', { name: /Fight/ })).toBeNull();
});

const openMarked = () => {
  const list = screen.getByTestId('marked-maps');
  act(() => {
    (list as HTMLDetailsElement).open = true;
    fireEvent(list, new Event('toggle'));
  });
  return list;
};
/** Marks maps of three landforms and opens the list of marked maps. */
function marked() {
  const of = (landform: 'plain' | 'hills') =>
    recipeText({
      ...recipe,
      site: trialSite(landform, 'none', { woods: 'usual', hills: 'usual' }),
    });
  const codes = [
    of('plain'),
    recipeText({ ...recipe, seed: 1 }),
    recipeText({ ...recipe, seed: 2 }),
  ];
  saveMapMark({ recipe: of('hills'), mark: 'bad' });
  saveMapMark({ recipe: codes[0]!, mark: 'good' });
  saveMapMark({ recipe: codes[1]!, mark: 'good', note: 'wide ford' });
  saveMapMark({ recipe: codes[2]!, mark: 'bad' });
  saveMapMark({ recipe: 'mekmap1-unreadable', mark: 'good' });
  const view = render(<Sheet />);
  return { view, list: openMarked(), codes };
}
const compared = () => screen.queryAllByTestId('compared-map');

it('totals Good and Bad for each landform', () => {
  const { list } = marked();
  expect(list).toHaveTextContent('Hills: 0 good, 1 bad');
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

it('tells a marked map with ramparts from the same one without', () => {
  const works = { kind: 'ramparts', holder: 'south' } as const;
  const larger = { ...recipe, radius: 8 } as const;
  for (const made of [larger, { ...larger, works }])
    saveMapMark({ recipe: recipeText(made), mark: 'good' });
  render(<Sheet />);
  openMarked();
  const [first, second] = screen
    .getAllByText(/^Map \d+, [^:]+, Radius \d+/, {
      selector: '[data-testid="compared-map"] *',
    })
    .map(({ textContent }) => textContent);
  expect(first).toBe(`${second}, Ramparts`);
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

/** Marks the maps of these seeds on the sheet and opens the comparison. */
function markedOnSheet(...seeds: number[]) {
  render(<Sheet />);
  start();
  send(...all());
  seeds.forEach((seed) => fireEvent.click(button(`Good, Map ${seed}`)));
  openMarked();
}
const code = (seed: number) => recipeText({ ...recipe, seed });
const sides = () =>
  ['First Map', 'Second Map'].map(
    (name) =>
      (screen.queryByLabelText(name) as HTMLSelectElement | null)?.value,
  );

it('follows in the open comparison a mark changed on the sheet', () => {
  markedOnSheet(1, 2);
  expect(sides()).toEqual([code(2), code(1)]);
  fireEvent.click(button('Bad, Map 1'));
  // The maps keep their places.
  expect(sides()).toEqual([code(2), code(1)]);
  expect(compared()[1]).toHaveTextContent('Bad');
  expect(compared()[1]).not.toHaveTextContent('Good');
});

it('drops from the open comparison a map whose mark is taken back', () => {
  markedOnSheet(1, 2, 3);
  fireEvent.change(screen.getByLabelText('First Map'), {
    target: { value: code(1) },
  });
  fireEvent.change(screen.getByLabelText('Second Map'), {
    target: { value: code(3) },
  });
  expect(sides()).toEqual([code(1), code(3)]);
  fireEvent.click(button('Good, Map 1'));
  // Never the same map on both sides.
  expect(sides()).toEqual([code(2), code(3)]);
  fireEvent.click(button('Good, Map 2'));
  expect(sides()).toEqual([code(3), undefined]);
  expect(compared()).toHaveLength(1);
});

// The type keeps the answers above of the generator's own shape.
const _typed: BattlefieldResult = real.result;

it('gives every number a site of its own, on a planet once its facts are here', () => {
  const facts = {
    id: 'hot-springs',
    celsius: 45,
    water: 60,
    life: 'mammals',
    kind: 'terrestrial',
  } as const;
  const place = { system: 'hot-springs', date: '3025-01-01' };
  const there: IBattlefieldRecipe = {
    ...recipe,
    site: siteProfile(facts, 1, {}, 5),
  };
  const view = render(
    <Sheet
      recipe={there}
      place={place}
      planets={{ ...NO_PLANET, state: 'loading' }}
    />,
  );
  const runs = mockRuns.length;
  start();
  expect(mockRuns).toHaveLength(runs);
  const sum = screen.getByTestId('sheet-sum');
  expect(sum).toHaveTextContent('Waiting for the star map');
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  view.rerender(
    <Sheet
      recipe={there}
      place={place}
      planets={{ ...NO_PLANET, state: 'failed' }}
    />,
  );
  start();
  expect(mockRuns).toHaveLength(runs);
  expect(sum).toHaveTextContent('No maps without the star map.');
  expect(screen.queryByRole('button', { name: 'Next 24' })).toBeNull();
  view.rerender(
    <Sheet
      recipe={there}
      place={place}
      planets={{ ...NO_PLANET, state: 'ready', facts }}
    />,
  );
  start();
  expect(run().recipes).toEqual(
    Array.from({ length: 24 }, (_, at) => ({
      ...recipe,
      seed: at + 1,
      site: siteProfile(facts, at + 1, {}, 5),
    })),
  );
});
