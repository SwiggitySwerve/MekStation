/**
 * Index, manifest, reports and the convert command.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import type { Family, Unit } from '../catalog';

import fixtures from '../../__tests__/fixtures/protomechs.pinned.json';
import {
  NON_UNIT_FILES,
  blkFamily,
  buildIndex,
  duplicateIds,
  fixtureFiles,
} from '../catalog';
import { isInside, main } from '../convert';
import { protomech, protomechFamily } from '../families/protomech';
import { Float, isJsonArray, jsonEntries, parseJson, writeJson } from '../json';
import { listFiles } from '../source';
import {
  STRICT_FOLDERS,
  converterInputs,
  exportStrict,
} from '../strict-export';
import { setBlock, withFiles } from './helpers';

const REPO = path.resolve(__dirname, '../../..');
const UNITS = path.join(REPO, 'public/data/units');
const FIXTURES = path.join(REPO, 'scripts/__tests__/fixtures/unit-index');
const TIME = '2026-10-31T00:00:00';

const [centaur] = fixtures;
if (!centaur) throw new Error('No ProtoMech fixture');
const CENTAUR = centaur.blk;

/** Reads a unit file; the four text fields are what `Unit` promises. */
function readUnit(file: string): Unit {
  const value = parseJson(readFileSync(file, 'utf8'));
  const fields = Object.fromEntries(jsonEntries(value) ?? []);
  const { id, chassis, model, unitType } = fields;
  return {
    ...fields,
    id: String(id),
    chassis: String(chassis),
    model: String(model),
    unitType: String(unitType),
  };
}

function indexFolder(folder: string, generatedAt = TIME) {
  const fixed = fixtureFiles(path.basename(folder));
  const units = listFiles(folder, ['.json'])
    .filter((name) => !NON_UNIT_FILES.has(path.basename(name)))
    .filter((name) => !fixed.includes(name))
    .map((name) => [name, readUnit(path.join(folder, name))] as const);
  return buildIndex(units, generatedAt);
}

function rowsOf(index: ReturnType<typeof buildIndex>) {
  if (!isJsonArray(index.units)) throw new Error('The index has no units');
  return index.units.map((row) => Object.fromEntries(jsonEntries(row) ?? []));
}

function unit(fields: Partial<Unit>): Unit {
  return {
    id: 'a',
    chassis: 'A',
    model: 'B',
    unitType: 'Vehicle',
    tonnage: 5,
    techBase: 'CLAN',
    year: 3000,
    rulesLevel: 'STANDARD',
    ...fields,
  };
}

function rowOf(fields: Partial<Unit>) {
  const [row] = rowsOf(buildIndex([['a.json', unit(fields)]], TIME));
  if (!row) throw new Error('The index is empty');
  return row;
}

const COLUMNS = [
  'id',
  'chassis',
  'model',
  'unitType',
  'tonnage',
  'techBase',
  'year',
  'role',
  'rulesLevel',
  'path',
];

