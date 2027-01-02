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
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { type IKeptSheet, ManyMaps } from '../ManyMaps';
import { MapReport } from '../MapReport';

/** One run that the sheet asked for. */
interface IRun {
  readonly recipes: readonly IBattlefieldRecipe[];
  readonly seeds: readonly number[];
  readonly onMap: (map: IMadeMap) => void;
  /** The units its maps are checked with. */
  readonly forces?: unknown;
  stopped: boolean;
}
const mockRuns: IRun[] = [];
jest.mock('@/lib/sandbox/mapBatch', () => ({
  makeMaps: (
    recipes: readonly IBattlefieldRecipe[],
    onMap: (map: unknown) => void,
    forces?: unknown,
  ) => {
    const run = {
      recipes,
      seeds: recipes.map(({ seed }) => seed),
      onMap,
      forces,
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
const unit = (unitId: string) => ({
  unitId,
  designation: unitId,
  tonnage: 50,
  bv: 1,
  pilot: null,
});
const BOTH = { player: [unit('a')], opponent: [unit('b')] };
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
  readonly forces?: typeof BOTH;
  readonly bar?: HTMLElement;
  readonly kept?: React.MutableRefObject<IKeptSheet | undefined>;
}) {
  return (
    <ManyMaps
      value={{ recipe: props.recipe ?? recipe, place: props.place }}
      planets={props.planets ?? NO_PLANET}
      onChange={onChange}
      onOpen={onOpen}
      forces={props.forces ?? { player: [], opponent: [] }}
      bar={props.bar}
      kept={props.kept}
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

const sum = () => screen.getByTestId('sheet-sum');
const failedRows = () =>
  within(screen.getByTestId('failed-maps'))
    .queryAllByRole('listitem')
    .map((row) => row.textContent);
const next = () => screen.getAllByRole('button', { name: 'Next 24' })[0]!;
/** Past the half second in which Next takes no press. */
const rest = () => act(() => jest.advanceTimersByTime(500));

it('asks for 24 maps from the map number and shows each as it comes', () => {
  render(<Sheet />);
  start();
  expect(run().seeds).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  expect(sum()).toHaveTextContent('0 of 24');
  send(answer(1), answer(2));
  expect(sum()).toHaveTextContent('2 of 24');
  expect(numbers()).toEqual(['Map 1', 'Map 2']);
  expect(button('Open Map 1')).toBeInTheDocument();
});

it('asks for the works of the recipe on each map', () => {
  const works = { kind: 'ramparts', holder: 'south' } as const;
  render(<Sheet recipe={{ ...recipe, radius: 8, works }} />);
  start();
  expect(run().recipes).toHaveLength(24);
  for (const asked of run().recipes) expect(asked.works).toEqual(works);
});

it('asks for maps of the whole size, and again when only the shape changes', () => {
  const view = render(<Sheet recipe={{ ...recipe, radius: 19 }} />);
  start();
  expect(run().recipes[1]).toEqual({ ...recipe, seed: 2, radius: 19 });
  view.rerender(<Sheet recipe={{ ...recipe, radius: 19, halfWidth: 11 }} />);
  start();
  expect(run().recipes[1]).toEqual({
    ...recipe,
    seed: 2,
    radius: 19,
    halfWidth: 11,
  });
});

it('shows each picture to the eye only: its button has the name', () => {
  render(<Sheet />);
  start();
  send(answer(1));
  expect(screen.queryByRole('img', { name: 'Map 1' })).toBeNull();
  expect(
    screen.getByRole('img', { name: 'Map 1', hidden: true }),
  ).toBeInTheDocument();
  expect(
    button('Open Map 1').querySelector('[data-icon-name="fullscreen"]'),
  ).not.toBeNull();
});

it('says once that it is making maps, then the sum, and not each map', () => {
  render(<Sheet />);
  start();
  const said = () =>
    screen
      .getAllByRole('status')
      .map((line) => line.textContent)
      .filter(Boolean);
  send(answer(1));
  expect(said()).toEqual(['Making 24 maps']);
  send(answer(2));
  expect(said()).toEqual(['Making 24 maps']);
  send(...all().slice(2));
  expect(said()).toEqual(['24 maps']);
});

it('puts a failed map in a folded list of one line each, and the others go on', () => {
  render(<Sheet />);
  start();
  send(answer(1), failed(2), answer(3));
  expect(numbers()).toEqual(['Map 1', 'Map 3']);
  const list = screen.getByTestId('failed-maps') as HTMLDetailsElement;
  expect(list).toHaveTextContent('1 without a playable map');
  // The number stands in its own column.
  expect(failedRows()).toEqual(['Map 2The north side has no room.']);
  expect(within(list).getByText('Map 2')).toBeInTheDocument();
  expect(list.open).toBe(false);
  expect(within(list).queryByRole('img', { hidden: true })).toBeNull();
  send(...all().slice(3));
  expect(list.open).toBe(false);
});

it('opens the list of failed maps by itself when every map failed', () => {
  render(<Sheet />);
  start();
  send(...run().seeds.map(failed));
  const list = screen.getByTestId('failed-maps') as HTMLDetailsElement;
  expect(list.open).toBe(true);
  expect(failedRows()).toHaveLength(24);
  expect(sum()).toHaveTextContent('24 maps, 24 without a playable map');
});

it('puts maps with warnings first once all are made, and the rest by number', () => {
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
  expect(numbers().slice(0, 4)).toEqual(['Map 9', 'Map 1', 'Map 2', 'Map 3']);
  expect(sum().textContent).toBe(
    '24 maps, 1 with warnings, 1 without a playable map',
  );
  expect(sum()).toHaveAttribute('title', '40 ms each');
  expect(screen.queryByRole('button', { name: 'Warnings First' })).toBeNull();
});

it('keeps the order of the numbers, and says nothing of worst, when no map warns', () => {
  render(<Sheet />);
  start();
  send(...all());
  expect(numbers()[0]).toBe('Map 1');
  expect(numbers()[23]).toBe('Map 24');
  expect(sum().textContent).toBe('24 maps');
  expect(screen.getByTestId('many-maps')).not.toHaveTextContent(/worst/i);
  expect(screen.queryByRole('button', { name: 'Warnings First' })).toBeNull();
});

const lastWarns = () =>
  all().map((map) => (map.seed === 24 ? answer(24, uncovered) : map));

it('keeps the order under a map marked while they were made, and offers the other', () => {
  render(<Sheet />);
  start();
  send(...lastWarns().slice(0, 3));
  fireEvent.click(button('Good, Map 2'));
  send(...lastWarns().slice(3));
  expect(numbers()[0]).toBe('Map 1');
  fireEvent.click(button('Warnings First'));
  expect(numbers().slice(0, 2)).toEqual(['Map 24', 'Map 1']);
  expect(button('Open Map 24')).toHaveFocus();
  expect(screen.queryByRole('button', { name: 'Warnings First' })).toBeNull();
});

it('keeps the order under the focus when the last map arrives', () => {
  render(<Sheet />);
  start();
  send(...lastWarns().slice(0, 3));
  button('Open Map 2').focus();
  send(...lastWarns().slice(3));
  expect(numbers()[0]).toBe('Map 1');
  expect(button('Warnings First')).toBeInTheDocument();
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
  expect(sum().textContent).toBe('2 maps');
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  rest();
  fireEvent.click(next());
  start();
  expect(run().seeds[0]).toBe(25);
  expect(run().seeds).toHaveLength(24);
  expect(tiles()).toHaveLength(0);
});

it('takes no press on Next for half a second after it stood where Stop did', () => {
  render(<Sheet />);
  start();
  send(answer(1));
  fireEvent.click(button('Stop'));
  const made = mockRuns.length;
  act(() => jest.advanceTimersByTime(400));
  fireEvent.click(next());
  start();
  expect(mockRuns).toHaveLength(made);
  fireEvent.click(next());
  start();
  expect(mockRuns).toHaveLength(made + 1);
});

it('takes no press on Next just after the last map arrived', () => {
  render(<Sheet />);
  start();
  send(...all());
  const made = mockRuns.length;
  fireEvent.click(next());
  start();
  expect(mockRuns).toHaveLength(made);
});

it('sums one map and none', () => {
  render(<Sheet />);
  start();
  send(answer(1));
  fireEvent.click(button('Stop'));
  expect(sum().textContent).toBe('1 map');
  rest();
  fireEvent.click(next());
  start();
  fireEvent.click(button('Stop'));
  expect(sum().textContent).toBe('No maps made.');
});

it('puts the count, Stop and Next 24 in the bar of a phone', () => {
  const bar = document.body.appendChild(document.createElement('div'));
  render(<Sheet bar={bar} />);
  start();
  send(answer(1), answer(2));
  expect(bar).toHaveTextContent('2 of 24');
  expect(within(bar).getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  // The progress stands once: the line over the sheet leaves a phone.
  expect(sum()).toHaveClass('max-md:hidden');
  send(...all().slice(2));
  // Once finished the line says how many, and the bar only the marks.
  expect(sum()).not.toHaveClass('max-md:hidden');
  expect(bar).toHaveTextContent(/^Next 24$/);
  fireEvent.click(button('Good, Map 1'));
  fireEvent.click(button('Bad, Map 2'));
  expect(bar).toHaveTextContent(/^1 good, 1 badNext 24$/);
  expect(
    within(bar).getByRole('button', { name: 'Next 24' }),
  ).toBeInTheDocument();
  cleanup();
  bar.remove();
});

it('offers Next 24 above the sheet and again under its last row', () => {
  render(<Sheet />);
  start();
  send(...all());
  const [above, below] = screen.getAllByRole('button', { name: 'Next 24' });
  const last = tiles().at(-1)!;
  expect(above!.compareDocumentPosition(tiles()[0]!)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(last.compareDocumentPosition(below!)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});

it('moves the focus from the lower Next 24 to the button over the sheet', () => {
  render(<Sheet />);
  start();
  send(...all());
  rest();
  const below = screen.getAllByRole('button', { name: 'Next 24' })[1]!;
  below.focus();
  fireEvent.click(below);
  expect(button('Stop')).toHaveFocus();
});

it('keeps the height of the old sheet while the next one is made', () => {
  render(<Sheet />);
  start();
  send(...all());
  rest();
  const list = tiles()[0]!.parentElement!;
  Object.defineProperty(list, 'offsetHeight', { value: 900 });
  fireEvent.click(next());
  start();
  expect(list.style.minHeight).toBe('900px');
  send(...all());
  expect(list.style.minHeight).toBe('');
});

it('asks for the maps checked with the units of both sides, else without', () => {
  const view = render(<Sheet forces={BOTH} />);
  start();
  expect(run().forces).toEqual(BOTH);
  view.rerender(<Sheet forces={{ ...BOTH, opponent: [] }} />);
  start();
  expect(run().forces).toBeUndefined();
  view.rerender(<Sheet forces={{ ...BOTH, opponent: [unit('c')] }} />);
  start();
  expect(run().forces).toEqual({ ...BOTH, opponent: [unit('c')] });
});

it('warns of units that start lower, as the report of one map does', () => {
  const opening = {
    heightGap: 3,
    lower: 'south' as const,
    seen: 0,
    pairs: 1,
  };
  const map = { ...answer(2), opening };
  render(
    <MapReport
      result={map.result}
      opening={opening}
      onNewMap={jest.fn()}
      onRated={jest.fn()}
    />,
  );
  const said = screen.getByText(/units start/).textContent!;
  cleanup();
  render(<Sheet forces={BOTH} />);
  start();
  send(...all().map((one) => (one.seed === 2 ? map : one)));
  expect(tile(2)).toHaveTextContent(said);
  expect(numbers()[0]).toBe('Map 2');
  expect(sum().textContent).toBe('24 maps, 1 with warnings');
});

it('keeps a finished sheet for the way back, with the focus on the opened map', () => {
  const kept: React.MutableRefObject<IKeptSheet | undefined> = {
    current: undefined,
  };
  const view = render(<Sheet kept={kept} />);
  start();
  send(...all());
  fireEvent.click(button('Open Map 21'));
  view.unmount();
  const made = mockRuns.length;
  render(<Sheet kept={kept} />);
  start();
  expect(mockRuns).toHaveLength(made);
  expect(tiles()).toHaveLength(24);
  expect(button('Open Map 21')).toHaveFocus();
});

it('makes the maps again for another choice than the kept one', () => {
  const kept: React.MutableRefObject<IKeptSheet | undefined> = {
    current: undefined,
  };
  const view = render(<Sheet kept={kept} />);
  start();
  send(...all());
  view.unmount();
  render(<Sheet kept={kept} recipe={{ ...recipe, seed: 7 }} />);
  start();
  expect(tiles()).toHaveLength(0);
  expect(run().seeds[0]).toBe(7);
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
  // No count of none.
  expect(screen.getByText('1 good')).toBeInTheDocument();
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
  saveMapMark({ recipe: recipeText(recipe), mark: 'good', note: 'wide ford' });
  saveMapMark({ recipe: 'mekmap1-b', mark: 'bad' });
  render(<Sheet />);
  const list = openMarked();
  // It stands with the marked maps, not over the sheet.
  expect(list).toContainElement(button('Copy All Marks'));
  await act(async () => fireEvent.click(button('Copy All Marks')));
  expect(writeText).toHaveBeenCalledWith(
    `${recipeText(recipe)}\tgood\twide ford\nmekmap1-b\tbad\t`,
  );
  expect(list).toHaveTextContent('Copied');
});

it('shows the lines to copy by hand where copying is not allowed', async () => {
  Object.assign(navigator, {
    clipboard: { writeText: jest.fn().mockRejectedValue(new Error('no')) },
  });
  saveMapMark({ recipe: recipeText(recipe), mark: 'good' });
  render(<Sheet />);
  openMarked();
  await act(async () => fireEvent.click(button('Copy All Marks')));
  expect(screen.getByRole('textbox', { name: 'All Marks' })).toHaveValue(
    `${recipeText(recipe)}\tgood\t`,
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
  expect(list).toHaveTextContent(/Hills: 1 bad/);
  expect(list).toHaveTextContent(/Plain: 1 good(?!,)/);
  expect(list).toHaveTextContent('Valley: 1 good, 1 bad');
});

it('names a marked long or wide map by its shape', () => {
  for (const shape of ['long', 'wide'] as const)
    saveMapMark({
      recipe: recipeText({ ...recipe, ...RECTANGLE_SIZES[shape] }),
      mark: 'good',
    });
  render(<Sheet />);
  openMarked();
  const [first, second] = compared();
  expect(
    within(first!).getByRole('img', { hidden: false }),
  ).toHaveAccessibleName('Map 1, Valley, River, Wide');
  expect(
    within(second!).getByRole('img', { hidden: false }),
  ).toHaveAccessibleName('Map 1, Valley, River, Long');
});

it.each([
  [
    'Canyon, River',
    trialSite('canyon', 'river', { woods: 'usual', hills: 'usual' }),
    { canyonRuns: 'across', canyonFloor: 'wide' },
    'Across, Wide Floor',
  ],
  [
    'Mountain Climb, None',
    { ...recipe.site, landform: 'mountain_climb', water: 'none' },
    { high: 'south', climbHeight: 'low', climbRoad: 'off' },
    'Your Side Top, Low Height, No Road',
  ],
] as const)(
  'names what is not usual of a marked %s',
  (name, site, asked, told) => {
    for (const unusual of [{}, asked])
      saveMapMark({
        recipe: recipeText({
          ...recipe,
          ...RECTANGLE_SIZES.long,
          site: { ...site, ...unusual },
        }),
        mark: 'good',
      });
    render(<Sheet />);
    openMarked();
    expect(
      compared().map((map) =>
        within(map)
          .getByRole('img', { hidden: false })
          .getAttribute('aria-label'),
      ),
    ).toEqual([`Map 1, ${name}, Long, ${told}`, `Map 1, ${name}, Long`]);
  },
);

it('opens two marked maps side by side, the newest two first', () => {
  const { codes } = marked();
  expect(compared()).toHaveLength(2);
  expect(screen.getByLabelText('First Map')).toHaveValue(codes[2]);
  expect(screen.getByLabelText('Second Map')).toHaveValue(codes[1]);
  expect(compared()[1]).toHaveTextContent('Good: wide ford');
  fireEvent.change(screen.getByLabelText('Second Map'), {
    target: { value: codes[0] },
  });
  const picture = (side: number) =>
    within(compared()[side]!).getByRole('img', { hidden: false });
  expect(picture(1)).toHaveAccessibleName('Map 1, Plain, None, Radius 5');
  expect(picture(0)).toHaveAccessibleName('Map 2, Valley, River, Radius 5');
  // The name stands once, in the choice over the picture.
  expect(compared()[1]).not.toHaveTextContent('Map 1, Plain');
});

it('shows each compared mark with the icon of the sheet', () => {
  marked();
  const icon = (side: number, name: string) =>
    compared()[side]!.querySelector(`[data-icon-name="${name}"]`);
  expect(icon(0, 'thumb-down')).not.toBeNull();
  expect(icon(1, 'thumb-up')).not.toBeNull();
});

it('marks both start rows on the compared pictures, not on the small ones', () => {
  marked();
  const [first] = compared();
  for (const side of ['player', 'opponent'])
    expect(
      within(first!).getByTestId(`start-outline-${side}`).children.length,
    ).toBeGreaterThan(0);
  expect(screen.queryAllByTestId('start-outline-player')).toHaveLength(2);
});

it('sets Copy All Marks on the line of the totals', () => {
  const { list } = marked();
  const line = within(list)
    .getByText('Valley: 1 good, 1 bad')
    .closest('ul')!.parentElement!;
  expect(line).toHaveClass('flex');
  expect(line).toContainElement(button('Copy All Marks'));
});

it.each([
  ['ramparts', 'Ramparts'],
  ['ramparts_and_trenches', 'Ramparts and Trenches'],
] as const)(
  'tells a marked map with %s from the same one without',
  (kind, label) => {
    const works = { kind, holder: 'south' } as const;
    const larger = { ...recipe, radius: 8 } as const;
    for (const made of [larger, { ...larger, works }])
      saveMapMark({ recipe: recipeText(made), mark: 'good' });
    render(<Sheet />);
    openMarked();
    const name = 'Map 1, Valley, River, Radius 8';
    for (const [side, said] of [`${name}, ${label}`, name].entries())
      expect(within(compared()[side]!).getByRole('img')).toHaveAccessibleName(
        said,
      );
  },
);

it('fights on the compared map that was chosen', () => {
  marked();
  fireEvent.click(
    within(compared()[1]!).getByRole('button', { name: 'Fight on This Map' }),
  );
  expect(onFightOn).toHaveBeenCalledWith({ ...recipe, seed: 1 });
});

it('sets Fight on This Map right under the mark, over any warning', () => {
  marked();
  for (const map of compared()) {
    const mark = within(map)
      .getByText(/^(Good|Bad)/)
      .closest('p')!;
    expect(mark.nextElementSibling).toContainElement(
      within(map).getByRole('button', { name: 'Fight on This Map' }),
    );
  }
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
