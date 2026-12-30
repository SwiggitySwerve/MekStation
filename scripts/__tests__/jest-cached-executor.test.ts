/* eslint-disable @typescript-eslint/no-require-imports */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

type Spawned = { status: number | null; error?: Error };
type Spawn = (cmd: string, args: string[], opts: object) => Spawned;
const lib = require('../jest/cached-tests.js') as {
  batchFiles: (files: string[], fixed: string[], limit?: number) => string[][];
  createJestExecutor: (opts: {
    root: string;
    baseArgs: string[];
    spawn: Spawn;
    limit: number;
  }) => (files: string[]) => Promise<{
    exitCode: number;
    results: Map<string, string>;
    explained: boolean;
  }>;
  runCached: (opts: {
    files: string[];
    execute: (files: string[]) => Promise<object>;
    mode: 'off';
    log: (line: string) => void;
  }) => Promise<{ exitCode: number }>;
};

const files = Array.from(
  { length: 40 },
  (_, i) => `src/some/deep/directory/__tests__/file${i}.test.ts`,
);

describe('batchFiles (the Windows 32,767-character command line)', () => {
  it('keeps every file once, in order, and every batch under the limit', () => {
    const fixed = ['node', 'jest.js', '--json', '--outputFile=x'];
    const limit = 400;
    const batches = lib.batchFiles(files, fixed, limit);
    expect(batches.length).toBeGreaterThan(3);
    expect(batches.flat()).toEqual(files);
    for (const batch of batches) {
      const chars =
        fixed.join(' ').length + 1 + batch.join(' ').length + batch.length * 2;
      expect(chars).toBeLessThan(limit);
    }
  });

  it('is one batch when the limit is unbounded, and an oversized file still runs alone', () => {
    expect(lib.batchFiles(files, ['node'], Infinity)).toEqual([files]);
    expect(lib.batchFiles(['a'.repeat(100), 'b'], ['node'], 50)).toEqual([
      ['a'.repeat(100)],
      ['b'],
    ]);
    expect(lib.batchFiles([], ['node'], 50)).toEqual([]);
  });
});