describe('Family index', () => {
  it('has the shape of the BattleMech index plus the unit type', () => {
    const mechs: { units: readonly object[] } = JSON.parse(
      readFileSync(path.join(UNITS, 'battlemechs/index.json'), 'utf8'),
    );
    const index = indexFolder(path.join(FIXTURES, 'vehicles'));
    expect(Object.keys(index)).toStrictEqual(Object.keys(mechs));
    expect(Object.keys(mechs.units[0] ?? {})).toStrictEqual(
      COLUMNS.filter((column) => column !== 'unitType'),
    );
    const support = [...COLUMNS];
    support.splice(4, 0, 'motionType');
    for (const row of rowsOf(index))
      expect(Object.keys(row)).toStrictEqual(
        row.unitType === 'Support Vehicle' ? support : COLUMNS,
      );
  });

  it('copies its values from the unit files, sorted by name', () => {
    const index = indexFolder(path.join(FIXTURES, 'vehicles'));
    expect(index.totalUnits).toBe(5);
    expect(rowsOf(index)[0]).toStrictEqual({
      id: 'boreas-cavalry-hovercraft-prime',
      chassis: 'Boreas Cavalry Hovercraft',
      model: '(Prime)',
      unitType: 'Support Vehicle',
      motionType: 'Hover',
      tonnage: new Float(0.75),
      techBase: 'INNER_SPHERE',
      year: 3015,
      // The source says <role>None</role>.
      role: 'None',
      rulesLevel: 'STANDARD',
      path: 'Boreas Cavalry Hovercraft (Prime).json',
    });
    expect(rowsOf(index).map((row) => row.id)).toStrictEqual([
      'boreas-cavalry-hovercraft-prime',
      'demolisher-ii-heavy-tank',
      'ferret-light-scout-vtol',
      'tamerlane-strike-sled-flamer',
      'tamerlane-strike-sled-rl',
    ]);
  });

  it.each([
    ['Aerospace', 'subType'],
    ['Conventional Fighter', 'subType'],
    ['Small Craft', 'subType'],
    ['Support Vehicle', 'motionType'],
    ['BattleArmor', 'weightClass'],
    ['Battle Armor', 'weightClass'],
  ])('adds one field for %s: %s', (unitType, field) => {
    const extras = { subType: 'S', motionType: 'M', weightClass: 'W' };
    const row = rowOf({ unitType, ...extras });
    expect(Object.keys(row)[4]).toBe(field);
    expect(Object.keys(row)).toHaveLength(COLUMNS.length + 1);
    expect(() => rowOf({ unitType })).toThrow(`a.json has no ${field}`);
  });

  it.each(['Vehicle', 'Infantry', 'ProtoMech'])('adds none for %s', (type) => {
    const extras = { subType: 'S', motionType: 'M', weightClass: 'W' };
    const row = rowOf({ unitType: type, ...extras });
    expect(Object.keys(row)).toStrictEqual(COLUMNS);
  });

  it('writes no role as empty text and only infantry without a weight as 0', () => {
    expect(rowOf({}).role).toBe('');
    const infantry = { unitType: 'Infantry', tonnage: undefined };
    expect(rowOf(infantry).tonnage).toBe(0);
    expect(rowOf({ ...infantry, tonnage: 2 }).tonnage).toBe(2);
    expect(() => rowOf({ tonnage: undefined })).toThrow('has no tonnage');
  });

  it.each([
    ['vehicles', 1444],
    ['aerospace', 620],
    ['capital', 394],
    ['battlearmor', 1188],
    ['infantry', 1820],
    ['protomechs', 86],
  ])('is fresh for the committed %s', (family, count) => {
    const folder = path.join(UNITS, family);
    const text = readFileSync(path.join(folder, 'index.json'), 'utf8');
    const { generatedAt }: { generatedAt: string } = JSON.parse(text);
    const index = indexFolder(folder, generatedAt);
    expect(index.totalUnits).toBe(count);
    expect(`${writeJson(index, { indent: 2 })}\n`).toBe(`${text.trimEnd()}\n`);
  });

  it('lies where git tracks new unit files, and only there', () => {
    const ignored = (file: string) =>
      spawnSync('git', ['check-ignore', '-q', '--no-index', file], {
        cwd: REPO,
      }).status;
    for (const family of ['vehicles', 'aerospace', 'capital'])
      for (const file of ['index.json', 'sub/Unit X.json'])
        expect([file, ignored(`public/data/units/${family}/${file}`)]).toEqual([
          file,
          1,
        ]);
    for (const file of [
      'units/other/index.json',
      'units/battlearmor/x.json',
      'units/infantry/x.json',
      'units/battlemechs/new.json',
      'units/index.json',
      'scratch.json',
      'equipment/official/weapons/x.json',
    ])
      expect([file, ignored(`public/data/${file}`)]).toEqual([file, 0]);
  });

  it('finds an id that a family uses twice', () => {
    const units = ['a', 'b', 'a', 'c', 'a'].map((id) => unit({ id }));
    expect(duplicateIds(units)).toStrictEqual(['a']);
    expect(duplicateIds(units.slice(1, 4))).toStrictEqual([]);
  });
});

