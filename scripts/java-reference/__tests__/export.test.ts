/**
 * Port of test_java_reference_exporter.py. The committed fixtures are real output
 * of the pinned-MegaMek exporter (MegaMek 48fcb2f6, mm-data 50f7efef); these
 * tests check them against the known references without running Java.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { JsonValue } from '../../unit-conversion/json';
import type { ManifestEntry, Row, Runtime } from '../export';

import { jsonNumber, parseJson } from '../../unit-conversion/json';
import {
  ExportFailure,
  FAMILY_DIRS,
  FIXTURE_EXTRAS,
  KNOWN_REFERENCES,
  digest,
  exportReferences,
  listSources,
  missingSources,
  pickFixture,
  selfcheck,
  sourceDrift,
  verifyRuntime,
} from '../export';

type MutableRow = Record<string, JsonValue | undefined>;
interface Fixture {
  pins: JsonValue;
  rows: MutableRow[];
}

function load(name: string): Fixture {
  const file = path.join(__dirname, '../../__tests__/fixtures', name);
  return parseJson(readFileSync(file, 'utf8')) as unknown as Fixture;
}

const older = load('java_reference_vehicle_aero_capital.json');
const newer = load('java_reference_mek_infantry_proto.json');
const all = () =>
  [...older.rows, ...newer.rows].map((row): MutableRow => ({ ...row }));
const rows = all();
const sorted = () =>
  all().sort((a, b) => (String(a.path) < String(b.path) ? -1 : 1));
const known = (row: MutableRow) =>
  Object.hasOwn(KNOWN_REFERENCES, String(row.path));
const manifestOf = (list: readonly Row[]): ManifestEntry[] =>
  list.map((row) => ({
    path: `data/mekfiles/${String(row.path)}`,
    sha256: String(row.sha256),
  }));

/** Changes the BV total of a row without touching the shared fixture. */
function drift(row: MutableRow): void {
  const bv = row.battleValue as Record<string, JsonValue>;
  row.battleValue = { ...bv, total: (jsonNumber(bv.total) ?? 0) + 1 };
}

