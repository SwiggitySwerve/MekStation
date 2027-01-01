import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { TerrainPreset } from '@/types/encounter';
import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';

import {
  FIRST_RECIPE,
  forgetHeldSandboxSetup,
  readSandboxDraft,
  readSandboxSetup,
  savedMapWasReplaced,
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

/** A stored setup whose generated map this version cannot draw. */
const withMap = (change: object) => {
  const site = trialSite('valley', 'river', {
    woods: 'usual',
    hills: 'usual',
  });
  const recipe = { ...FIRST_RECIPE, site, seed: 9, radius: 12 };
  return {
    ...setup,
    map: { kind: 'generated', recipe: { ...recipe, ...change } },
  };
};
const siteOf = () => withMap({}).map.recipe.site;

it.each([
  ['another version', { generatorVersion: 0 }],
  ['a site not offered', { site: { ...siteOf(), water: 'lake' } }],
  [
    'ramparts where none can be laid',
    { radius: 5, works: { kind: 'ramparts', holder: 'south' } },
  ],
])('keeps all but the map of %s', (_what, change) => {
  localStorage.setItem(KEY, JSON.stringify(withMap(change)));

  expect(readSandboxSetup()).toEqual({
    ...setup,
    map: { kind: 'generated', recipe: FIRST_RECIPE },
  });
  expect(savedMapWasReplaced()).toBe(true);
  saveSandboxSetup(setup);
  expect(savedMapWasReplaced()).toBe(false);
});

it('reads nothing where more than the map is wrong', () => {
  const broken = { ...withMap({ generatorVersion: 0 }), seed: -1 };
  localStorage.setItem(KEY, JSON.stringify(broken));
  expect(readSandboxDraft()).toBeNull();
  expect(savedMapWasReplaced()).toBe(false);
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
