/* eslint-disable @typescript-eslint/no-require-imports */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

type Durations = Record<string, number>;
interface FakeTest {
  path: string;
  context: {
    config: { rootDir: string; cache: boolean };
    hasteFS: { getSize: () => number };
  };
}

const planner = require('../../config/jest/shard-planner') as {
  UNKNOWN_FILE_MS: number;
  loadDurations: (file?: string) => Durations;
  planShards: (
    files: string[],
    durations: Durations,
    shardCount: number,
    preload?: number[],
  ) => { shardOf: Map<string, number>; loads: number[] };
  preloadFor: (
    displayNames: unknown[],
    shardCount: number,
  ) => number[] | undefined;
  SHARD_PRELOAD_MS: Record<string, number[]>;
};
const DurationSequencer =
  require('../../config/jest/duration-sequencer') as new () => {
    shard: (
      tests: FakeTest[],
      options: { shardIndex: number; shardCount: number },
    ) => FakeTest[];
    sort: (tests: FakeTest[]) => Promise<FakeTest[]>;
  };

const repoRoot = path.resolve(__dirname, '../..');

// Shaped like the real distribution: a handful of multi-minute suites and a
// long tail of small ones.
const heavy: Durations = {
  'src/a/catalog1.test.ts': 220000,
  'src/a/catalog2.test.ts': 190000,
  'src/a/catalog3.test.ts': 140000,
  'src/a/catalog4.test.ts': 120000,
  'src/a/catalog5.test.ts': 115000,
  'src/a/catalog6.test.ts': 80000,
};
const tail = Array.from({ length: 300 }, (_, i) => `src/b/small${i}.test.ts`);
const durations: Durations = {
  ...heavy,
  ...Object.fromEntries(tail.map((f, i) => [f, 1000 + (i % 7) * 400])),
};
const files = [...Object.keys(heavy), ...tail];