describe('createJestExecutor with batches', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cached-exec-'));
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  /** A fake Jest: writes the --json report for the files it was given. */
  function fakeJest(failing: string[] = []) {
    const calls: string[][] = [];
    const spawn: Spawn = (_cmd, args) => {
      const out = args
        .find((a) => a.startsWith('--outputFile='))!
        .slice('--outputFile='.length);
      const given = args.slice(args.indexOf('--runTestsByPath') + 1);
      calls.push(given);
      fs.writeFileSync(
        out,
        JSON.stringify({
          testResults: given.map((f) => ({
            name: path.join(root, f),
            status: failing.includes(f) ? 'failed' : 'passed',
          })),
        }),
      );
      return { status: given.some((f) => failing.includes(f)) ? 1 : 0 };
    };
    return { spawn, calls };
  }

  it('runs a long file list as several Jest runs and merges their results', async () => {
    const { spawn, calls } = fakeJest();
    const run = await lib.createJestExecutor({
      root,
      baseArgs: ['--selectProjects', 'unit', '--shard=1/4', '--ci'],
      spawn,
      limit: 1200,
    })(files);
    expect(calls.length).toBeGreaterThan(2);
    expect(calls.flat()).toEqual(files);
    expect(run.exitCode).toBe(0);
    expect([...run.results.keys()].sort()).toEqual([...files].sort());
    expect([...run.results.values()].every((s) => s === 'passed')).toBe(true);
  });

  it('keeps going after a failing batch, records its other files and exits non-zero', async () => {
    const bad = files[5];
    const { spawn, calls } = fakeJest([bad]);
    const run = await lib.createJestExecutor({
      root,
      baseArgs: ['--ci'],
      spawn,
      limit: 1200,
    })(files);
    expect(calls.flat()).toEqual(files);
    expect(run.exitCode).toBe(1);
    expect(run.results.get(bad)).toBe('failed');
    expect(run.results.get(files[30])).toBe('passed');
  });

  it('reports a Jest that cannot start instead of exiting 1 silently', async () => {
    const errors: string[] = [];
    const spy = jest
      .spyOn(console, 'error')
      .mockImplementation((m: string) => void errors.push(String(m)));
    try {
      const run = await lib.createJestExecutor({
        root,
        baseArgs: ['--ci'],
        spawn: () => ({
          status: null,
          error: new Error('spawnSync node ENAMETOOLONG'),
        }),
        limit: Infinity,
      })(files);
      expect(run.exitCode).toBe(1);
      expect(run.results.size).toBe(0);
      expect(errors.join('\n')).toMatch(/could not start jest.*ENAMETOOLONG/);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('a failed run whose report explains the failure', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cached-exec-'));
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  const report = {
    numFailedTestSuites: 1,
    numRuntimeErrorTestSuites: 0,
    wasInterrupted: false,
    snapshot: { unchecked: 0, filesRemoved: 0 },
    testResults: [],
  };
  const explained = async ({
    status = 1 as number | null,
    change = {} as object | null,
    count = 21,
    args = ['--ci', '--maxWorkers=4'],
  } = {}) => {
    const spawn: Spawn = (_cmd, given) => {
      const out = given
        .find((a) => a.startsWith('--outputFile='))!
        .slice('--outputFile='.length);
      if (change)
        fs.writeFileSync(out, JSON.stringify({ ...report, ...change }));
      return { status };
    };
    const run = lib.createJestExecutor({
      root,
      baseArgs: args,
      spawn,
      limit: Infinity,
    });
    return (await run(files.slice(0, count))).explained;
  };

  it('is accepted when tests failed and nothing else did', async () => {
    expect(await explained()).toBe(true);
  });

  it.each([
    ['no failed suite', { change: { numFailedTestSuites: 0 } }],
    ['a suite that did not load', { change: { numRuntimeErrorTestSuites: 1 } }],
    [
      'an obsolete snapshot',
      { change: { snapshot: { unchecked: 1, filesRemoved: 0 } } },
    ],
    [
      'a removed snapshot file',
      { change: { snapshot: { unchecked: 0, filesRemoved: 1 } } },
    ],
    ['an interrupted run', { change: { wasInterrupted: true } }],
    ['a run error', { change: { runExecError: { message: 'x' } } }],
    ['no report', { change: null }],
    ['a killed Jest', { status: null }],
    ['another exit code', { status: 2 }],
    ['few enough files for one process', { count: 20 }],
    ['an unknown number of workers', { args: ['--ci'] }],
    ['one worker', { args: ['--ci', '--maxWorkers=1'] }],
    ['--runInBand', { args: ['--maxWorkers=4', '--runInBand'] }],
    ['coverage', { args: ['--maxWorkers=4', '--coverage'] }],
  ])('is refused with %s', async (_name, options) => {
    expect(await explained(options)).toBe(false);
  });
});

describe('the failure summary that ends the log', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cached-exec-'));
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  /** Runs `given` with a fake Jest; a batch holding `crash` exits 134 with no report. */
  async function summaryOf({
    given = files,
    failing = [] as string[],
    crash = '',
    status = 0,
  }) {
    let batches = 0;
    const spawn: Spawn = (_cmd, args) => {
      batches += 1;
      const batch = args.slice(args.indexOf('--runTestsByPath') + 1);
      if (batch.includes(crash)) return { status: 134 };
      fs.writeFileSync(
        args.find((a) => a.startsWith('--outputFile='))!.slice(13),
        JSON.stringify({
          testResults: batch.map((file) => ({
            name: path.join(root, file),
            status: failing.includes(file) ? 'failed' : 'passed',
            message: 'SECRET assertion payload',
          })),
        }),
      );
      return { status: batch.some((f) => failing.includes(f)) ? 1 : status };
    };
    const lines: string[] = [];
    const { exitCode } = await lib.runCached({
      files: given,
      execute: lib.createJestExecutor({
        root,
        baseArgs: ['--ci'],
        spawn,
        limit: 1200,
      }),
      mode: 'off',
      log: (line) => void lines.push(line),
    });
    return { batches, exitCode, lines };
  }

  it('is absent from a run that passes', async () => {
    const run = await summaryOf({});
    expect(run.batches).toBeGreaterThan(2);
    expect(run).toMatchObject({ exitCode: 0, lines: [] });
  });

  it('names the failed files of every batch and nothing else from the report', async () => {
    const run = await summaryOf({ failing: [files[39], files[2]] });
    expect(run.batches).toBeGreaterThan(2);
    expect(run.exitCode).toBe(1);
    expect(run.lines).toEqual([
      'FAILED exit=1: 2 of 40 test files reported as failed, 0 gave no result',
      `FAILED ${JSON.stringify(files[2])}`,
      `FAILED ${JSON.stringify(files[39])}`,
    ]);
  });

  it('names 20 files and counts the rest', async () => {
    const { lines } = await summaryOf({ failing: files.slice(0, 23) });
    expect(lines).toEqual([
      'FAILED exit=1: 23 of 40 test files reported as failed, 0 gave no result',
      ...files.slice(0, 20).map((file) => `FAILED ${JSON.stringify(file)}`),
      'FAILED ... and 3 more',
    ]);
    const exact = await summaryOf({ failing: files.slice(0, 20) });
    expect(exact.lines).toHaveLength(21);
  });

  it('counts the files of a batch that crashed without a report', async () => {
    const given = files.slice(0, 3);
    expect(await summaryOf({ given, crash: files[1] })).toEqual({
      batches: 1,
      exitCode: 134,
      lines: [
        'FAILED exit=134: 0 of 3 test files reported as failed, 3 gave no result',
      ],
    });
    const mixed = await summaryOf({ failing: [files[0]], crash: files[39] });
    expect(mixed.exitCode).toBe(1);
    expect(mixed.lines).toHaveLength(2);
    expect(mixed.lines[0]).toMatch(
      /^FAILED exit=1: 1 of 40 test files reported as failed, [1-9]\d* gave no result$/,
    );
    expect(mixed.lines[1]).toBe(`FAILED ${JSON.stringify(files[0])}`);
  });

  it('says so when Jest exits non-zero although every file passed', async () => {
    const { lines } = await summaryOf({ status: 1 });
    expect(lines).toEqual([
      'FAILED exit=1: 0 of 40 test files reported as failed, 0 gave no result',
    ]);
  });

  it('keeps a file name with a line break on one line', async () => {
    const odd = 'src/a\n::error::b.test.ts';
    const { lines } = await summaryOf({ given: [odd], failing: [odd] });
    expect(lines[1]).toBe('FAILED "src/a\\n::error::b.test.ts"');
  });
});