describe('Family catalog', () => {
  function build(family: Family, mekfiles: string) {
    const warnings: string[] = [];
    const catalog = family.buildCatalog({
      mekfiles,
      output: 'out/protomechs',
      generatedAt: TIME,
      warn: (text) => warnings.push(text),
    });
    return { ...catalog, warnings };
  }

  const inRange = { targets: [{ chassis: 'centaur', min: 4, max: 6 }] };
  const family = blkFamily({
    ...protomech,
    parity: { ...protomech.parity, ...inRange },
  });

  it('writes units, manifest, index and reports', () => {
    const files = {
      'protomeks/b/z.blk': CENTAUR,
      'protomeks/a.blk': setBlock(CENTAUR, 'Model', 'A/1:x'),
      'protomeks/tank.blk': setBlock(CENTAUR, 'UnitType', 'Tank'),
      'protomeks/readme.txt': 'no source',
    };
    withFiles(files, (mekfiles) => {
      const {
        files: written,
        reports,
        errors,
        warnings,
      } = build(family, mekfiles);
      expect([...errors, ...warnings]).toStrictEqual([]);
      expect([...written.keys()]).toStrictEqual([
        'Centaur A-1-x.json',
        'Centaur 2.json',
        'units-manifest.json',
        'index.json',
      ]);
      expect(
        JSON.parse(written.get('units-manifest.json') ?? ''),
      ).toMatchObject({
        type: 'protomechs',
        count: 2,
        units: [{ model: '2', bv: null }, { model: 'A/1:x' }],
      });
      expect(
        JSON.parse(reports.get('blk-protomech-parity.json') ?? ''),
      ).toEqual({
        type: 'protomechs',
        fixture_count: 1,
        failures: 0,
        records: [
          {
            chassis: 'centaur',
            expected_min_tons: 4,
            expected_max_tons: 6,
            actual_tons: 5,
            actual_equipment_count: 0,
            status: 'ok',
          },
        ],
      });
      expect(
        JSON.parse(reports.get('blk-protomech-run-log.json') ?? ''),
      ).toEqual({
        converter: 'blk_protomech_converter',
        source: path.join(mekfiles, 'protomeks'),
        output: 'out/protomechs',
        converted: 2,
        skipped: 1,
        errors: 0,
        parity_failures: 0,
      });
    });
  });

  it('reports a value out of range, a missing design and shared names', () => {
    withFiles({ 'protomeks/a.blk': CENTAUR }, (mekfiles) => {
      const { errors, warnings } = build(protomechFamily, mekfiles);
      expect(errors).toStrictEqual(['9 parity check(s) failed']);
      expect(warnings).toContain("Parity: 'Minotaur' not found in output");
      const heavy = blkFamily({
        ...protomech,
        parity: {
          ...protomech.parity,
          targets: [{ chassis: 'Centaur', min: 6, max: 7 }],
        },
      });
      expect(build(heavy, mekfiles).errors).toHaveLength(1);
    });
    const twice = { 'protomeks/a.blk': CENTAUR, 'protomeks/b.blk': CENTAUR };
    withFiles(twice, (mekfiles) => {
      expect(build(family, mekfiles).errors).toStrictEqual([
        'Two designs share the file Centaur 2.json',
        'Two designs share the id protomechs/centaur-2',
      ]);
    });
  });
});

