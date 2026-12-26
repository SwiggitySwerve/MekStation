/**
 * The schema check and its command.
 */
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { JsonObject, JsonValue } from '../json';

import { Float } from '../json';
import { validate } from '../schema';
import {
  main,
  SHAPES,
  UNITS_DIR as UNITS,
  unitFiles,
  validateCatalog,
} from '../validate-catalog';
import { withFiles } from './helpers';

const FIXTURES = path.join(__dirname, '../../__tests__/fixtures/unit-index');

const stage = { year: -1, approximate: false };
const side = {
  prototype: stage,
  production: stage,
  common: stage,
  extinct: stage,
  reintroduced: stage,
};
const advancement = { IS: side, CLAN: side };
const factions = {
  prototype: [],
  production: [],
  extinct: [],
  reintroduced: [],
};
const fact = {
  techBase: 'ALL',
  staticTechLevel: 'STANDARD',
  advancement,
  factions,
};
const NATIVE = 'Native Type (Exact) / 1';

function check(document: JsonValue): string[] {
  return validate('technology_advancements', document);
}

function withPrototype(prototype: JsonValue | undefined): JsonObject {
  const IS = { ...side, prototype };
  return { ...fact, advancement: { ...advancement, IS } };
}

describe('Schema verdicts', () => {
  const accepted: readonly (readonly [string, JsonValue])[] = [
    ['known missing dates', fact],
    ['one side', { ...fact, techBase: 'IS' }],
    ['the other side', { ...fact, techBase: 'CLAN' }],
    ...['INTRO', 'ADVANCED', 'EXPERIMENTAL', 'UNOFFICIAL'].map(
      (level) => [level, { ...fact, staticTechLevel: level }] as const,
    ),
    ...Object.keys(side).flatMap((phase) =>
      Object.keys(advancement).map((base) => {
        const dated = { ...side, [phase]: { year: 1950, approximate: true } };
        return [
          `${base} ${phase} with a date`,
          { ...fact, advancement: { ...advancement, [base]: dated } },
        ] as const;
      }),
    ),
    [
      'a whole number with a decimal point',
      withPrototype({ ...stage, year: new Float(1950) }),
    ],
    [
      'different factions',
      { ...fact, factions: { ...factions, prototype: ['TH', 'CWF'] } },
    ],
  ];

  it.each(accepted)('accepts %s', (_name, value) => {
    expect(check({ [NATIVE]: value })).toStrictEqual([]);
    expect(check({ [NATIVE]: value, 'Another native': fact })).toStrictEqual(
      [],
    );
  });

  const rejected: readonly (readonly [string, JsonValue, string])[] = [
    [
      'the tech base BOTH',
      { ...fact, techBase: 'BOTH' },
      "techBase: 'BOTH' is not one of ['IS', 'CLAN', 'ALL']",
    ],
    [
      'an unknown field',
      { ...fact, legal: true },
      "Additional properties are not allowed ('legal' was unexpected)",
    ],
    [
      'an unknown side',
      { ...fact, advancement: { ...advancement, BOTH: side } },
      "('BOTH' was unexpected)",
    ],
    [
      'a missing side',
      { ...fact, advancement: { IS: side } },
      "'CLAN' is a required property",
    ],
    [
      'missing factions',
      { ...fact, factions: undefined },
      "'factions' is a required property",
    ],
    [
      'an unknown level',
      { ...fact, staticTechLevel: 'STANDARD_CLAN' },
      "'STANDARD_CLAN' is not one of",
    ],
    [
      'a missing phase',
      withPrototype(undefined),
      "'prototype' is a required property",
    ],
    [
      'a missing year',
      withPrototype({ approximate: false }),
      "'year' is a required property",
    ],
    [
      'a missing flag',
      withPrototype({ year: -1 }),
      "'approximate' is a required property",
    ],
    [
      'a stage with more',
      withPrototype({ ...stage, cached: 1950 }),
      "('cached' was unexpected)",
    ],
    [
      'a number for a flag',
      withPrototype({ ...stage, approximate: 1 }),
      "1 is not of type 'boolean'",
    ],
    [
      'the year -2',
      withPrototype({ ...stage, year: -2 }),
      '-2 is less than the minimum of -1',
    ],
    [
      'the year 1.5',
      withPrototype({ ...stage, year: new Float(1.5) }),
      "1.5 is not of type 'integer'",
    ],
    [
      'a year as text',
      withPrototype({ ...stage, year: '1950' }),
      "'1950' is not of type 'integer'",
    ],
    [
      'no year',
      withPrototype({ ...stage, year: null }),
      "None is not of type 'integer'",
    ],
    [
      'a flag for a year',
      withPrototype({ ...stage, year: true }),
      "True is not of type 'integer'",
    ],
    [
      'a repeated faction',
      { ...fact, factions: { ...factions, prototype: ['TH', 'TH'] } },
      "['TH', 'TH'] has non-unique elements",
    ],
    [
      'a faction in lower case',
      { ...fact, factions: { ...factions, prototype: ['clan'] } },
      "'clan' does not match",
    ],
    [
      'a common faction set',
      { ...fact, factions: { ...factions, common: [] } },
      "('common' was unexpected)",
    ],
    ['no facts', null, "None is not of type 'object'"],
  ];

  it.each(rejected)('rejects %s', (_name, value, message) => {
    const errors = check({ [NATIVE]: value });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(message);
  });

  it('rejects an empty document and an empty name', () => {
    expect(check({})).toHaveLength(1);
    expect(check({ '': fact })).toHaveLength(1);
  });

  it('accepts quirks by mount and rejects other values', () => {
    const unit = (weaponQuirks: JsonObject) =>
      validate('unit', { id: 'quirks', unitType: 'Vehicle', weaponQuirks });
    expect(unit({ 'LWG:0:Medium Laser': ['accurate'] })).toStrictEqual([]);
    expect(unit({ 'LWG:0:Medium Laser': 'accurate' })).not.toHaveLength(0);
  });

  describe('Tech sides of patchwork armor (MtfFile.java:483-525)', () => {
    const TYPES = { HEAD: 0, LEFT_ARM: 2, RIGHT_ARM: 2, LEFT_LEG: 2 };

    function errors(techBaseByLocation: JsonValue | undefined, extra = {}) {
      const armor = {
        type: 'PATCHWORK',
        allocation: { HEAD: 9, LEFT_ARM: 26, RIGHT_ARM: 26, LEFT_LEG: 34 },
        typeByLocation: TYPES,
        techBaseByLocation,
        ...extra,
      };
      return validate('unit', { id: 'patch', unitType: 'Vehicle', armor });
    }

    it('may be absent or name some or all locations', () => {
      expect(errors(undefined)).toStrictEqual([]);
      expect(errors({ HEAD: 'CLAN' })).toStrictEqual([]);
      const sides = Object.keys(TYPES).map((name) => [name, 'INNER_SPHERE']);
      expect(errors(Object.fromEntries(sides))).toStrictEqual([]);
    });

    it.each(['STANDARD', 'FERRO_FIBROUS', 'REACTIVE'])(
      'do not belong to %s armor',
      (type) => {
        const plain = { type, typeByLocation: undefined };
        expect(errors(undefined, plain)).toStrictEqual([]);
        expect(errors({ HEAD: 'CLAN' }, plain)).not.toHaveLength(0);
        expect(errors({}, plain)).not.toHaveLength(0);
      },
    );

    it('need an armor type for the same location', () => {
      const head = { typeByLocation: { HEAD: 0 } };
      expect(errors({ HEAD: 'CLAN' }, head)).toStrictEqual([]);
      expect(errors({ LEFT_LEG: 'CLAN' }, head)).not.toHaveLength(0);
      const none = { typeByLocation: undefined };
      expect(errors({ HEAD: 'CLAN' }, none)).not.toHaveLength(0);
    });

    it.each(['MIXED', 'Clan', 'clan', 'IS', '', 1, null])(
      'cannot be %j',
      (value) => {
        expect(errors({ HEAD: value })).not.toHaveLength(0);
      },
    );

    it.each(['FRONT', 'REAR', 'LEFT_TORSO_REAR', 'head'])(
      'cannot be given for %s',
      (location) => {
        expect(errors({ [location]: 'CLAN' })).not.toHaveLength(0);
      },
    );

    it('are not a list', () => {
      expect(errors(['CLAN'])).not.toHaveLength(0);
    });
  });
});