describe('MegaMek reference export', () => {
  let temp = '';
  let calls: string[] = [];

  beforeEach(() => {
    temp = mkdtempSync(path.join(tmpdir(), 'reference-'));
    calls = [];
  });
  afterEach(() => rmSync(temp, { recursive: true, force: true }));

  const read = (name: string): unknown =>
    JSON.parse(readFileSync(path.join(temp, 'out', name), 'utf8'));

  /** Runs an export with Java, the runtime guard and hashing stubbed. */
  function run(
    selfcheckRows: readonly Row[],
    fullRows: readonly Row[],
    { manifest = manifestOf(rows), constructionTerms = false } = {},
  ): string[] {
    calls = [];
    const runtime: Runtime = {
      verify: () => {},
      run: (java) => {
        calls.push(java.name);
        return [...(java.name === 'selfcheck' ? selfcheckRows : fullRows)];
      },
      manifestRows: () => manifest,
      digest: () => '0'.repeat(64),
    };
    const mekfiles = path.join(temp, 'mekfiles');
    for (const row of rows) {
      const file = path.join(mekfiles, String(row.path));
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, 'x');
    }
    exportReferences(
      { mekfiles, outDir: path.join(temp, 'out'), constructionTerms },
      runtime,
      () => {},
    );
    return calls;
  }

  it('reproduces the known references', () => {
    expect(selfcheck(rows)).toEqual([]);
  });

  it('flags BV drift and a missing reference', () => {
    const changed = all();
    const tank = changed.find(
      (row) => row.concreteFamily === 'Tank' && known(row),
    );
    if (tank) drift(tank);
    expect(selfcheck(changed)).toHaveLength(1);
    const first = Object.keys(KNOWN_REFERENCES)[0];
    expect(selfcheck(rows.filter((row) => row.path !== first))).toEqual([
      `${first}: missing`,
    ]);
  });

  it.each([
    ['sha256', '0'.repeat(64)],
    ['concreteFamily', 'BipedMek'],
    ['stageFailure', 'bv: boom'],
  ])('flags a wrong %s', (key, value) => {
    const changed = all();
    const reference = changed.find(
      (row) => row.path === Object.keys(KNOWN_REFERENCES)[0],
    );
    if (reference) reference[key] = value;
    expect(selfcheck(changed)).toHaveLength(1);
  });

  it('stops before the corpus run when the self-check fails', () => {
    const changed = all();
    const reference = changed.find(known);
    if (reference) reference.sha256 = '0'.repeat(64);
    expect(() => run(changed, rows)).toThrow(ExportFailure);
    expect(calls).toEqual(['selfcheck']);
    expect(() => read('summary.json')).toThrow('ENOENT');
  });

  it('rejects invalid construction captures in both runs', () => {
    const captured = sorted().map(
      (row): MutableRow => ({
        ...row,
        construction: {
          ...(row.construction as Record<string, JsonValue>),
          weightTerms: String(row.path).startsWith('infantry/')
            ? { 'trooper.base': 1 }
            : { engine: 1 },
          weightTotal: 1,
          weightRemainder: 0,
          reconstruction: {
            ok: true,
            absoluteTolerance: 1e-9 as unknown as JsonValue,
            relativeTolerance: 1e-12 as unknown as JsonValue,
          },
        },
      }),
    );
    run(captured, captured, { constructionTerms: true });
    const broken = captured.map((row, index) =>
      index === 0
        ? {
            ...row,
            construction: {
              ...(row.construction as Record<string, JsonValue>),
              weightTotal: 2,
            },
          }
        : row,
    );
    expect(() => run(broken, captured, { constructionTerms: true })).toThrow(
      ExportFailure,
    );
    expect(calls).toEqual(['selfcheck']);
    expect(() => run(captured, broken, { constructionTerms: true })).toThrow(
      ExportFailure,
    );
    expect(calls).toEqual(['selfcheck', 'full']);
  });

  it('runs the corpus after a clean self-check and writes the hashes', () => {
    expect(run(sorted(), sorted())).toEqual(['selfcheck', 'full']);
    const summary = read('summary.json') as {
      sourceDrift: number;
      pathsReconciled: boolean;
      byDirectory: Record<string, Record<string, number>>;
    };
    expect([summary.sourceDrift, summary.pathsReconciled]).toEqual([0, true]);
    for (const [family, count] of Object.entries(summary.byDirectory)) {
      const expected = rows.filter((row) =>
        String(row.path).startsWith(`${family}/`),
      ).length;
      expect(count).toEqual({
        pinnedSources: expected,
        sources: expected,
        rows: expected,
      });
    }
    expect(Object.keys(read('artifact-hashes.json') as object)).toContain(
      'export.ts',
    );
  });

  it.each([
    [
      'a source that drifts',
      () => {
        const changed = sorted();
        const other = changed.find((row) => !known(row));
        if (other) other.sha256 = '0'.repeat(64);
        return changed;
      },
      { sourceDrift: 1 },
    ],
    ['a missing row', () => sorted().slice(0, -1), { pathsReconciled: false }],
    ['rows out of order', () => sorted().reverse(), { pathsReconciled: false }],
  ])('fails the corpus run for %s', (_name, full, expected) => {
    expect(() => run(sorted(), full())).toThrow(ExportFailure);
    expect(read('summary.json')).toMatchObject(expected);
  });

  it('fails when a pinned source is missing from the snapshot', () => {
    const manifest = [
      ...manifestOf(rows),
      { path: 'data/mekfiles/vehicles/Deleted Unit.blk', sha256: 'x' },
    ];
    expect(() => run(sorted(), sorted(), { manifest })).toThrow(ExportFailure);
    expect(read('summary.json')).toMatchObject({ missingSources: 1 });
  });

  it('counts a source without a manifest entry as drift', () => {
    expect(sourceDrift(rows, [])).toEqual(rows.map((row) => row.path));
  });

  it('counts load and stage failures', () => {
    const full = sorted();
    const [first, second] = full.filter((row) => !known(row));
    if (!first || !second) throw new Error('Not enough extra rows');
    first.status = 'failed';
    first.failure = { stage: 'entity-loading', message: 'unreadable unit' };
    delete first.concreteFamily;
    second.stageFailure = { stage: 'battle-value' };
    run(sorted(), full);
    expect(read('summary.json')).toMatchObject({
      loadFailures: 1,
      stageFailures: 1,
      byClass: { failed: 1 },
    });
    expect(read('failures.json')).toEqual([
      { path: first.path, failure: first.failure },
      { path: second.path, failure: second.stageFailure },
    ]);
  });

  it('picks the references and the lowest-hash extras of a class', () => {
    const row = (file: string, sha256: string, status = 'loaded') => ({
      path: file,
      concreteFamily: 'Tank',
      sha256,
      status,
    });
    const reference =
      Object.entries(KNOWN_REFERENCES).find(
        ([, [family]]) => family === 'Tank',
      )?.[0] ?? '';
    const count = (FIXTURE_EXTRAS.Tank ?? 0) + 2;
    const extras = Array.from({ length: count }, (_, i) =>
      row(`vehicles/t${i}.blk`, String(9 - i).padStart(64, '0')),
    );
    const chosen = pickFixture([
      row(reference, 'f'.repeat(64)),
      ...extras,
      row('vehicles/broken.blk', '0'.repeat(64), 'failed'),
    ]).map((item) => item.path);
    const lowest = extras.slice(2).map((item) => item.path);
    expect(chosen).toEqual([reference, ...lowest].sort());
  });

  it('rejects a changed runtime file', () => {
    mkdirSync(path.join(temp, 'pinned-results'));
    const jar = path.join(temp, 'dep.jar');
    writeFileSync(jar, 'jar');
    const record = (name: string, value: unknown) =>
      writeFileSync(
        path.join(temp, 'pinned-results', name),
        JSON.stringify(value),
      );
    record('runtime-dependencies.json', [
      { file: jar, sha256: '0'.repeat(64) },
    ]);
    record('compiled-runtime-files.json', []);
    expect(() => verifyRuntime(temp)).toThrow('Runtime jar changed');
    record('runtime-dependencies.json', [{ file: jar, sha256: digest(jar) }]);
    expect(() => verifyRuntime(temp)).not.toThrow();
  });

  it('keeps the old families and adds twelve references', () => {
    expect(older.rows).toHaveLength(39);
    expect(newer.rows).toHaveLength(12);
    expect(older.pins).toEqual(newer.pins);
    expect(new Set(rows.map((row) => row.concreteFamily))).toEqual(
      new Set([
        ...Object.values(KNOWN_REFERENCES).map(([family]) => family),
        ...Object.keys(FIXTURE_EXTRAS),
      ]),
    );
    expect(
      rows.every(
        (row) => row.status === 'loaded' && row.stageFailure === undefined,
      ),
    ).toBe(true);
  });

  it('carries the family BV inputs of the new references', () => {
    const expected: Record<string, string[]> = {
      meks: ['gyroType', 'cockpitType', 'heatCapacity', 'structureType'],
      battlearmor: ['squadSize', 'shootingStrength', 'antiMek', 'stealth'],
      infantry: [
        'squadCount',
        'damageDivisor',
        'primaryWeapon',
        'specializations',
      ],
      protomeks: ['glider', 'quad', 'mainGun'],
    };
    for (const row of newer.rows) {
      const family = String(row.path).split('/')[0] ?? '';
      expect(Object.keys(row.familyFacts as object)).toEqual(
        expect.arrayContaining([...(expected[family] ?? []), 'bvJumpMP']),
      );
    }
    expect(older.rows.every((row) => row.familyFacts === undefined)).toBe(true);
  });

  it('carries BV aggregates, construction weights and SI', () => {
    const aero = ['AeroSpaceFighter', 'ConvFighter'];
    for (const row of rows) {
      const bv = row.battleValue as { aggregates: object };
      expect(Object.keys(bv.aggregates).sort()).toEqual([
        'adjustedBV',
        'baseBV',
        'defensiveValue',
        'offensiveValue',
        'tagBV',
      ]);
      const construction = row.construction as Record<string, unknown>;
      expect(construction).toHaveProperty('valid');
      expect(construction.weightMethods).toBeTruthy();
      expect(row.failedEquipment).toEqual([]);
      if (
        [...aero, 'SmallCraft', 'FixedWingSupport'].includes(
          String(row.concreteFamily),
        )
      )
        expect(row).toHaveProperty('structuralIntegrity');
    }
    const fighters = rows.filter((row) =>
      aero.includes(String(row.concreteFamily)),
    );
    expect(fighters.length).toBeGreaterThan(0);
    for (const row of fighters)
      expect(jsonNumber(row.structuralIntegrity)).toBe(
        Math.max(
          Math.floor((jsonNumber(row.tonnage) ?? 0) / 10),
          jsonNumber(row.originalWalkMP) ?? 0,
        ),
      );
  });

  it('lists the source files of the family folders only', () => {
    const expected = [
      'battlearmor/Elemental.blk',
      'dropships/y.blk',
      'fighters/x.blk',
      'infantry/Foot.blk',
      'meks/Atlas.mtf',
      'protomeks/Roc.blk',
      'vehicles/One.blk',
      'vehicles/b/Two.blk',
    ];
    const excluded = [
      'meks/skip.blk',
      'battlearmor/skip.mtf',
      'vehicles/note.txt',
      'vehicles/support.bfs',
      'ge/unit.blk',
      'advancedbuildings/unit.blk',
      'handheld/unit.blk',
      'battlefieldsupport/unit.bfs',
    ];
    for (const name of [...expected, ...excluded]) {
      mkdirSync(path.join(temp, path.dirname(name)), { recursive: true });
      writeFileSync(path.join(temp, name), 'x');
    }
    expect(listSources(temp)).toEqual(expected);
  });

  it('has at least three known references for each new family', () => {
    for (const family of ['meks', 'battlearmor', 'infantry', 'protomeks'])
      expect(
        Object.keys(KNOWN_REFERENCES).filter((file) =>
          file.startsWith(`${family}/`),
        ).length,
      ).toBeGreaterThanOrEqual(3);
    expect(FAMILY_DIRS).toHaveLength(12);
  });

  it.each(['meks', 'battlearmor', 'infantry', 'protomeks'])(
    'stops before the corpus when a %s BV drifts',
    (family) => {
      const changed = all();
      const row = changed.find((item) =>
        String(item.path).startsWith(`${family}/`),
      );
      if (row) drift(row);
      expect(() => run(changed, rows)).toThrow(ExportFailure);
      expect(calls).toEqual(['selfcheck']);
    },
  );

  it('counts a missing pinned MTF as a missing source', () => {
    expect(
      missingSources(
        [],
        [
          { path: 'data/mekfiles/meks/Missing.mtf', sha256: 'x' },
          { path: 'data/mekfiles/handheld/Excluded.blk', sha256: 'x' },
        ],
      ),
    ).toEqual(['meks/Missing.mtf']);
  });
});
