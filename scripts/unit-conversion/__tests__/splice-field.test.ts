/** The splice into the committed BattleMechs, and what it left there. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { spliceCatalog, spliceField } from '../splice-field';
import fixtures from './fixtures/battlemechs.pinned.json';
import { mtfUnit, withFiles } from './helpers';

const UNITS = path.resolve(__dirname, '../../../public/data/units/battlemechs');

const unit = (level: string) =>
  `{\n  "id": "a",\n  "rulesLevel": "${level}",\n  "tonnage": 35.0,\n  "fluff": {\n    "rulesLevel": "x"\n  }\n}\n`;
const index = (level: string) =>
  `{\n  "units": [\n    {\n      "id": "a",\n      "rulesLevel": "${level}",\n      "path": "old/a.json"\n    }\n  ]\n}\n`;

describe('spliceField', () => {
  it('changes the top-level field and keeps every other byte', () => {
    expect(spliceField(unit('ADVANCED'), '  ', 'rulesLevel', 'STANDARD')).toBe(
      unit('STANDARD'),
    );
  });

  it('refuses a missing field and a value that is not text', () => {
    expect(() => spliceField(unit('A'), '  ', 'level', 'B')).toThrow(
      'Not exactly one level',
    );
    expect(() => spliceField(unit('A'), '  ', 'tonnage', 'B')).toThrow(
      'More than tonnage would change',
    );
  });
});

describe('spliceCatalog', () => {
  it('corrects the file and its index row, and is done after one run', () => {
    const fresh = new Map([['index.json', index('STANDARD')]]);
    const run = (level: string) =>
      withFiles(
        { 'old/a.json': unit(level), 'index.json': index(level) },
        (folder) => spliceCatalog(folder, fresh, 'rulesLevel'),
      );
    const { files, counts } = run('ADVANCED');
    expect(Object.fromEntries(files)).toStrictEqual({
      'old/a.json': unit('STANDARD'),
      'index.json': index('STANDARD'),
    });
    expect(Object.fromEntries(counts)).toStrictEqual({
      'ADVANCED -> STANDARD': 1,
    });
    expect(run('STANDARD').files.size).toBe(0);
  });

  it('refuses a converted unit that would move or change its id', () => {
    const moved = index('STANDARD').replace('old/', 'new/');
    withFiles(
      { 'old/a.json': unit('ADVANCED'), 'index.json': index('ADVANCED') },
      (folder) =>
        expect(() =>
          spliceCatalog(folder, new Map([['index.json', moved]]), 'rulesLevel'),
        ).toThrow('old/a.json has no converted unit with its id'),
    );
  });
});

describe('the committed BattleMechs', () => {
  const { units }: { units: readonly Record<string, string>[] } = JSON.parse(
    readFileSync(path.join(UNITS, 'index.json'), 'utf8'),
  );

  it('have the rules level of their source, whatever their folder is called', () => {
    const compared = fixtures.flatMap((fixture) => {
      const { chassis, model, rulesLevel } = mtfUnit(fixture.mtf.split('\n'));
      const row = units.find(
        (item) => item.chassis === chassis && item.model === model,
      );
      return row ? [[row.id, row.rulesLevel, row.id, rulesLevel]] : [];
    });
    expect(compared.length).toBeGreaterThan(5);
    for (const [id, committed, same, converted] of compared)
      expect([id, committed]).toStrictEqual([same, converted]);
  });

  it('record the full head ejection system exactly where the source does', () => {
    const recorded = units.filter(
      (row) =>
        JSON.parse(readFileSync(path.join(UNITS, row.path ?? ''), 'utf8'))
          .fullHeadEjection === true,
    );
    // mm-data names the system in 101 files; the Stinger STG-5R is one.
    expect(recorded).toHaveLength(101);
    const stinger = mtfUnit([
      'chassis:Stinger',
      'model:STG-5R',
      'ejection:Full Head Ejection System',
    ]);
    expect(stinger.fullHeadEjection).toBe(true);
    expect(recorded.map((row) => row.id)).toContain(stinger.id);
  });

  it('are all where the index says', () => {
    expect(
      units.filter((row) => !existsSync(path.join(UNITS, row.path ?? ''))),
    ).toStrictEqual([]);
  });
});
