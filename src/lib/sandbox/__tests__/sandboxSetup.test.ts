import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { TerrainPreset } from '@/types/encounter';

import { readSandboxSetup, saveSandboxSetup } from '../sandboxSetup';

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

afterEach(() => {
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

it('neither throws nor reads when the storage is full or refuses', () => {
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  expect(() => saveSandboxSetup(setup)).not.toThrow();
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('refused', 'SecurityError');
  });
  expect(readSandboxSetup()).toBeNull();
});
