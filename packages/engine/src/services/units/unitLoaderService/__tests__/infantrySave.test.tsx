import { createHash } from 'crypto';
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
  if (process.env.UL25I_REPORT)
    fs.writeFileSync(
      process.env.UL25I_REPORT + '/infantry.json',
      JSON.stringify(results, null, 2),
    );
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
const oracleFile = process.env.UL25I_ORACLE;
(oracleFile ? it : it.skip)(
  'joins all committed infantry to the UL-16b oracle and retains its validity',
  () => {
    const oracle = (
      fs
        .readFileSync(oracleFile!, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)) as {
        path: string;
        sha256: string;
        concreteFamily: string;
        construction: { valid: boolean; diagnostics: string };
        battleValue: { total: number };
      }[]
    ).filter((r) => r.concreteFamily === 'ConvInfantry');
    expect(oracle).toHaveLength(1820);
    const byPath = new Map(oracle.map((row) => [row.path, row]));
    const joins = fs
      .readFileSync(process.env.UL25I_JOIN!, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line)) as { id: string; sourcePath: string }[];
    const byId = new Map(joins.map((row) => [row.id, row.sourcePath]));
    const results = rows.map((row) => {
      try {
        const sourcePath = byId.get(row.id),
          reference = sourcePath ? byPath.get(sourcePath) : undefined;
        if (!reference) throw new Error('Missing UL-16b source');
        const content = fs
          .readFileSync(path.join(process.env.UL25I_PIN!, sourcePath!), 'utf8')
          .replace(/\r\n/g, '\n');
        expect(createHash('sha256').update(content).digest('hex')).toBe(
          reference.sha256,
        );
        const original = mapped(definition(row)),
          saved = UnitContract.parse(
            JSON.parse(
              JSON.stringify(
                serializeCustomSmallUnitState(original, identity(original)),
              ),
            ),
          ),
          reopened = mapped(saved);
        const before = inspected(original),
          after = inspected(reopened);
        expect(after).toEqual(before);
        expect(after.validity.isValid).toBe(reference.construction.valid);
        return {
          id: row.id,
          path: sourcePath,
          result: 'pass',
          javaValid: reference.construction.valid,
          appValid: after.validity.isValid,
          javaBV: reference.battleValue.total,
          javaDiagnostics: reference.construction.diagnostics,
          before,
          after,
        };
      } catch (error) {
        return { id: row.id, result: 'fail', error: String(error) };
      }
    });
    fs.writeFileSync(
      process.env.UL25I_REPORT! + '/oracle-join.json',
      JSON.stringify(
        {
          oracle: oracleFile,
          sha256: createHash('sha256')
            .update(fs.readFileSync(oracleFile!))
            .digest('hex'),
          results,
        },
        null,
        2,
      ),
    );
    expect(results.filter((r) => r.result === 'fail')).toEqual([]);
  },
);