describe('planShards', () => {
  it.each([1, 2, 3, 6, 8])(
    'assigns every file to exactly one of %i shards',
    (count) => {
      const { shardOf } = planner.planShards(files, durations, count);
      expect([...shardOf.keys()].sort()).toEqual([...files].sort());
      for (const shard of shardOf.values()) {
        expect(shard).toBeGreaterThanOrEqual(0);
        expect(shard).toBeLessThan(count);
      }
    },
  );

  it('gives the same plan whatever order the files arrive in', () => {
    const a = planner.planShards(files, durations, 6).shardOf;
    const b = planner.planShards([...files].reverse(), durations, 6).shardOf;
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
  });

  it('balances load', () => {
    const { loads } = planner.planShards(files, durations, 6);
    const average = loads.reduce((a, b) => a + b, 0) / loads.length;
    expect(Math.max(...loads)).toBeLessThan(average * 1.1);
  });

  it('leaves nearly every file on its shard when tests are added or re-weighed', () => {
    // Each CI shard restores only its own saved passes, so a moved file runs again.
    const before = planner.planShards(files, durations, 6).shardOf;
    const after = planner.planShards(
      [...files, 'src/a/new.test.ts', 'src/b/small1b.test.ts'],
      { ...durations, 'src/a/catalog3.test.ts': 150000 },
      6,
    ).shardOf;
    const kept = files.filter((f) => before.get(f) === after.get(f));
    expect(kept.length).toBeGreaterThan(0.9 * files.length);
  });

  it('weighs a file with no recorded duration at the default, never zero', () => {
    const { loads } = planner.planShards(['src/new.test.ts'], {}, 2);
    expect(loads.reduce((a, b) => a + b, 0)).toBe(planner.UNKNOWN_FILE_MS);
  });

  it('splits evenly by count when there are no durations at all', () => {
    const { loads } = planner.planShards(tail, {}, 4);
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(
      planner.UNKNOWN_FILE_MS,
    );
  });

  it('rejects a non-positive shard count', () => {
    expect(() => planner.planShards(files, durations, 0)).toThrow(/shardCount/);
  });

  it('treats a missing or corrupt durations file as empty', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durations-'));
    try {
      expect(planner.loadDurations(path.join(dir, 'absent.json'))).toEqual({});
      const bad = path.join(dir, 'bad.json');
      fs.writeFileSync(bad, '{not json');
      expect(planner.loadDurations(bad)).toEqual({});
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('shard preload (work a CI job does besides its Jest shard)', () => {
  const durations = loadAll();
  function loadAll(): Durations {
    return planner.loadDurations();
  }
  const files = Object.keys(durations).filter((f) => /\.test\.tsx?$/.test(f));

  it('looks the preload up by project name and shard count only', () => {
    const unit = { name: 'unit', color: 'x' };
    expect(planner.preloadFor([unit, unit], 8)).toEqual(
      planner.SHARD_PRELOAD_MS['unit/8'],
    );
    expect(planner.preloadFor(['unit'], 8)).toEqual(
      planner.SHARD_PRELOAD_MS['unit/8'],
    );
    expect(planner.preloadFor(['unit'], 3)).toBeUndefined();
    expect(planner.preloadFor(['corpus'], 8)).toBeUndefined();
    expect(planner.preloadFor([undefined], 8)).toBeUndefined();
    // a run that mixes projects is never loaded, whatever the order
    expect(planner.preloadFor([unit, 'a11y'], 8)).toBeUndefined();
    expect(planner.preloadFor(['a11y', unit], 8)).toBeUndefined();
    for (const [key, preload] of Object.entries(planner.SHARD_PRELOAD_MS)) {
      expect(preload).toHaveLength(Number(key.split('/')[1]));
    }
  });

  it('gives the preloaded shard less Jest work and still runs every file exactly once', () => {
    const preload = planner.SHARD_PRELOAD_MS['unit/8'];
    const even = planner.planShards(files, durations, 8);
    const loaded = planner.planShards(files, durations, 8, preload);
    expect([...loaded.shardOf.keys()].sort()).toEqual([...files].sort());
    const jest = (plan: typeof even) =>
      plan.loads.map((load, i) => load - (plan === loaded ? preload[i] : 0));
    // shard 8, which carries the miniature model tests, takes far less Jest work,
    // and a shard with no extra suite takes more
    expect(jest(even)[7] - jest(loaded)[7]).toBeGreaterThan(450000);
    expect(jest(loaded)[3] - jest(even)[3]).toBeGreaterThan(100000);
    // and the totals of the others, preload included, end up level: shard 8
    // is over that level already when only the recorded files are planned
    const others = loaded.loads.slice(0, 7);
    const spread = Math.max(...others) - Math.min(...others);
    expect(spread).toBeLessThan(0.02 * Math.max(...others));
  });

  it('an unloaded plan is unchanged by an empty or wrong-length preload', () => {
    const base = planner.planShards(files, durations, 4);
    for (const preload of [undefined, [], [1, 2]]) {
      const plan = planner.planShards(files, durations, 4, preload);
      expect(plan.loads).toEqual(base.loads);
      expect([...plan.shardOf]).toEqual([...base.shardOf]);
    }
  });
});

describe('DurationSequencer', () => {
  const rootDir = repoRoot;
  const fake = (repoPath: string): FakeTest => ({
    path: path.join(rootDir, ...repoPath.split('/')),
    context: {
      config: { rootDir, cache: false },
      hasteFS: { getSize: () => 0 },
    },
  });

  it('runs installed-paper suites exactly once on the unit shard with mm-data', () => {
    // pr-checks.yml, unit-test shard 3 is the only one with fetched artwork.
    const printing = 'src/__tests__/service/printing/';
    const assetSuites = [
      ...[
        'bipedPipGeometry',
        'bipedPipFidelity',
        'smallUnitInventory',
        'recordSheetPart3',
        'capitalTemplated',
      ].map((name) => printing + name + '.test.ts'),
      printing + 'recordSheetCrafts.test.tsx',
      'src/services/printing/svgRecordSheetRenderer/vehicle/__tests__/vehicleAdapter.test.ts',
    ];
    const suitePaths = assetSuites.map((name) => fake(name).path);
    const tests = [...assetSuites, ...tail].map((file) => {
      const test = fake(file);
      Object.assign(test.context.config, { displayName: { name: 'unit' } });
      return test;
    });
    const seen: string[] = [];
    for (let shardIndex = 1; shardIndex <= 8; shardIndex++) {
      const assigned = new DurationSequencer()
        .shard(shardIndex % 2 ? tests : [...tests].reverse(), {
          shardIndex,
          shardCount: 8,
        })
        .map((item) => item.path);
      expect(assigned.filter((p) => suitePaths.includes(p)).sort()).toEqual(
        shardIndex === 3 ? [...suitePaths].sort() : [],
      );
      seen.push(...assigned);
    }
    expect(seen.sort()).toEqual(tests.map((item) => item.path).sort());
  });

  it('partitions a unit-only list with the preload, and a mixed-project list in any order', () => {
    const named = (repoPath: string, name: string): FakeTest => {
      const test = fake(repoPath);
      (test.context.config as Record<string, unknown>).displayName = {
        name,
        color: 'x',
      };
      return test;
    };
    const listed = fs
      .readdirSync(path.join(repoRoot, 'scripts/__tests__'))
      .filter((name) => name.endsWith('.test.ts'))
      .map((name) => `scripts/__tests__/${name}`);
    const half = Math.floor(listed.length / 2);
    const mixed = [
      ...listed.slice(0, half).map((f) => named(f, 'unit')),
      ...listed.slice(half).map((f) => named(f, 'a11y')),
    ];
    const unitOnly = listed.map((f) => named(f, 'unit'));
    // each shard process receives its own ordering of the same list (Jest builds it
    // after asynchronous project discovery), so the plan may not depend on it
    const orders = [
      (t: FakeTest[]) => t,
      (t: FakeTest[]) => [...t].reverse(),
      (t: FakeTest[]) => [...t.slice(half), ...t.slice(0, half)],
      (t: FakeTest[]) => [...t.slice(half).reverse(), ...t.slice(0, half)],
    ];
    for (const tests of [unitOnly, mixed]) {
      const seen: string[] = [];
      for (let shardIndex = 1; shardIndex <= 4; shardIndex += 1) {
        seen.push(
          ...new DurationSequencer()
            .shard(orders[shardIndex - 1](tests), { shardIndex, shardCount: 4 })
            .map((t) => t.path),
        );
      }
      expect(seen.sort()).toEqual(tests.map((t) => t.path).sort());
    }
  });

  it('shards partition a real project list with no gaps or overlap', () => {
    // Use the real durations file plus this repo's own test files.
    const listed = fs
      .readdirSync(path.join(repoRoot, 'scripts/__tests__'))
      .filter((name) => name.endsWith('.test.ts'))
      .map((name) => `scripts/__tests__/${name}`);
    const tests = listed.map(fake);
    const seen: string[] = [];
    for (let shardIndex = 1; shardIndex <= 5; shardIndex += 1) {
      const sequencer = new DurationSequencer();
      seen.push(
        ...sequencer
          .shard(tests, { shardIndex, shardCount: 5 })
          .map((t) => t.path),
      );
    }
    expect(seen.sort()).toEqual(tests.map((t) => t.path).sort());
  });

  it('orders a shard recorded-slowest first, unrecorded files at the default weight', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durations-sort-'));
    const previous = process.env.JEST_TEST_DURATIONS_FILE;
    try {
      const file = path.join(dir, 'durations.json');
      fs.writeFileSync(
        file,
        JSON.stringify({ 'src/slow.test.ts': 90000, 'src/mid.test.ts': 5000 }),
      );
      process.env.JEST_TEST_DURATIONS_FILE = file;
      const ordered = await new DurationSequencer().sort([
        fake('src/never-recorded.test.ts'),
        fake('src/mid.test.ts'),
        fake('src/slow.test.ts'),
      ]);
      expect(
        ordered.map((t) =>
          path.relative(rootDir, t.path).split(path.sep).join('/'),
        ),
      ).toEqual([
        'src/slow.test.ts',
        'src/mid.test.ts',
        'src/never-recorded.test.ts',
      ]);
    } finally {
      if (previous === undefined) delete process.env.JEST_TEST_DURATIONS_FILE;
      else process.env.JEST_TEST_DURATIONS_FILE = previous;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('update-test-durations CLI', () => {
  it('writes sorted, thresholded, rounded durations keyed by repo path', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durations-cli-'));
    try {
      const report = path.join(dir, 'report.json');
      const out = path.join(dir, 'out.json');
      const result = (name: string, runtime: number) => ({
        name: path.join(dir, ...name.split('/')),
        // shape of a real `jest --json` testResults entry
        status: 'passed',
        startTime: 1793799486082,
        endTime: 1793799486082 + runtime,
      });
      fs.writeFileSync(
        report,
        JSON.stringify({
          testResults: [
            result('src/z.test.ts', 5004),
            result('src/a.test.ts', 2345),
            result('src/fast.test.ts', 999),
            result('src/a.test.ts', 3000), // seen twice: keeps the slower
          ],
        }),
      );
      const run = spawnSync(
        process.execPath,
        [
          path.join(repoRoot, 'scripts/jest/update-test-durations.mjs'),
          '--out',
          out,
          '--root',
          dir,
          report,
        ],
        { encoding: 'utf8' },
      );
      expect(run.status).toBe(0);
      const written = JSON.parse(fs.readFileSync(out, 'utf8')) as Durations;
      expect(Object.keys(written)).toEqual(['src/a.test.ts', 'src/z.test.ts']);
      expect(written).toEqual({ 'src/a.test.ts': 3000, 'src/z.test.ts': 5000 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exits non-zero on a report that is not a jest --json report', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durations-cli-'));
    try {
      const report = path.join(dir, 'bad.json');
      fs.writeFileSync(report, JSON.stringify({ nope: true }));
      const run = spawnSync(
        process.execPath,
        [
          path.join(repoRoot, 'scripts/jest/update-test-durations.mjs'),
          '--out',
          path.join(dir, 'out.json'),
          report,
        ],
        { encoding: 'utf8' },
      );
      expect(run.status).not.toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts cached-tests timingFiles reports from CI artifacts', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durations-cli-'));
    try {
      const report1 = path.join(dir, 'shard-1.json');
      const report2 = path.join(dir, 'shard-2.json');
      const out = path.join(dir, 'out.json');
      fs.writeFileSync(
        report1,
        JSON.stringify({
          timingFiles: {
            'src/b.test.ts': 2412,
            'src/fast.test.ts': 500,
          },
        }),
      );
      fs.writeFileSync(
        report2,
        JSON.stringify({
          timingFiles: {
            'src/b.test.ts': 3106,
            'src/a.test.ts': 1495,
          },
        }),
      );
      const run = spawnSync(
        process.execPath,
        [
          path.join(repoRoot, 'scripts/jest/update-test-durations.mjs'),
          '--out',
          out,
          report1,
          report2,
        ],
        { encoding: 'utf8' },
      );
      expect(run.status).toBe(0);
      const written = JSON.parse(fs.readFileSync(out, 'utf8')) as Durations;
      expect(written).toEqual({ 'src/a.test.ts': 1500, 'src/b.test.ts': 3110 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('normalizes paths and rejects invalid values and prototype-polluting keys in timingFiles', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durations-cli-'));
    try {
      const report = path.join(dir, 'edge-cases.json');
      const out = path.join(dir, 'out.json');
      const absPath = path.join(dir, 'src', 'abs.test.ts');
      const rawJson = `{
        "timingFiles": {
          ${JSON.stringify(absPath)}: 2500,
          "././src\\\\win.test.ts": 1804,
          "toString": 1200,
          "__proto__": 9999,
          "constructor": 9999,
          "prototype": 9999,
          "": 5000,
          "./": 5000,
          ".": 5000,
          "src/neg.test.ts": -100,
          "src/null.test.ts": null,
          "src/str.test.ts": "3000"
        }
      }`;
      fs.writeFileSync(report, rawJson);
      const run = spawnSync(
        process.execPath,
        [
          path.join(repoRoot, 'scripts/jest/update-test-durations.mjs'),
          '--out',
          out,
          '--root',
          dir,
          report,
        ],
        { encoding: 'utf8' },
      );
      expect(run.status).toBe(0);
      const written = JSON.parse(fs.readFileSync(out, 'utf8')) as Durations;
      expect(written).toEqual({
        'src/abs.test.ts': 2500,
        'src/win.test.ts': 1800,
        toString: 1200,
      });
      expect(Object.hasOwn(written, '__proto__')).toBe(false);
      expect(Object.hasOwn(written, 'constructor')).toBe(false);
      expect(Object.hasOwn(written, 'prototype')).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
