import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { TerrainPreset } from '@/types/encounter';
import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';

import {
  FIRST_RECIPE,
  forgetHeldSandboxSetup,
  readSandboxDraft,
  readSandboxSetup,
  sandboxMapChosen,
  savedMapIsUnread,
  saveSandboxSetup,
} from '../sandboxSetup';

const KEY = 'mekstation.sandbox.setup';
const pick = {
  unitId: 'atlas-as7-d',
  designation: 'Atlas AS7-D',
  tonnage: 100,
  bv: 1897,
  pilot: null,
};
const setup: ISandboxSetup = {
  version: 1,
  player: [pick],
  opponent: [pick],
  map: { kind: 'preset', terrain: TerrainPreset.LightWoods, radius: 8 },
  seed: 5,
};

/** What a reload, or another tab, does: nothing is held in memory. */
const reload = forgetHeldSandboxSetup;
const full = () =>
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });

afterEach(() => {
  reload();
  jest.restoreAllMocks();
  localStorage.clear();
});

it('gives back a stored setup as it was', () => {
  saveSandboxSetup(setup);
  expect(readSandboxSetup()).toEqual(setup);
});

it('reads nothing where nothing is stored', () => {
  expect(readSandboxSetup()).toBeNull();
});

it.each([
  ['broken JSON', '{"version":1'],
  ['an unknown field', JSON.stringify({ ...setup, extra: true })],
])('reads %s as nothing', (_, text) => {
  localStorage.setItem(KEY, text);
  expect(readSandboxSetup()).toBeNull();
});

it('neither throws nor reads when the storage refuses', () => {
  full();
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('refused', 'SecurityError');
  });
  expect(readSandboxSetup()).toBeNull();
  expect(() => saveSandboxSetup(setup)).not.toThrow();
});

it('gives the newest setup when the storage is full, until a reload', () => {
  saveSandboxSetup(setup);
  full();
  saveSandboxSetup({ ...setup, seed: 9 });
  expect(readSandboxSetup()?.seed).toBe(9);
  reload();
  expect(readSandboxSetup()?.seed).toBe(5);
});

it("keeps this tab's setup when another tab stores its own", () => {
  saveSandboxSetup(setup);
  localStorage.setItem(KEY, JSON.stringify({ ...setup, seed: 9 }));
  expect(readSandboxSetup()?.seed).toBe(5);
  reload();
  expect(readSandboxSetup()?.seed).toBe(9);
});

it("keeps a tab's setup that it only read, too", () => {
  localStorage.setItem(KEY, JSON.stringify(setup));
  readSandboxSetup();
  localStorage.setItem(KEY, JSON.stringify({ ...setup, seed: 9 }));
  expect(readSandboxSetup()?.seed).toBe(5);
});

it('keeps a setup with an empty side, which is no battle yet', () => {
  saveSandboxSetup({ ...setup, opponent: [] });
  reload();
  expect(readSandboxDraft()).toEqual({ ...setup, opponent: [] });
  expect(readSandboxSetup()).toBeNull();
});

const USUAL = { woods: 'usual', hills: 'usual' } as const;

/** A stored setup whose generated map this version cannot draw. */
const withMap = (change: object) => {
  const site = trialSite('valley', 'river', USUAL);
  const recipe = { ...FIRST_RECIPE, site, seed: 9, radius: 12 };
  return {
    ...setup,
    map: { kind: 'generated', recipe: { ...recipe, ...change } },
  };
};
const siteOf = () => withMap({}).map.recipe.site;

const LONG = { radius: 19, halfWidth: 11 };
const WIDE = { radius: 10, halfWidth: 20 };
const MOUNTAIN = {
  ...trialSite('mountain_side', 'none', USUAL),
  mountainOn: 'left',
} as const;

it('keeps a canyon with its direction, floor and levels over a reload', () => {
  const unusual = { canyonRuns: 'across', canyonFloor: 'wide' } as const;
  const site = { ...trialSite('canyon', 'river', USUAL), ...unusual };
  const { map } = withMap({ ...LONG, site });
  const stored = {
    ...setup,
    map: { ...map, levels: { ...USUAL, ...unusual } },
  };
  localStorage.setItem(KEY, JSON.stringify(stored));
  expect(readSandboxDraft()).toEqual(stored);
});

