import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import type { IMadeMap } from '../makeMap';

import { makeMaps } from '../mapBatch';
import { loadSheetForce, makeSheetMap } from '../sheetMap';

const mockForce = { units: [], designs: [] };
const FORCE = mockForce;
jest.mock('../sheetMap', () => ({
  loadSheetForce: jest.fn(async () => mockForce),
  makeSheetMap: jest.fn((recipe) => ({
    seed: recipe.seed,
    result: {},
    ms: 1,
  })),
}));

const site = trialSite('valley', 'river', { woods: 'usual', hills: 'usual' });
const SEEDS = [5, 6, 7];
const RECIPES = SEEDS.map((seed) => ({
  site,
  seed,
  radius: 5 as const,
  generatorVersion: GENERATOR_VERSION,
}));
const { long: LONG } = RECTANGLE_SIZES;
const direct = SEEDS.map((seed) =>
  generateBattlefield({ site, seed, radius: 5 }),
);

/** Lets every waiting turn of the page run. */
const settle = async () => {
  for (let turn = 0; turn < 10; turn++) await jest.advanceTimersByTimeAsync(1);
};

type Posted = (message: { data: unknown }) => void;

/** A worker that runs the real worker file when the test says so. */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: Posted | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = false;
  request: unknown;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(request: unknown) {
    this.request = request;
  }
  terminate() {
    this.terminated = true;
  }
  run() {
    const scope = globalThis as unknown as {
      onmessage: Posted;
      postMessage: (answer: unknown) => void;
    };
    const { onmessage, postMessage } = scope;
    scope.postMessage = (answer) =>
      // A copy, as a worker's message is.
      this.onmessage?.({ data: JSON.parse(JSON.stringify(answer)) });
    jest.isolateModules(() => {
      require('../mapBatch.worker');
    });
    scope.onmessage({ data: this.request });
    scope.onmessage = onmessage;
    scope.postMessage = postMessage;
  }
}

const results = (maps: readonly IMadeMap[]) => maps.map((map) => map.result);

beforeEach(() => {
  jest.useFakeTimers();
  FakeWorker.all = [];
});
afterEach(() => {
  jest.useRealTimers();
  Reflect.deleteProperty(globalThis, 'Worker');
});

it('makes the maps of the page, one for each seed in order, without a worker', async () => {
  const got: IMadeMap[] = [];
  makeMaps(RECIPES, (map) => got.push(map));
  // Nothing is made before the page has had a turn.
  expect(got).toHaveLength(0);
  await settle();
  expect(got.map((map) => map.seed)).toEqual(SEEDS);
  expect(results(got)).toEqual(direct);
  expect(got.every((map) => map.ms >= 0)).toBe(true);
});

it('hands the page one turn between two maps without a worker', async () => {
  const got: IMadeMap[] = [];
  makeMaps(RECIPES, (map) => got.push(map));
  await jest.advanceTimersByTimeAsync(0);
  expect(got.length).toBeLessThan(SEEDS.length);
});

it('makes the same maps in a worker and ends it after the last', () => {
  Object.assign(globalThis, { Worker: FakeWorker });
  const got: IMadeMap[] = [];
  makeMaps(RECIPES, (map) => got.push(map));
  const [worker] = FakeWorker.all;
  expect(got).toHaveLength(0);
  worker!.run();
  expect(results(got)).toEqual(direct);
  expect(worker!.terminated).toBe(true);
});

it('goes on in the page when the worker cannot be used, without a map twice', async () => {
  Object.assign(globalThis, { Worker: FakeWorker });
  const got: IMadeMap[] = [];
  makeMaps(RECIPES, (map) => got.push(map));
  const [worker] = FakeWorker.all;
  worker!.onmessage!({
    data: { seed: 5, result: direct[0], ms: 1 },
  });
  worker!.onerror!();
  await settle();
  expect(got.map((map) => map.seed)).toEqual(SEEDS);
  expect(worker!.terminated).toBe(true);
});