describe('Catalog check', () => {
  let output: string[] = [];

  beforeEach(() => {
    output = [];
    const collect = (text: string) => void output.push(text);
    jest.spyOn(console, 'log').mockImplementation(collect);
    jest.spyOn(console, 'error').mockImplementation(collect);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function run(folder: string): number {
    const report = path.join(folder, 'report.json');
    const units = path.join(folder, 'units');
    return main(['--shape', 'unit', '--units-dir', units, '--report', report]);
  }

  // The Static check "Validate full corpus" runs the command over every unit
  // file; a second sweep here took most of this file's time.
  it('passes the committed equipment files and one family of units', () => {
    const equipment = validateCatalog(
      SHAPES.filter((shape) => shape !== 'unit'),
    );
    expect(equipment).toMatchObject({ failures: 0, units: 0 });
    expect(equipment.items).toBeGreaterThan(equipment.files);
    const family = validateCatalog(['unit'], path.join(UNITS, 'protomechs'));
    expect(family.failures).toBe(0);
    expect(family.units).toBeGreaterThan(50);
  });

  it('checks every committed unit file when no folder is named', () => {
    const names = unitFiles(UNITS);
    expect(names.length).toBeGreaterThan(9000);
    expect(names.some((name) => path.basename(name) === 'index.json')).toBe(
      false,
    );
  });

  it('checks a scratch folder and skips its index', () => {
    withFiles({ 'units/vehicles/index.json': '{}' }, (folder) => {
      cpSync(FIXTURES, path.join(folder, 'units'), { recursive: true });
      expect(run(folder)).toBe(0);
      const report: unknown = JSON.parse(
        readFileSync(path.join(folder, 'report.json'), 'utf8'),
      );
      expect(report).toMatchObject({
        totals: { files: 9, items: 9, failures: 0 },
      });
    });
  });

  it('fails on a missing or empty folder', () => {
    withFiles({}, (folder) => {
      expect(run(folder)).toBe(1);
      expect(output.join('\n')).toContain('No unit files under');
    });
  });

  it('fails on an invalid unit and names it in the report', () => {
    withFiles({}, (folder) => {
      const units = path.join(folder, 'units');
      cpSync(FIXTURES, units, { recursive: true });
      const file = path.join(units, 'vehicles/Demolisher II Heavy Tank.json');
      const unit: { engine: { type: string } } = JSON.parse(
        readFileSync(file, 'utf8'),
      );
      unit.engine.type = 'NOT_AN_ENGINE';
      writeFileSync(file, JSON.stringify(unit));
      expect(run(folder)).toBe(1);
      const report = readFileSync(path.join(folder, 'report.json'), 'utf8');
      expect(report).toContain('"failures": 1');
      expect(report).toContain(
        `unit.engine.type: 'NOT_AN_ENGINE' is not one of`,
      );
    });
  });

  it.each([
    ['"calculationScope": "complete", "final": 12.0', 0],
    ['"calculationScope": "complete"', 1],
    ['"calculationScope": "defensive-only", "final": 12', 1],
    ['"calculationScope": "partial"', 1],
  ])('holds a unit saying %s to the BV scope rules', (fields, exitCode) => {
    withFiles(
      { 'units/x.json': `{"id": "x", "unitType": "DropShip", ${fields}}` },
      (folder) => {
        expect(run(folder)).toBe(exitCode);
        const report = readFileSync(path.join(folder, 'report.json'), 'utf8');
        expect(report.includes('unit.calculationScope: ')).toBe(exitCode === 1);
      },
    );
  });
});