it.each([
  ['another version', { generatorVersion: 0 }],
  ['a site not offered', { site: { ...siteOf(), water: 'lake' } }],
  ['a size not offered', { radius: 19 }],
  ['a rectangle not offered', { radius: 10, halfWidth: 11 }],
  [
    'mountains on a wide board',
    { ...WIDE, site: trialSite('mountains', 'river', USUAL) },
  ],
  [
    'a canyon on a hexagon that runs across',
    {
      site: { ...trialSite('canyon', 'river', USUAL), canyonRuns: 'across' },
    },
  ],
  ['a mountain side on a hexagon', { site: MOUNTAIN }],
  [
    'ramparts where none can be laid',
    { radius: 5, works: { kind: 'ramparts', holder: 'south' } },
  ],
  [
    'ramparts on a long map',
    { ...LONG, works: { kind: 'ramparts', holder: 'south' } },
  ],
  [
    'islands too small to draw',
    { site: trialSite('islands', 'sea', USUAL), radius: 5 },
  ],
])('makes no battle of %s until a map is chosen', (_what, change) => {
  const stored = withMap(change);
  localStorage.setItem(KEY, JSON.stringify(stored));

  // The setup page shows the first map, and the units.
  const shown = {
    ...setup,
    map: { kind: 'generated', recipe: FIRST_RECIPE },
  };
  expect(readSandboxDraft()).toEqual(shown);
  expect(savedMapIsUnread()).toBe(true);
  expect(readSandboxSetup()).toBeNull();

  // Another unit, or a changed reset, chooses no map.
  saveSandboxSetup({ ...readSandboxDraft()!, seed: 6 });
  expect(readSandboxSetup()).toBeNull();
  reload();
  expect(readSandboxDraft()).toEqual({ ...shown, seed: 6 });
  expect(readSandboxSetup()).toBeNull();
  expect(JSON.parse(localStorage.getItem(KEY)!).map).toEqual(stored.map);

  sandboxMapChosen();
  saveSandboxSetup({ ...setup, seed: 7 });
  expect(savedMapIsUnread()).toBe(false);
  reload();
  expect(readSandboxSetup()).toEqual({ ...setup, seed: 7 });
});

it.each([
  ['a hexagon', {}],
  ['a long river valley', LONG],
  [
    'hills on a long board',
    { ...LONG, site: trialSite('hills', 'none', USUAL) },
  ],
  ['a wide mountain side with its flank', { ...WIDE, site: MOUNTAIN }],
])('gives back %s as it was stored', (_what, change) => {
  const stored = withMap(change);
  localStorage.setItem(KEY, JSON.stringify(stored));
  expect(readSandboxSetup()).toEqual(stored);
  expect(savedMapIsUnread()).toBe(false);
});

it.each([
  ['flank', { mountainOn: 'right' }],
  ['climb', { high: 'south', climbHeight: 'low', climbRoad: 'off' }],
])('gives back the %s kept beside a map of another landform', (_what, kept) => {
  const stored = withMap({});
  const levels = { ...USUAL, ...kept };
  const map = { ...stored.map, levels };
  localStorage.setItem(KEY, JSON.stringify({ ...stored, map }));
  expect(readSandboxSetup()?.map).toEqual(map);
});

it('reads nothing where more than the map is wrong', () => {
  const broken = { ...withMap({ generatorVersion: 0 }), seed: -1 };
  localStorage.setItem(KEY, JSON.stringify(broken));
  expect(readSandboxDraft()).toBeNull();
  expect(savedMapIsUnread()).toBe(false);
});

it('gives back the resets, and opens a setup stored without any', () => {
  saveSandboxSetup(setup);
  reload();
  expect(readSandboxSetup()?.resets).toBeUndefined();
  const resets = {
    unitLost: 'restart',
    eachTurn: { damage: true, heat: false, ammo: true },
  } as const;
  saveSandboxSetup({ ...setup, resets });
  reload();
  expect(readSandboxSetup()?.resets).toEqual(resets);
});

it('keeps the planet of a generated map beside its recipe', () => {
  const there = {
    ...setup,
    map: {
      kind: 'generated' as const,
      recipe: FIRST_RECIPE,
      place: { system: 'tharkad', date: '3025-01-01' },
    },
  };
  saveSandboxSetup(there);
  reload();
  expect(readSandboxSetup()).toEqual(there);
});

it('opens a map stored before the planets with the hexes it had', () => {
  const recipe = {
    ...FIRST_RECIPE,
    site: trialSite('hills', 'lake', { woods: 'more', hills: 'less' }),
  };
  saveSandboxSetup({ ...setup, map: { kind: 'generated', recipe } });
  reload();
  expect(readSandboxSetup()!.map).toEqual({ kind: 'generated', recipe });
});

it('keeps ramparts asked for where the map can have none', () => {
  const works = { kind: 'ramparts', holder: 'south' } as const;
  const tiny: ISandboxSetup = {
    ...setup,
    map: { kind: 'generated', recipe: { ...FIRST_RECIPE, radius: 5 }, works },
  };
  saveSandboxSetup(tiny);
  reload();
  expect(readSandboxSetup()).toEqual(tiny);
});