it.each(['page', 'worker'])('makes long maps on the %s', async (where) => {
  if (where === 'worker') Object.assign(globalThis, { Worker: FakeWorker });
  const got: IMadeMap[] = [];
  makeMaps([{ ...RECIPES[0]!, ...LONG }], (map) => got.push(map));
  if (where === 'worker') FakeWorker.all[0]!.run();
  else await settle();
  expect(results(got)).toEqual([
    generateBattlefield({ site, seed: 5, ...LONG }),
  ]);
  const [made] = results(got);
  expect(made?.ok && made.battlefield.hexes).toHaveLength(877);
});

it('ends the worker on stop and tells nothing after it', async () => {
  Object.assign(globalThis, { Worker: FakeWorker });
  const onMap = jest.fn();
  const stop = makeMaps(RECIPES, onMap);
  const [worker] = FakeWorker.all;
  const late = worker!.onmessage!;
  stop();
  expect(worker!.terminated).toBe(true);
  late({ data: { seed: 5, result: direct[0], ms: 1 } });
  await settle();
  expect(onMap).not.toHaveBeenCalled();
});

it('makes no more maps in the page after stop', async () => {
  const onMap = jest.fn();
  const stop = makeMaps(RECIPES, onMap);
  await jest.advanceTimersByTimeAsync(0);
  stop();
  const made = onMap.mock.calls.length;
  await settle();
  expect(onMap).toHaveBeenCalledTimes(made);
});

it('answers a map that throws with a failed one, and goes on', async () => {
  const got: IMadeMap[] = [];
  // A site the generator cannot read throws.
  const unread = { ...site, groundCover: null } as never;
  makeMaps(
    RECIPES.slice(0, 2).map((recipe) => ({ ...recipe, site: unread })),
    (map) => got.push(map),
  );
  await settle();
  expect(got.map((map) => map.result.ok)).toEqual([false, false]);
});

it('makes the maps with the works asked for', async () => {
  const got: IMadeMap[] = [];
  const works = { kind: 'ramparts', holder: 'south' } as const;
  const recipe = { ...RECIPES[0]!, radius: 8 as const, works };
  makeMaps([recipe], (map) => got.push(map));
  await settle();
  expect(results(got)).toEqual([
    generateBattlefield({ site, seed: 5, radius: 8, works }),
  ]);
});

describe('with units', () => {
  const forces = { player: [], opponent: [] };
  const checkedWith = () => jest.mocked(makeSheetMap).mock.calls;
  beforeEach(() => jest.mocked(makeSheetMap).mockClear());

  it('reads the start of each map, with the units loaded once', async () => {
    const got: IMadeMap[] = [];
    makeMaps(RECIPES, (map) => got.push(map), forces);
    await settle();
    expect(got.map((map) => map.seed)).toEqual(SEEDS);
    expect(checkedWith().map((call) => call[1])).toEqual([FORCE, FORCE, FORCE]);
    expect(loadSheetForce).toHaveBeenCalledWith(forces);
  });

  it('starts nothing for a sheet stopped while its units load', async () => {
    Object.assign(globalThis, { Worker: FakeWorker });
    const onMap = jest.fn();
    makeMaps(RECIPES, onMap, forces)();
    await settle();
    expect(FakeWorker.all).toHaveLength(0);
    expect(onMap).not.toHaveBeenCalled();
  });

  it('makes the maps unchecked when the worker cannot load the engine', async () => {
    const scope = globalThis as unknown as {
      onmessage: Posted;
      postMessage: (answer: IMadeMap) => void;
    };
    const { onmessage, postMessage } = scope;
    const got: IMadeMap[] = [];
    scope.postMessage = (answer) => got.push(answer);
    jest.resetModules();
    jest.doMock('../sheetMap', () => {
      throw new Error('no engine');
    });
    require('../mapBatch.worker');
    scope.onmessage({
      data: { recipes: RECIPES, force: FORCE },
    });
    await settle();
    scope.onmessage = onmessage;
    scope.postMessage = postMessage;
    expect(results(got)).toEqual(direct);
  });
});