describe('Strict export', () => {
  const options = { root: REPO, warn: () => undefined };

  function rows(text: string | undefined): readonly unknown[] {
    return (text ?? '')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as unknown);
  }

  it('hashes every source and keeps the ones it cannot convert', () => {
    const sources: Record<string, string> = {
      'protomeks/a b/tank.blk': 'native\r\n',
      'protomeks/a/centaur.blk': CENTAUR,
      'protomeks/bad.blk': setBlock(CENTAUR, 'tonnage', '0'),
    };
    withFiles(sources, (mekfiles) => {
      const strict = { ...options, mekfiles, objects: false };
      const text = exportStrict([protomechFamily], strict);
      const hashes = Object.entries(sources).map(([file, body]) => ({
        path: file,
        sha256: createHash('sha256')
          .update(body.replaceAll('\r\n', '\n'))
          .digest('hex'),
        unit: null,
        sourceText: body,
      }));
      const [first, second, third] = hashes;
      expect(rows(text.get('sources.ndjson'))).toStrictEqual(
        [second, first, third].map((row) => expect.objectContaining(row ?? {})),
      );

      const objects = exportStrict([protomechFamily], {
        ...strict,
        objects: true,
      });
      expect([...objects.keys()]).toStrictEqual([
        'catalog-objects.ndjson',
        'catalog-objects.ndjson.manifest.json',
      ]);
      expect(rows(objects.get('catalog-objects.ndjson'))).toMatchObject([
        { unit: { id: 'centaur-2' } },
        { unit: null, reason: 'Converter produced no unit' },
        {
          unit: null,
          reason: 'Invalid ProtoMek tonnage: must be positive',
        },
      ]);
    });
  });

  it('describes its scope and inputs in the receipt', () => {
    withFiles({ 'protomeks/a.blk': CENTAUR }, (mekfiles) => {
      const receipt = (objects: boolean) => {
        const files = exportStrict([protomechFamily], {
          ...options,
          mekfiles,
          objects,
        });
        const [file = ''] = files.keys();
        const text = files.get(`${file}.manifest.json`) ?? '';
        const parsed: unknown = JSON.parse(text);
        const hash = createHash('sha256').update(files.get(file) ?? '');
        return { parsed, sourcesSha256: hash.digest('hex') };
      };
      const strict = receipt(false);
      expect(strict.parsed).toStrictEqual({
        version: 1,
        scope: 'protomeks',
        folders: ['protomeks'],
        sourceCount: 1,
        sourcesSha256: strict.sourcesSha256,
        converterInputs: Object.fromEntries(converterInputs(REPO)),
      });
      expect(receipt(true).parsed).toMatchObject({
        kind: 'catalog-objects-only',
        family: 'protomeks',
        sourceCount: 1,
      });
    });
  });

  it('hashes every input file, so that a changed table changes the receipt', () => {
    const inputs = converterInputs(REPO);
    const shared = [
      'packages/engine/src/utils/construction/infantry/armorKitDefinitions.json',
      'packages/engine/src/services/conversion/BlkExportAerospaceMetadata.ts',
      'packages/engine/src/types/equipment/sourceWeaponMountProfiles.json',
      'packages/engine/src/types/equipment/physicalWeaponFormulas.json',
      'public/data/equipment/name-mappings.json',
      'public/data/equipment/registry-routing.json',
      'public/data/equipment/official/weapons/physical.json',
      'public/data/equipment/official/miscellaneous/java-registry.json',
    ];
    const copies = Object.fromEntries(
      [...inputs.keys()].map((name) => [
        name,
        readFileSync(path.join(REPO, name)),
      ]),
    );
    withFiles(copies, (root) => {
      expect([...converterInputs(root)]).toStrictEqual([...inputs]);
      for (const name of shared)
        writeFileSync(path.join(root, name), `${copies[name]}\n`);
      const changed = [...converterInputs(root)]
        .filter(([name, hash]) => inputs.get(name) !== hash)
        .map(([name]) => name);
      expect(changed.sort()).toStrictEqual([...shared].sort());
    });
  });

  it('puts the families of a full export one after another', () => {
    const names = [...STRICT_FOLDERS.keys()];
    const families = names.map(
      (strictName): Family => ({
        name: strictName,
        strictName,
        strictText: strictName === 'infantry',
        convertSource: (source) =>
          source.path.includes('z') ? undefined : unit({ id: source.path }),
        buildCatalog: () => {
          throw new Error('not used');
        },
      }),
    );
    const files = Object.fromEntries(
      [...STRICT_FOLDERS.values()].flat().flatMap((folder) => {
        const extension = folder === 'meks' ? 'mtf' : 'blk';
        return ['z', 'a'].map((name) => [
          `${folder}/${name}.${extension}`,
          'unsupported\r\n',
        ]);
      }),
    );
    withFiles(files, (mekfiles) => {
      const strict = { ...options, mekfiles, objects: false };
      const full = exportStrict(families, strict);
      const parts = families.map((family) =>
        exportStrict([family], strict).get('sources.ndjson'),
      );
      expect(full.get('sources.ndjson')).toBe(parts.join(''));
      expect(rows(full.get('sources.ndjson'))).toHaveLength(24);
      const receipt: unknown = JSON.parse(
        full.get('sources.ndjson.manifest.json') ?? '',
      );
      expect(receipt).toMatchObject({
        scope: 'full',
        folders: [...STRICT_FOLDERS.values()].flat(),
        sourceCount: 24,
      });
      expect(() => exportStrict(families.slice(0, 2), strict)).toThrow(
        'is missing',
      );
    });
  });
});

