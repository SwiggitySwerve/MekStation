import fs from 'fs';
import path from 'path';

import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { UnitContract } from '@/types/contracts';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { loadUnitDefinition } from '../loadUnitDefinition';
import {
  rows,
  definition,
  mapped,
  semantic,
  identity,
  inspected,
} from './infantrySave.test-helpers';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    getById: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  },
}));
it('saves a new infantry draft with no invented source', () => {
  const state = createDefaultInfantryState();
  const saved = serializeCustomSmallUnitState(state, identity(state));
  expect(saved.family).toBe('infantry');
  expect(
    semantic(mapped(UnitContract.parse(JSON.parse(JSON.stringify(saved))))),
  ).toEqual(semantic(state));
});

it('round trips every selected infantry design through the contract and native owners', () => {
  const selected = process.env.UL25I_ALL
    ? rows
    : rows
        .filter((_, i) => i % Math.max(1, Math.floor(rows.length / 8)) === 0)
        .slice(0, 8);
  const results = selected.map((row) => {
    try {
      const originalDefinition = definition(row);
      const original = mapped(originalDefinition);
      const saved = UnitContract.parse(
        JSON.parse(
          JSON.stringify(
            serializeCustomSmallUnitState(original, identity(original)),
          ),
        ),
      );
      expect(saved.family).toBe('infantry');
      const reopened = mapped(saved);
      expect(semantic(reopened)).toEqual(semantic(original));
      expect(reopened.librarySource).toEqual(originalDefinition);
      const before = inspected(original),
        after = inspected(reopened);
      expect(after).toEqual(before);
      return { id: row.id, result: 'pass', before, after };
    } catch (error) {
      return { id: row.id, result: 'fail', error: String(error) };
    }
  });
  expect(results.filter((r) => r.result === 'fail')).toEqual([]);
});

it('preserves native kit, custom armor, masks, prosthetics, movement and ordered field mounts', () => {
  for (const id of [
    'manei-domini-attack-squad-tau-zombie',
    'clan-field-gun-point-motorized-ac5-basic',
    'beast-infantry-aerial',
    'frogmen-blue-water-marine-response-teams-frogmen',
    'commando-battlefield-infiltration-units',
  ]) {
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error('Missing fixture: ' + id);
    const source = definition(row),
      state = mapped(source);
    const saved = serializeCustomSmallUnitState(state, identity(state));
    expect(
      mapped(UnitContract.parse(JSON.parse(JSON.stringify(saved))))
        .librarySource,
    ).toEqual(source);
  }
});

it('keeps a real family-less saved design on the BattleMech route', async () => {
  const root = 'public/data/units/battlemechs';
  const index = JSON.parse(fs.readFileSync(root + '/index.json', 'utf8')) as {
    units: { path: string }[];
  };
  const source = JSON.parse(
    fs.readFileSync(path.join(root, index.units[0].path), 'utf8'),
  );
  jest.mocked(customUnitApiService.getById).mockResolvedValue(source);
  expect(
    await loadUnitDefinition('battlemechs', 'legacy-mech', 'custom'),
  ).toMatchObject({ success: true, family: 'battlemechs' });
});