describe('Convert command', () => {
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

  /** One source for each design that the ProtoMech run checks. */
  const sources = Object.fromEntries(
    protomech.parity.targets.map(({ chassis, min }) => [
      `mekfiles/protomeks/${chassis}.blk`,
      setBlock(
        setBlock(CENTAUR, 'Name', chassis),
        'tonnage',
        String(Math.max(min, 1)),
      ),
    ]),
  );

  function run(folder: string, ...more: readonly string[]): number {
    return main([
      '--family',
      'protomechs',
      '--source',
      path.join(folder, 'mekfiles'),
      '--out',
      path.join(folder, 'units'),
      '--reports',
      path.join(folder, 'reports'),
      ...more,
    ]);
  }

  it('writes a catalog that --check accepts until a file changes', () => {
    withFiles(sources, (folder) => {
      expect(run(folder, '--check')).toBe(1);
      expect(existsSync(path.join(folder, 'units'))).toBe(false);
      expect(run(folder)).toBe(0);
      const units = path.join(folder, 'units/protomechs');
      expect(readdirSync(units)).toHaveLength(12);
      expect(readdirSync(path.join(folder, 'reports'))).toHaveLength(2);
      expect(run(folder, '--check')).toBe(0);

      const roc = path.join(units, 'Roc 2.json');
      const text = readFileSync(roc, 'utf8');
      writeFileSync(roc, text.replace('"Roc"', '"Rok"'));
      writeFileSync(path.join(units, 'Old.json'), '{}');
      output = [];
      expect(run(folder, '--check')).toBe(1);
      expect(output.filter((line) => line.startsWith('ERROR'))).toStrictEqual([
        `ERROR different: ${roc}`,
        `ERROR not converted: ${path.join(units, 'Old.json')}`,
      ]);
    });
  });

  it('writes nothing when one source is rejected', () => {
    const bad = 'mekfiles/protomeks/bad.blk';
    const files = { ...sources, [bad]: setBlock(CENTAUR, 'type', 'Nope') };
    withFiles(files, (folder) => {
      const old = path.join(folder, 'units/protomechs/units-manifest.json');
      mkdirSync(path.dirname(old), { recursive: true });
      writeFileSync(old, 'old');
      expect(run(folder)).toBe(1);
      expect(output).toStrictEqual([
        `ERROR Failed to convert ${path.join(folder, bad)}: Unsupported BLK tech type: 'Nope'`,
      ]);
      expect(readdirSync(path.dirname(old))).toStrictEqual([
        'units-manifest.json',
      ]);
      expect(readFileSync(old, 'utf8')).toBe('old');
      expect(existsSync(path.join(folder, 'reports'))).toBe(false);
    });
  });

  it('refuses unknown families and a missing source folder', () => {
    withFiles({}, (folder) => {
      expect(() => run(folder, '--family', 'Protomechs')).toThrow(
        'Unknown family Protomechs',
      );
      expect(() => run(folder)).toThrow('Source folder not found');
      expect(readdirSync(folder)).toStrictEqual([]);
    });
  });

  it('refuses to export a family that has no strict folders', () => {
    withFiles({}, (folder) => {
      for (const family of ['buildings', 'handheld', 'gunemplacements'])
        for (const form of ['strict', 'objects']) {
          const out = path.join(folder, `${family}-${form}`);
          expect(() =>
            run(folder, '--family', family, '--form', form, '--out', out),
          ).toThrow(`Unknown strict family ${family}`);
          expect(existsSync(out)).toBe(false);
        }
    });
  });

  it('never writes an export below public/data', () => {
    const data = path.join(REPO, 'public/data');
    withFiles(sources, (folder) => {
      const link = path.join(folder, 'link');
      symlinkSync(data, link);
      for (const out of [
        data,
        path.join(data, 'new/folder'),
        path.join(data, 'units/../units'),
        path.join(link, 'units/new'),
      ])
        for (const form of ['strict', 'objects'])
          expect(() => run(folder, '--form', form, '--out', out)).toThrow(
            'not public/data',
          );
      expect(isInside(path.join(REPO, 'public/data-old'), data)).toBe(false);
      // A child whose name starts with two dots is inside; a sibling is not.
      const parent = path.join(folder, 'parent');
      for (const name of ['parent/..scratch', '..sibling'])
        mkdirSync(path.join(folder, name), { recursive: true });
      expect(isInside(path.join(parent, '..scratch'), parent)).toBe(true);
      expect(isInside(path.join(folder, '..sibling'), parent)).toBe(false);
      expect(isInside(folder, parent)).toBe(false);

      const out = path.join(folder, 'strict');
      expect(run(folder, '--form', 'strict', '--out', out)).toBe(0);
      expect(run(folder, '--form', 'strict', '--out', out, '--check')).toBe(0);
      expect(readdirSync(out).sort()).toStrictEqual([
        'sources.ndjson',
        'sources.ndjson.manifest.json',
      ]);
      cpSync(path.join(out, 'sources.ndjson.manifest.json'), `${out}/x.json`);
      expect(run(folder, '--form', 'strict', '--out', out, '--check')).toBe(1);
    });
  });
});
