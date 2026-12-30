/* eslint-disable @typescript-eslint/no-require-imports */
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

type Run = {
  exitCode: number;
  results: Map<string, 'passed' | 'failed' | 'focused'>;
  explained?: boolean;
};
type Keyed = {
  key?: string;
  unkeyable?: string;
  repoWide?: boolean;
  domains?: string[];
  why?: string[];
  closure?: string[];
};
interface Store {
  get: (key: string) => unknown;
  put: (key: string, entry: object) => void;
  touch: (key: string) => void;
  remove: (key: string) => void;
  prune: (days: number) => number;
}
interface AnalysisStore {
  save: () => void;
}
interface Report {
  mode: string;
  files: number;
  hits: number;
  executed: number;
  verified: string[];
  stale: string[];
  passes?: { file: string; key: string }[];
  exitCode: number;
}
const lib = require('../jest/cached-tests.js') as {
  buildFileIndex: (
    root: string,
    exclude?: string | null,
  ) => Map<string, string>;
  createKeyer: (opts: {
    root: string;
    index: Map<string, string>;
    env?: Record<string, string | undefined>;
    nodeVersion?: string;
    execOptions?: string[];
    analyses?: AnalysisStore;
  }) => {
    keyFor: (file: string) => Keyed;
    closureFor: (file: string) => Omit<Keyed, 'key'>;
  };
  createAnalysisStore: (
    dir: string,
    index: Map<string, string>,
    options?: { fresh?: boolean },
  ) => AnalysisStore;
  createStore: (dir: string) => Store;
  runCached: (opts: {
    files: string[];
    keyer: { keyFor: (file: string) => Keyed };
    store: Store;
    execute: (files: string[]) => Promise<Run>;
    mode: 'use' | 'record' | 'off';
    verifyHits: number;
    seed: string;
  }) => Promise<Report>;
  resolveMode: (opts: {
    uncached: boolean;
    passthrough: string[];
    env: Record<string, string | undefined>;
  }) => string;
  verifyOrder: (files: string[], seed: string) => string[];
};

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

function makeRepo(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cached-tests-'));
  roots.push(root);
  write(root, files);
  return root;
}
function write(root: string, files: Record<string, string>): void {
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
}
const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: root, stdio: 'ignore' });

function keyOf(
  root: string,
  file: string,
  env: Record<string, string | undefined> = {},
): Keyed {
  const index = lib.buildFileIndex(root);
  return lib.createKeyer({ root, index, env }).keyFor(file);
}

describe('test result cache key', () => {
  const base = {
    'src/lib/b.ts': 'export const b = 1;\n',
    'src/lib/deep.ts': 'export const deep = 1;\n',
    'src/lib/c.ts': "import { deep } from './deep';\nexport const c = deep;\n",
    'src/lib/dir/index.ts': "export { c } from '../c';\n",
    'src/unrelated.ts': 'export const u = 1;\n',
    'src/a.test.ts':
      "import { b } from '@/lib/b';\nimport { c } from './lib/dir';\ntest('x', () => expect(b + c).toBe(2));\n",
  };

  it('reuses a shared cyclic closure without losing any import candidates', () => {
    const root = makeRepo({
      'src/a.test.ts': "import './shared';",
      'src/b.test.ts': "import './shared';",
      'src/shared.ts':
        "import './leaf.js'; import '@/folder'; import 'scripts/helper';",
      'src/leaf.ts': "import './shared';",
      'src/leaf.js': 'export const value = 1;',
      'src/folder/index.ts': 'export const value = 2;',
      'scripts/helper.ts': 'export const value = 3;',
    });
    const keyer = lib.createKeyer({
      root,
      index: lib.buildFileIndex(root),
      env: {},
    });
    for (const file of ['src/a.test.ts', 'src/b.test.ts']) {
      const result = keyer.keyFor(file);
      expect(result).toEqual(keyOf(root, file));
      expect(result.repoWide).toBe(false);
      expect(result.closure).toEqual(
        [
          'scripts/helper.ts',
          file,
          'src/folder/index.ts',
          'src/leaf.js',
          'src/leaf.ts',
          'src/shared.ts',
        ].sort(),
      );
    }
  });

  it('gives the closure, or the refusal, that the key is built from', () => {
    const root = makeRepo({
      'jest.setup.js': "import './config/jest/setup';",
      'config/jest/setup.js': '',
      'src/a.test.ts': "import './b'; import type { T } from './types';",
      'src/__snapshots__/a.test.ts.snap': '',
      'src/b.ts': "import './a.test'; import './b.js';",
      'src/b.js': "fs.readFileSync('data/x');",
      'src/types.ts': 'export type T = 1;',
      'data/x': '',
      'src/wide.test.ts': "import './b'; import './missing';",
      'src/env.test.ts': "import './env';",
      'src/env.ts': 'export const all = { ...process.env };',
      'src/link.test.ts': "fs.readFileSync('linked/x');",
      'linked/x': '',
      'src/gone.test.ts': "import './gone';",
      'src/gone.ts': '',
    });
    fs.symlinkSync('x', path.join(root, 'linked/link'));
    const index = lib.buildFileIndex(root);
    fs.unlinkSync(path.join(root, 'src/gone.ts'));
    const keyer = lib.createKeyer({ root, index, env: {} });

    const setup = ['config/jest/setup.js', 'jest.setup.js'];
    expect(keyer.closureFor('src/a.test.ts')).toMatchObject({
      closure: [
        ...setup,
        'src/__snapshots__/a.test.ts.snap',
        'src/a.test.ts',
        'src/b.js',
        'src/b.ts',
      ],
      domains: ['data/'],
      repoWide: false,
      why: [],
    });
    // A symlink anywhere in the repo refuses a repo-wide key.
    for (const [file, unkeyable] of [
      ['src/wide.test.ts', 'symlink linked/link inside a data domain'],
      ['src/link.test.ts', 'symlink linked/link inside a data domain'],
      ['src/env.test.ts', 'src/env.ts: uses process.env as a whole object'],
    ]) {
      expect(keyer.closureFor(file)).toEqual({ unkeyable });
      expect(keyer.keyFor(file)).toEqual({ unkeyable });
    }
    expect(() => keyer.closureFor('src/gone.test.ts')).toThrow(/ENOENT/);

    const { closure, domains, repoWide, why } =
      keyer.closureFor('src/a.test.ts');
    expect(keyer.keyFor('src/a.test.ts')).toEqual({
      key: expect.stringMatching(/^[0-9a-f]{64}$/),
      closure,
      closureSize: closure?.length,
      domains,
      repoWide,
      why,
    });
  });

  it('checks added and removed competing extensions after a shared import was visited', () => {
    const root = makeRepo({
      'src/a.test.ts': "import './shared';",
      'src/b.test.ts': "import './shared';",
      'src/shared.ts': "import './leaf';",
      'src/leaf.ts': 'export const value = 1;',
    });
    const index = lib.buildFileIndex(root);
    const keyer = lib.createKeyer({ root, index, env: {} });
    keyer.keyFor('src/a.test.ts');
    const before = keyer.keyFor('src/b.test.ts');
    write(root, { 'src/leaf.js': 'export const value = 2;' });
    const digest = lib.buildFileIndex(root).get('src/leaf.js');
    if (!digest) throw new Error('fixture digest missing');
    index.set('src/leaf.js', digest);
    const added = keyer.keyFor('src/b.test.ts');
    expect(added).toEqual(keyOf(root, 'src/b.test.ts'));
    expect(added.key).not.toBe(before.key);
    expect(added.closure).toContain('src/leaf.js');
    fs.unlinkSync(path.join(root, 'src/leaf.js'));
    index.delete('src/leaf.js');
    expect(keyer.keyFor('src/b.test.ts')).toEqual(before);
  });

  it('rechecks an initially missing shared dependency instead of retaining its miss', () => {
    const root = makeRepo({
      'src/a.test.ts': "import './shared';",
      'src/b.test.ts': "import './shared';",
      'src/shared.ts': "import './leaf';",
    });
    const index = lib.buildFileIndex(root);
    const keyer = lib.createKeyer({ root, index, env: {} });
    expect(keyer.keyFor('src/a.test.ts').repoWide).toBe(true);
    write(root, { 'src/leaf.ts': 'export const value = 1;' });
    const digest = lib.buildFileIndex(root).get('src/leaf.ts');
    if (!digest) throw new Error('fixture digest missing');
    index.set('src/leaf.ts', digest);
    const result = keyer.keyFor('src/b.test.ts');
    expect(result).toEqual(keyOf(root, 'src/b.test.ts'));
    expect(result.repoWide).toBe(false);
    expect(result.closure).toContain('src/leaf.ts');
  });

  it('resolves an alias once for all its importers until the file index changes', () => {
    const files = {
      'src/a.test.ts': "import '@/leaf'; import '@/late'; import './b';",
      'src/b.ts': "import '@/leaf'; import '@/late';",
      'src/leaf.ts': 'export const value = 1;',
      'src/leaf/index.js': 'export const value = 2;',
    };
    const root = makeRepo(files);
    const index = lib.buildFileIndex(root);
    const keyer = lib.createKeyer({ root, index, env: {} });
    const looked = jest.spyOn(index, 'has');
    const lookups = (file: string) =>
      looked.mock.calls.filter(([rel]) => rel === file).length;

    const before = keyer.keyFor('src/a.test.ts');
    expect(before).toEqual(keyOf(root, 'src/a.test.ts'));
    expect(before.closure).toEqual(Object.keys(files).sort());
    expect(before.why).toEqual([
      "unresolved import '@/late' in src/a.test.ts",
      "unresolved import '@/late' in src/b.ts",
    ]);
    expect(lookups('src/leaf.tsx')).toBe(1);
    expect(lookups('src/late.tsx')).toBe(1);

    // A missing file that appears, a second extension and a second source root.
    const added = ['src/late.ts', 'src/leaf.js', 'packages/engine/src/leaf.ts'];
    for (const file of added) {
      write(root, { [file]: 'export const value = 3;' });
      index.set(file, lib.buildFileIndex(root).get(file) ?? '');
    }
    const after = keyer.keyFor('src/a.test.ts');
    expect(after.closure).toEqual([...Object.keys(files), ...added].sort());
    expect(after.why).toEqual([]);
    expect(lookups('src/leaf.tsx')).toBe(2);

    for (const file of added) {
      fs.unlinkSync(path.join(root, file));
      index.delete(file);
    }
    expect(keyer.keyFor('src/a.test.ts')).toEqual(before);
  });

  it('scopes identical relative specifiers to their importing directory and invocation', () => {
    const root = makeRepo({
      'src/a/a.test.ts': "import './leaf';",
      'src/b/b.test.ts': "import './leaf';",
      'src/a/leaf.ts': 'export const value = 1;',
      'src/b/leaf.ts': 'export const value = 2;',
    });
    const keyer = lib.createKeyer({
      root,
      index: lib.buildFileIndex(root),
      env: {},
    });
    for (const directory of ['a', 'b']) {
      const file = `src/${directory}/${directory}.test.ts`;
      expect(keyer.keyFor(file)).toEqual(keyOf(root, file));
      expect(keyer.keyFor(file).closure).toEqual([
        file,
        `src/${directory}/leaf.ts`,
      ]);
    }
    const before = keyer.keyFor('src/a/a.test.ts').key;
    write(root, { 'src/a/leaf.ts': 'export const value = 99;' });
    expect(keyOf(root, 'src/a/a.test.ts').key).not.toBe(before);
  });

  it('changes when the test, a direct import or a transitive import changes', () => {
    const root = makeRepo(base);
    const before = keyOf(root, 'src/a.test.ts').key;
    for (const [file, text] of [
      ['src/a.test.ts', base['src/a.test.ts'] + '// edit\n'],
      ['src/lib/b.ts', 'export const b = 2;\n'],
      // via ./lib/dir (index.ts) -> ../c -> ./deep
      ['src/lib/deep.ts', 'export const deep = 2;\n'],
    ] as const) {
      write(root, { [file]: text });
      expect(keyOf(root, 'src/a.test.ts').key).not.toBe(before);
      write(root, { [file]: base[file] }); // restore
      expect(keyOf(root, 'src/a.test.ts').key).toBe(before);
    }
  });

  it('ignores files outside the closure', () => {
    const root = makeRepo(base);
    const before = keyOf(root, 'src/a.test.ts');
    write(root, { 'src/unrelated.ts': 'export const u = 99;\n' });
    expect(keyOf(root, 'src/a.test.ts').key).toBe(before.key);
    expect(before.repoWide).toBe(false);
  });

  it('includes the test file’s snapshot', () => {
    const root = makeRepo({
      ...base,
      'src/__snapshots__/a.test.ts.snap': 'exports[`x 1`] = `1`;\n',
    });
    const before = keyOf(root, 'src/a.test.ts').key;
    write(root, {
      'src/__snapshots__/a.test.ts.snap': 'exports[`x 1`] = `2`;\n',
    });
    expect(keyOf(root, 'src/a.test.ts').key).not.toBe(before);
  });

  it('keys a data read on the directory it names, and only that one', () => {
    const root = makeRepo({
      'public/data/units/a.json': '{"mass":50}',
      'docs/readme.md': 'hi',
      'src/reader.test.ts': [
        "import * as fs from 'node:fs';",
        "import * as path from 'node:path';",
        "const file = path.join(process.cwd(), 'public', 'data', 'units', 'a.json');",
        "test('reads', () => { expect(fs.readFileSync(file, 'utf8')).toContain('mass'); });",
      ].join('\n'),
    });
    const before = keyOf(root, 'src/reader.test.ts');
    expect(before.repoWide).toBe(false);
    write(root, { 'docs/readme.md': 'changed' });
    expect(keyOf(root, 'src/reader.test.ts').key).toBe(before.key);
    write(root, { 'public/data/units/a.json': '{"mass":55}' });
    expect(keyOf(root, 'src/reader.test.ts').key).not.toBe(before.key);
    // a new file in the data directory is an input too
    write(root, { 'public/data/units/a.json': '{"mass":50}' });
    expect(keyOf(root, 'src/reader.test.ts').key).toBe(before.key);
    write(root, { 'public/data/units/b.json': '{}' });
    expect(keyOf(root, 'src/reader.test.ts').key).not.toBe(before.key);
  });

  it('fails open to a whole-repo key when it reads files from a path it cannot name', () => {
    const root = makeRepo({
      'other.txt': 'x',
      'src/blind.test.ts': [
        "import * as fs from 'node:fs';",
        "test('reads', () => { fs.readFileSync(process.argv[2], 'utf8'); });",
      ].join('\n'),
    });
    const before = keyOf(root, 'src/blind.test.ts');
    expect(before.repoWide).toBe(true);
    write(root, { 'other.txt': 'y' });
    expect(keyOf(root, 'src/blind.test.ts').key).not.toBe(before.key);
  });

  it.each([
    ['dynamic require', 'const m = require(process.argv[2]);'],
    [
      'child process',
      "import { execSync } from 'node:child_process'; execSync('x');",
    ],
    ['unresolved relative import', "import './does-not-exist';"],
  ])('uses a whole-repo key for %s', (_name, body) => {
    const root = makeRepo({
      'other.txt': 'x',
      'src/t.test.ts': `${body}\ntest('x', () => {});\n`,
    });
    const before = keyOf(root, 'src/t.test.ts');
    expect(before.repoWide).toBe(true);
    write(root, { 'other.txt': 'y' });
    expect(keyOf(root, 'src/t.test.ts').key).not.toBe(before.key);
  });

  it('does not treat words in comments as loads or reads', () => {
    const root = makeRepo({
      'other.txt': 'x',
      'src/t.test.ts': [
        '/**',
        ' * legacy import (task 1.3) and readFile of nothing',
        " * import { x } from './missing';",
        ' */',
        "test('x', () => {});",
      ].join('\n'),
    });
    const before = keyOf(root, 'src/t.test.ts');
    expect(before.repoWide).toBe(false);
  });

  it('does not take a folder named only in a comment for a data input', () => {
    const root = makeRepo({
      'public/a.json': '{}',
      'scripts/tool.ts': 'export {};\n',
      'src/t.test.ts': [
        "import * as fs from 'node:fs';",
        '// Pattern taken from `scripts/tool.ts`.',
        "test('x', () => fs.readFileSync('public/a.json'));",
      ].join('\n'),
    });
    const before = keyOf(root, 'src/t.test.ts');
    expect(before.domains).toEqual(['public/']);
    write(root, { 'scripts/tool.ts': 'export const changed = 1;\n' });
    expect(keyOf(root, 'src/t.test.ts').key).toBe(before.key);
    write(root, { 'public/a.json': '{"b":1}' });
    expect(keyOf(root, 'src/t.test.ts').key).not.toBe(before.key);
  });

  it('keys on the env vars the closure reads, and refuses a bare process.env', () => {
    const root = makeRepo({
      'src/lib/flag.ts': 'export const on = process.env.FEATURE_X === "1";\n',
      'src/t.test.ts':
        "import { on } from './lib/flag';\ntest('x', () => on);\n",
      'src/bare.test.ts':
        'const env = { ...process.env };\ntest("x", () => env);\n',
    });
    const off = keyOf(root, 'src/t.test.ts', { FEATURE_X: '0' }).key;
    expect(keyOf(root, 'src/t.test.ts', { FEATURE_X: '0' }).key).toBe(off);
    expect(keyOf(root, 'src/t.test.ts', { FEATURE_X: '1' }).key).not.toBe(off);
    expect(
      keyOf(root, 'src/t.test.ts', { FEATURE_X: '0', UNRELATED: 'zzz' }).key,
    ).toBe(off);
    expect(keyOf(root, 'src/bare.test.ts').unkeyable).toMatch(/process\.env/);
  });

  it('does not change with next.config.ts, which reaches no test', () => {
    const root = makeRepo({
      ...base,
      'next.config.ts': 'export default {};\n',
    });
    const before = keyOf(root, 'src/a.test.ts').key;
    write(root, { 'next.config.ts': 'export default { a: 1 };\n' });
    expect(keyOf(root, 'src/a.test.ts').key).toBe(before);
  });

  it('changes when the lockfile or jest config changes', () => {
    const root = makeRepo({
      ...base,
      'package-lock.json': '{"a":1}',
      'jest.config.js': 'module.exports = {};\n',
    });
    const before = keyOf(root, 'src/a.test.ts').key;
    write(root, { 'package-lock.json': '{"a":2}' });
    const afterLock = keyOf(root, 'src/a.test.ts').key;
    expect(afterLock).not.toBe(before);
    write(root, { 'jest.config.js': 'module.exports = { x: 1 };\n' });
    expect(keyOf(root, 'src/a.test.ts').key).not.toBe(afterLock);
  });
});

// Each case below was a way for a stale pass to be reused (code review of the
// first version); every one must now change the key or make the file unkeyable.
describe('test result cache key: false-hit regressions', () => {
  const gitRepo = (tracked: Record<string, string>, ignore: string): string => {
    const root = makeRepo({ ...tracked, '.gitignore': ignore });
    git(root, 'init', '-q');
    git(root, 'add', '-A');
    return root;
  };

  it('hashes git-ignored data and .env files, which are inputs too', () => {
    const root = gitRepo(
      {
        'src/gen.test.ts': [
          "import * as fs from 'node:fs';",
          "import * as path from 'node:path';",
          "test('x', () => fs.readFileSync(path.join(process.cwd(), 'gen', 'data.json')));",
        ].join('\n'),
      },
      'gen/\n.env.local\n',
    );
    write(root, { 'gen/data.json': '{"a":1}', '.env.local': 'A=1' });
    const before = keyOf(root, 'src/gen.test.ts');
    expect(before.repoWide).toBe(false); // gen/ is a named directory
    write(root, { 'gen/data.json': '{"a":2}' });
    const afterData = keyOf(root, 'src/gen.test.ts').key;
    expect(afterData).not.toBe(before.key);
    write(root, { '.env.local': 'A=2' });
    expect(keyOf(root, 'src/gen.test.ts').key).not.toBe(afterData);
  });

  it('keys process.env[NAME] on a same-file string const and refuses any other computed name', () => {
    const root = makeRepo({
      'src/lib/local.ts':
        "const NAME = 'FEATURE_Z';\nexport const on = process.env[NAME] === '1';\n",
      'src/lib/consts.ts': "export const NAME = 'FEATURE_Z';\n",
      'src/lib/imported.ts':
        "import { NAME } from './consts';\nexport const on = process.env[NAME];\n",
      'src/local.test.ts':
        "import { on } from './lib/local';\ntest('x', () => on);\n",
      'src/imported.test.ts':
        "import { on } from './lib/imported';\ntest('x', () => on);\n",
    });
    const off = keyOf(root, 'src/local.test.ts', { FEATURE_Z: '0' }).key;
    expect(keyOf(root, 'src/local.test.ts', { FEATURE_Z: '1' }).key).not.toBe(
      off,
    );
    expect(keyOf(root, 'src/imported.test.ts').unkeyable).toMatch(
      /process\.env\[/,
    );
  });

  it('includes every existing candidate when an import resolves to both .js and .ts', () => {
    const root = makeRepo({
      'src/lib/x.js': 'exports.x = 1;\n',
      'src/lib/x.ts': 'export const x = 1;\n',
      'src/a.test.ts': "import { x } from './lib/x';\ntest('x', () => x);\n",
    });
    const before = keyOf(root, 'src/a.test.ts').key;
    write(root, { 'src/lib/x.js': 'exports.x = 2;\n' });
    expect(keyOf(root, 'src/a.test.ts').key).not.toBe(before);
    write(root, { 'src/lib/x.js': 'exports.x = 1;\n' });
    write(root, { 'src/lib/x.ts': 'export const x = 2;\n' });
    expect(keyOf(root, 'src/a.test.ts').key).not.toBe(before);
  });

  it('still finds an import whose braces hold a comment with parentheses', () => {
    const root = makeRepo({
      'src/dep.ts': 'export const x = 1;\n',
      'src/a.test.ts':
        "import {\n  /* comment (units) */ x,\n} from './dep';\ntest('x', () => x);\n",
    });
    const before = keyOf(root, 'src/a.test.ts').key;
    write(root, { 'src/dep.ts': 'export const x = 2;\n' });
    expect(keyOf(root, 'src/a.test.ts').key).not.toBe(before);
  });

  it('widens a __dirname read to the ancestor its parent segments reach', () => {
    const root = makeRepo({
      'src/value.txt': '1',
      'other.txt': 'x',
      'src/__tests__/read.test.ts': [
        "import * as fs from 'node:fs';",
        "import * as path from 'node:path';",
        "test('x', () => fs.readFileSync(path.join(__dirname, '../value.txt')));",
      ].join('\n'),
    });
    const before = keyOf(root, 'src/__tests__/read.test.ts');
    expect(before.repoWide).toBe(false);
    write(root, { 'other.txt': 'y' });
    expect(keyOf(root, 'src/__tests__/read.test.ts').key).toBe(before.key);
    write(root, { 'src/value.txt': '2' });
    expect(keyOf(root, 'src/__tests__/read.test.ts').key).not.toBe(before.key);
  });

  it('refuses a key when a symlink sits inside a data domain it would follow', () => {
    const root = gitRepo(
      {
        'fixtures/value.txt': '1',
        'src/link.test.ts': [
          "import * as fs from 'node:fs';",
          "import * as path from 'node:path';",
          "test('x', () => fs.readFileSync(path.join(process.cwd(), 'gen', 'link', 'value.txt')));",
        ].join('\n'),
      },
      'gen/\n',
    );
    write(root, { 'gen/anchor.txt': 'a' });
    try {
      fs.symlinkSync(
        path.join(root, 'fixtures'),
        path.join(root, 'gen', 'link'),
        'junction',
      );
    } catch {
      return; // this platform/user cannot create links: nothing to assert
    }
    expect(keyOf(root, 'src/link.test.ts').unkeyable).toMatch(/symlink/);
  });

  it.each([
    ['a concatenated literal name', "process.env['FEATURE_' + 'Z']"],
    [
      'a const initialised by a concatenation',
      "const NAME = 'FEATURE_' + 'Z';\nconst v = process.env[NAME];",
    ],
    [
      'an identifier bound twice (shadowing)',
      "const NAME = 'FEATURE_Z';\nfunction f() { let NAME = 'OTHER'; return process.env[NAME]; }",
    ],
    ['a template literal name', 'process.env[`FEATURE_${suffix}`]'],
  ])('refuses to key process.env read through %s', (_label, body) => {
    const root = makeRepo({
      'src/t.test.ts': `${body}\ntest('x', () => {});\n`,
    });
    expect(keyOf(root, 'src/t.test.ts').unkeyable).toMatch(/process\.env/);
  });

  it('keeps Jest option order and the --ci flag in the key', () => {
    const root = makeRepo({ 'src/a.test.ts': "test('x', () => {});\n" });
    const index = lib.buildFileIndex(root);
    const keyWith = (execOptions: string[]) =>
      lib
        .createKeyer({ root, index, env: {}, execOptions })
        .keyFor('src/a.test.ts').key;
    expect(keyWith(['--a', '--b'])).not.toBe(keyWith(['--b', '--a']));
    expect(keyWith(['--ci'])).not.toBe(keyWith([]));
  });

  it('sees an import whose module string follows a line comment', () => {
    const root = makeRepo({
      'src/dep.ts': 'export const x = 1;\n',
      'src/a.test.ts':
        "import { x } from // note\n  './dep';\ntest('x', () => x);\n",
    });
    const before = keyOf(root, 'src/a.test.ts').key;
    write(root, { 'src/dep.ts': 'export const x = 2;\n' });
    expect(keyOf(root, 'src/a.test.ts').key).not.toBe(before);
  });

  it('counts template-literal parent segments when widening a __dirname read', () => {
    const root = makeRepo({
      'src/value.txt': '1',
      'src/__tests__/read.test.ts': [
        "import * as fs from 'node:fs';",
        "import * as path from 'node:path';",
        "test('x', () => fs.readFileSync(path.join(__dirname, `..`, 'value.txt')));",
      ].join('\n'),
    });
    const before = keyOf(root, 'src/__tests__/read.test.ts').key;
    write(root, { 'src/value.txt': '2' });
    expect(keyOf(root, 'src/__tests__/read.test.ts').key).not.toBe(before);
  });

  it('keys on the full Node version, not just the major', () => {
    const root = makeRepo({ 'src/a.test.ts': "test('x', () => {});\n" });
    const index = lib.buildFileIndex(root);
    const keyFor = (nodeVersion: string) =>
      lib
        .createKeyer({ root, index, env: {}, nodeVersion })
        .keyFor('src/a.test.ts').key;
    expect(keyFor('22.22.0')).not.toBe(keyFor('22.22.1'));
    expect(keyFor('22.22.0')).toBe(keyFor('22.22.0'));
  });
});

// The two env-read shapes behind ~700 of the repo's ~750 formerly uncacheable
// unit files: `process.env[CONST]` where CONST is `'LITERAL' as const`, and a
// small non-exported helper `readEnv(name)` that is only called with literals.
describe('test result cache key: env reads through constants and helpers', () => {
  const testFile = (importFrom: string) =>
    `import { value } from '${importFrom}';\ntest('x', () => value);\n`;
  const keyWithEnv = (
    root: string,
    env: Record<string, string | undefined>,
    file = 'src/a.test.ts',
  ) => keyOf(root, file, env);

  it("keys process.env[X] where X is a `'LITERAL' as const` export", () => {
    const root = makeRepo({
      'src/lib/flag.ts': [
        'export const KEY =',
        "  'FEATURE_A' as const;",
        "export const value = process.env[KEY] === '1';",
      ].join('\n'),
      'src/a.test.ts': testFile('./lib/flag'),
    });
    const off = keyWithEnv(root, { FEATURE_A: '0' });
    expect(off.unkeyable).toBeUndefined();
    expect(keyWithEnv(root, { FEATURE_A: '1' }).key).not.toBe(off.key);
    expect(keyWithEnv(root, { FEATURE_A: '0', OTHER: 'x' }).key).toBe(off.key);
  });

  it.each([
    [
      'a function declaration',
      "function readEnv(name: string) { return process.env[name]; }\nexport const value = readEnv('APP_A') ?? readEnv('APP_B') ?? '0';",
    ],
    [
      'an arrow const',
      "const readEnv = (name: string): string | undefined => process.env[name];\nexport const value = readEnv('APP_A') ?? readEnv('APP_B') ?? '0';",
    ],
  ])(
    'keys a helper that reads process.env[param] (%s) on every literal it is called with',
    (_label, source) => {
      const root = makeRepo({
        'src/lib/v.ts': source,
        'src/a.test.ts': testFile('./lib/v'),
      });
      const base = keyWithEnv(root, { APP_A: '1', APP_B: '2' });
      expect(base.unkeyable).toBeUndefined();
      expect(keyWithEnv(root, { APP_A: '9', APP_B: '2' }).key).not.toBe(
        base.key,
      );
      expect(keyWithEnv(root, { APP_A: '1', APP_B: '9' }).key).not.toBe(
        base.key,
      );
      expect(
        keyWithEnv(root, { APP_A: '1', APP_B: '2', UNRELATED: 'z' }).key,
      ).toBe(base.key);
    },
  );

  it.each([
    [
      'an exported helper (another file may call it with other names)',
      "export function readEnv(name: string) { return process.env[name]; }\nexport const value = readEnv('APP_A');",
    ],
    [
      'a call with a non-literal argument',
      'function readEnv(name: string) { return process.env[name]; }\nconst which = String(Math.random());\nexport const value = readEnv(which);',
    ],
    [
      'the helper passed as a value',
      "function readEnv(name: string) { return process.env[name]; }\nexport const value = ['APP_A'].map(readEnv)[0];",
    ],
    [
      'a reassigned parameter',
      "function readEnv(name: string) { name = name + '_X'; return process.env[name]; }\nexport const value = readEnv('APP_A');",
    ],
    [
      'a helper bound twice',
      "function readEnv(name: string) { return process.env[name]; }\nconst readEnv2 = readEnv;\nfunction readEnv(other: string) { return other; }\nexport const value = readEnv('APP_A');",
    ],
    [
      'a call through a template literal',
      'function readEnv(name: string) { return process.env[name]; }\nexport const value = readEnv(`APP_${1}`);',
    ],
    // review of this change (Sol, round 1)
    [
      'a later method with its own parameter of the same name',
      "function readEnv(name: string) { return process.env[name]; }\nexport const value = readEnv('APP_A');\nexport const api = { read(name: string) { return process.env[name]; } };",
    ],
    [
      'a destructuring write to the parameter',
      "function readEnv(name: string) { [name] = name.split(':'); return process.env[name]; }\nexport const value = readEnv('APP_B:optional');",
    ],
    [
      'an inner function that shadows the parameter',
      "function readEnv(name: string) { const inner = (name: string) => process.env[name]; return inner('X'); }\nexport const value = readEnv('APP_A');",
    ],
    [
      'a default value on the parameter',
      "function readEnv(name: string = 'APP_X') { return process.env[name]; }\nexport const value = readEnv('APP_A');",
    ],
    [
      'a destructured first parameter',
      "function readEnv({ name }: { name: string }) { return process.env[name]; }\nexport const value = readEnv({ name: 'APP_A' });",
    ],
    [
      'the parameter used for something else as well',
      "function readEnv(name: string) { console.log(name); return process.env[name]; }\nexport const value = readEnv('APP_A');",
    ],
  ])('refuses a helper read it cannot follow: %s', (_label, source) => {
    const root = makeRepo({
      'src/lib/v.ts': source,
      'src/a.test.ts': testFile('./lib/v'),
    });
    expect(keyWithEnv(root, {}).unkeyable).toMatch(/process\.env\[/);
  });

  it('keys the real appVersion.ts helper on all five names it is called with', () => {
    const root = makeRepo({
      'src/constants/appVersion.ts': [
        "const FALLBACK_APP_VERSION = '0.0.0';",
        '',
        'function readEnv(name: string): string | undefined {',
        '  const value = process.env[name];',
        "  if (typeof value !== 'string') {",
        '    return undefined;',
        '  }',
        '',
        '  const trimmed = value.trim();',
        '  return trimmed.length > 0 ? trimmed : undefined;',
        '}',
        '',
        'export const APP_VERSION =',
        "  readEnv('NEXT_PUBLIC_APP_VERSION') ??",
        "  readEnv('APP_VERSION') ??",
        "  readEnv('npm_package_version') ??",
        '  FALLBACK_APP_VERSION;',
        '',
        'export const BUILD_VERSION =',
        "  readEnv('NEXT_PUBLIC_BUILD_VERSION') ??",
        "  readEnv('BUILD_VERSION') ??",
        '  APP_VERSION;',
      ].join('\n'),
      'src/a.test.ts': testFile('./constants/appVersion').replace(
        '{ value }',
        '{ APP_VERSION as value }',
      ),
    });
    const base = keyWithEnv(root, {});
    expect(base.unkeyable).toBeUndefined();
    for (const name of [
      'NEXT_PUBLIC_APP_VERSION',
      'APP_VERSION',
      'npm_package_version',
      'NEXT_PUBLIC_BUILD_VERSION',
      'BUILD_VERSION',
    ]) {
      expect(keyWithEnv(root, { [name]: '9.9.9' }).key).not.toBe(base.key);
    }
    expect(keyWithEnv(root, { UNRELATED: 'z' }).key).toBe(base.key);
  });
});

describe('type-only imports in the key', () => {
  // Jest's own transform options (jest.config.js sharedTransform).
  const swc = require('@swc/core') as {
    transformSync: (code: string, options: object) => { code: string };
  };
  const compile = (code: string) =>
    swc.transformSync(code, {
      filename: 'file.ts',
      jsc: {
        parser: { syntax: 'typescript', tsx: true, decorators: false },
        transform: { react: { runtime: 'automatic' } },
        target: 'es2022',
      },
      module: { type: 'commonjs' },
    }).code;

  const repoFor = (line: string) => ({
    'src/dep.ts': 'export const v = 1;\nexport type T = number;\n',
    'src/t.test.ts': `${line}\ntest('x', () => {});\n`,
  });
  const keyAfterDepEdit = (line: string) => {
    const root = makeRepo(repoFor(line));
    const before = keyOf(root, 'src/t.test.ts');
    write(root, {
      'src/dep.ts': 'export const v = 2;\nexport type T = string;\n',
    });
    return { before, after: keyOf(root, 'src/t.test.ts') };
  };

  // Each of these is erased by @swc/jest without loading './dep'.
  it.each([
    ['import type { named }', "import type { T } from './dep';"],
    ['import type default', "import type D from './dep';"],
    ['import type namespace', "import type * as ns from './dep';"],
    [
      'multiline import type with a comment',
      "import type {\n  // a note\n  T,\n} from './dep';",
    ],
    ['export type { named } from', "export type { T } from './dep';"],
    ['export type * from', "export type * from './dep';"],
    ['export type * as ns from', "export type * as ns from './dep';"],
    [
      'import().Name annotation',
      "export const f = (x: import('./dep').T): import('./dep').T => x;",
    ],
    [
      'typeof import in a type alias',
      "export type R = typeof import('./dep');",
    ],
    [
      'typeof import in a generic argument',
      "export const m: Array<typeof import('./dep')> = [];",
    ],
    [
      'typeof import after as',
      "export const g = {} as unknown as typeof import('./dep');",
    ],
    [
      'typeof import in a union',
      "export type U = string | typeof import('./dep').v;",
    ],
    [
      'typeof import in an annotation',
      "export interface I { readonly m: typeof import('./dep'); }",
    ],
    ['keyof typeof import', "export type K = keyof typeof import('./dep');"],
    [
      'typeof import in a parameter annotation',
      "export function f(x: typeof import('./dep')) { return x; }",
    ],
    [
      'import().Name in a return type',
      "export function f(): Promise<import('./dep').T> { return null as never; }",
    ],
    [
      'typeof import as a later generic argument',
      "export type P = Record<string, typeof import('./dep')>;",
    ],
    ['import type = require', "import type X = require('./dep');"],
    // ordinary uses of jest / require are not loader escapes
    [
      'with jest.fn and a jest.Mock type in the file',
      "import type { T } from './dep';\nconst fn = jest.fn();\nexport const w: jest.Mock = fn;",
    ],
    [
      'with typeof require in a type',
      "import type { T } from './dep';\nexport type R = typeof require;",
    ],
    [
      'with a direct require of another module',
      "import type { T } from './dep';\nconst fs = require('node:fs');\nexport const r = fs;",
    ],
    [
      'with module.require of another module by literal',
      "import type { T } from './dep';\nexport const r = module.require('node:fs');",
    ],
    [
      'with require.resolve of another module',
      "import type { T } from './dep';\nexport const r = require.resolve('node:fs');",
    ],
    [
      'with a jest loader on another module',
      "import type { T } from './dep';\nconst other = jest.requireActual('node:fs');\nexport const r = other;",
    ],
  ])('does not follow %s', (_name, line) => {
    expect(compile(`${line}\nexport const w = 1;\n`)).not.toContain('./dep');
    const { before, after } = keyAfterDepEdit(line);
    expect(before.repoWide).toBe(false);
    expect(after.key).toBe(before.key);
  });

  // Value, mixed and ambiguous forms stay dependencies (fail open).
  it.each([
    ['a value import', "import { v } from './dep'; void v;"],
    [
      'a mixed import { type T, v }',
      "import { type T, v } from './dep'; void v;",
    ],
    [
      'an inline-type-only import { type T }',
      "import { type T } from './dep'; export type X = T;",
    ],
    ['a default import named type', "import type from './dep'; void type;"],
    ['a default import named types', "import types from './dep'; void types;"],
    [
      'a default import named type beside names',
      "import type, { v } from './dep'; void v;",
    ],
    ['export * from', "export * from './dep';"],
    ['export { v } from', "export { v } from './dep';"],
    ['export type in a value re-export', "export { type T, v } from './dep';"],
    [
      'a dynamic import in an expression',
      "const load = () => import('./dep');",
    ],
    ['import().then', "void import('./dep').then((m) => m.v);"],
    ['await import()', "const run = async () => { await import('./dep'); };"],
    [
      'await import().Name',
      "const run = async () => (await import('./dep').T);",
    ],
    ['import().name (lower case)', "export const m = import('./dep').v;"],
    ['import().Name( called', "export const m = import('./dep').T();"],
    [
      'typeof import in a value position',
      "export const t = typeof import('./dep');",
    ],
    ['require()', "const m = require('./dep'); void m;"],
    [
      'jest.mock beside import type',
      "import type { T } from './dep';\njest.mock('./dep');",
    ],
    [
      'the same module as a type and as a value',
      "import type { T } from './dep';\nimport { v } from './dep';\nvoid v;",
    ],
    // Sol round 1 on #2730: text that only looks like a type-only import
    [
      'a value import after a string that starts "import type {"',
      "const prefix = 'import type {';\nimport { v } from './dep';\nexport const result = prefix + v;",
    ],
    [
      'a value re-export after a string that starts "export type {"',
      "const prefix = 'export type {';\nexport { v } from './dep';\nvoid prefix;",
    ],
    [
      'typeof import as an object literal value',
      "export const status = { moduleType: typeof import('./dep') };",
    ],
    [
      'typeof import in a ternary',
      "export const t = Math.random() ? 1 : typeof import('./dep');",
    ],
    ['typeof import after ||', "export const t = 0 || typeof import('./dep');"],
    ['typeof import after &&', "export const t = 1 && typeof import('./dep');"],
    ['void import().Name', "void import('./dep').Foo;"],
    // Sol round 2 on #2730: loader calls the textual patterns cannot see
    [
      'jest.requireActual with a generic typeof import',
      "const dep = jest.requireActual<typeof import('./dep')>('./dep');\nexport const w = dep.v;",
    ],
    [
      'jest.requireActual with a generic and a template literal',
      "const dep = jest.requireActual<typeof import('./dep')>(`./dep`);\nexport const w = dep.v;",
    ],
    // Sol round 4 on #2730: a loader that escapes as a value
    [
      'an aliased loader called with a computed argument',
      "import type { T } from './dep';\nconst load = require;\nconst p = ['.', 'dep'].join('/');\nexport const result = load(p);",
    ],
    [
      'require passed to map',
      "import type { T } from '@/dep';\nexport const r = ['./dep'].map(require);",
    ],
    [
      'require passed to Reflect.apply',
      "import type { T } from '@/dep';\nexport const r = Reflect.apply(require, null, ['./dep']);",
    ],
    [
      'createRequire(...)(computed)',
      "import type { T } from '@/dep';\nimport { createRequire } from 'node:module';\nconst req = createRequire(import.meta.url);\nexport const r = req(['.', 'dep'].join('/'));",
    ],
    [
      'a destructured jest loader',
      "import type { T } from '@/dep';\nconst { requireActual } = jest;\nexport const r = requireActual(['.', 'dep'].join('/'));",
    ],
    // Sol round 5 on #2730: a `require` member used as a value or by a computed key
    [
      'module.require.bind(module) then a computed call',
      "import type { T } from './dep';\nconst load = module.require.bind(module);\nconst p = ['.', 'dep'].join('/');\nexport const result = load(p);",
    ],
    [
      "module['require'] with a computed argument",
      "import type { T } from './dep';\nexport const r = module['require'](['.', 'dep'].join('/'));",
    ],
    [
      'globalThis.require taken as a value',
      "import type { T } from './dep';\nconst r = globalThis.require;\nexport const m = r(['.', 'dep'].join('/'));",
    ],
    [
      'module.require with a computed argument',
      "import type { T } from './dep';\nexport const r = module.require(['.', 'dep'].join('/'));",
    ],
    [
      'eval',
      "import type { T } from './dep';\nexport const r = eval(\"require('./dep')\");",
    ],
    // Sol round 3 on #2730: the loader names the module with a different spelling
    [
      'a generic loader whose argument spells the module differently (@/ vs ./)',
      "const dep = jest.requireActual<typeof import('@/dep')>('./dep');\nexport const w = dep.v;",
    ],
    [
      'a generic loader whose argument adds the extension',
      "const dep = jest.requireActual<typeof import('./dep')>('./dep.ts');\nexport const w = dep.v;",
    ],
    [
      'a generic loader with a computed argument',
      "const p = ['.', 'dep'].join('/');\nconst dep = jest.requireActual<typeof import('./dep')>(p);\nexport const w = dep.v;",
    ],
    [
      'an aliased loader next to a type import of the same file',
      "import type { T } from './dep';\nconst load = require;\nexport const m = load('./dep.ts');",
    ],
    [
      'a generic loader with no type import at all (a gap on main too)',
      "const dep = jest.requireActual<{ v: number }>('./dep');\nexport const w = dep.v;",
    ],
    [
      'jest.mock with a generic factory type',
      "jest.mock<typeof import('./dep')>('./dep', () => ({ v: 1 }));",
    ],
    [
      'a type import beside new URL(spec, import.meta.url)',
      "import type { T } from './dep';\nexport const u = new URL('./dep', import.meta.url);",
    ],
    [
      'a type import beside a template-literal jest.mock',
      // built in two pieces: b14FogContainment scans every test file's text for
      // a mock call with a non-quoted path and would read this fixture as one
      "import type { T } from './dep';\njest" + '.mock(`./dep`);',
    ],
    [
      'a type import beside a plain string equal to the specifier',
      "import type { T } from './dep';\nexport const name = './dep';",
    ],
    [
      'a type import of a specifier named in a type literal',
      "import type { T } from './dep';\nexport type Name = './dep';",
    ],
    [
      'a type import repeated in a string',
      "import type { T } from './dep';\nexport const s = \"import type { T } from './dep'\";",
    ],
    [
      'a type import repeated in a comment',
      "import type { T } from './dep';\n// import type { T } from './dep'\nexport const s = 1;",
    ],
  ])('still follows %s', (_name, line) => {
    const { before, after } = keyAfterDepEdit(line);
    expect(after.key).not.toBe(before.key);
  });

  it('drops nothing when the file does not parse', () => {
    const { before, after } = keyAfterDepEdit(
      "import type { T } from './dep';\nconst = ;\n",
    );
    expect(after.key).not.toBe(before.key);
  });

  it('drops nothing when @swc/core cannot be loaded', () => {
    const line = "import type { T } from './dep';";
    const root = makeRepo(repoFor(line));
    jest.isolateModules(() => {
      jest.doMock('@swc/core', () => {
        throw new Error('not installed');
      });
      const bare = require('../jest/cached-tests.js') as typeof lib;
      const key = () =>
        bare
          .createKeyer({ root, index: bare.buildFileIndex(root), env: {} })
          .keyFor('src/t.test.ts').key;
      const before = key();
      write(root, { 'src/dep.ts': 'export type T = string;\n' });
      expect(key()).not.toBe(before);
    });
    jest.dontMock('@swc/core');
  });

  it('does not let a type-only import of a missing module force a whole-repo key', () => {
    const root = makeRepo({
      'other.txt': 'x',
      'src/t.test.ts':
        "import type { Ghost } from './generated/ghost';\ntest('x', () => {});\n",
    });
    const before = keyOf(root, 'src/t.test.ts');
    expect(before.repoWide).toBe(false);
    write(root, { 'other.txt': 'y' });
    expect(keyOf(root, 'src/t.test.ts').key).toBe(before.key);
    // the same import as a value is an unresolved relative import: whole repo
    write(root, {
      'src/t.test.ts':
        "import { Ghost } from './generated/ghost';\ntest('x', () => Ghost);\n",
    });
    expect(keyOf(root, 'src/t.test.ts').repoWide).toBe(true);
  });
});

describe('saved analyses', () => {
  const test = 'src/a.test.ts';
  const repo = {
    [test]: "import './dep';\n",
    'src/dep.ts': "import './leaf';\nexport const mode = process.env.MODE;\n",
    'src/leaf.ts': 'export const leaf = 1;\n',
    'src/other.ts': 'export const other = 1;\n',
  };

  /** The key of the test with the analyses saved under .cache, and the saved file. */
  function keyWithStore(
    root: string,
    options: { fresh?: boolean; afterIndex?: () => void } = {},
  ) {
    const dir = path.join(root, '.cache');
    const index = lib.buildFileIndex(root, '.cache/');
    const analyses = lib.createAnalysisStore(dir, index, options);
    options.afterIndex?.();
    const env = { MODE: 'x' };
    const keyed = lib.createKeyer({ root, index, env, analyses }).keyFor(test);
    analyses.save();
    const plain = lib.createKeyer({ root, index, env }).keyFor(test);
    return { keyed, plain, file: path.join(dir, 'analysis.json') };
  }
  /** Make the saved entry of src/dep.ts wrong, so that only a reuse can show it. */
  function plantWrongEntry(file: string, change: Record<string, unknown> = {}) {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    saved.files['src/dep.ts'].info.specs = ['./other'];
    fs.writeFileSync(file, JSON.stringify({ ...saved, ...change }));
  }

  it('gives the same key as reading every file, before and after a change', () => {
    const root = makeRepo(repo);
    const first = keyWithStore(root);
    expect(first.keyed).toEqual(first.plain);
    const second = keyWithStore(root);
    expect(second.keyed).toEqual(first.keyed);
    write(root, { 'src/dep.ts': "import './other';\n" });
    const third = keyWithStore(root);
    expect(third.keyed).toEqual(third.plain);
    expect(third.keyed.closure).toContain('src/other.ts');
  });

  it('reuses an entry only for the same content and the same version of this script', () => {
    const root = makeRepo(repo);
    const { file } = keyWithStore(root);
    plantWrongEntry(file);
    expect(keyWithStore(root).keyed.closure).toContain('src/other.ts');
    plantWrongEntry(file, { version: 'older' });
    expect(keyWithStore(root).keyed.closure).not.toContain('src/other.ts');
    plantWrongEntry(file);
    write(root, { 'src/dep.ts': `${repo['src/dep.ts']}// changed\n` });
    expect(keyWithStore(root).keyed.closure).not.toContain('src/other.ts');
  });

  it('does not keep the analysis of a file edited after the index was built', () => {
    const root = makeRepo(repo);
    keyWithStore(root, {
      afterIndex: () => write(root, { 'src/dep.ts': '// no import\n' }),
    });
    write(root, { 'src/dep.ts': repo['src/dep.ts'] });
    const { keyed, plain } = keyWithStore(root);
    expect(keyed).toEqual(plain);
    expect(keyed.closure).toContain('src/leaf.ts');
  });

  it('keeps the entries of tracked files, whose digest is a git blob id', () => {
    const root = makeRepo({ ...repo, '.gitignore': '.cache/\n' });
    git(root, 'init', '-q');
    git(root, 'add', '-A');
    const { file } = keyWithStore(root);
    plantWrongEntry(file);
    expect(keyWithStore(root).keyed.closure).toContain('src/other.ts');
  });

  it('replaces what is saved in a fresh run', () => {
    const root = makeRepo(repo);
    const { keyed, file } = keyWithStore(root);
    plantWrongEntry(file);
    expect(keyWithStore(root, { fresh: true }).keyed).toEqual(keyed);
    expect(keyWithStore(root).keyed).toEqual(keyed);
  });

  it('does not keep the analysis of a symlink, whose digest is not that of its text', () => {
    const root = makeRepo({
      [test]: repo[test],
      'src/target.txt': "import './leaf';\n",
      'src/leaf.ts': repo['src/leaf.ts'],
      'src/other.ts': repo['src/other.ts'],
      '.gitignore': '.cache/\n',
    });
    fs.symlinkSync('target.txt', path.join(root, 'src/dep.ts'));
    git(root, 'init', '-q');
    git(root, 'add', '-A');
    const { file } = keyWithStore(root);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')).files;
    expect(Object.keys(saved)).toEqual(
      expect.arrayContaining([test, 'src/leaf.ts']),
    );
    expect(saved).not.toHaveProperty(['src/dep.ts']);
    write(root, { 'src/target.txt': "import './other';\n" });
    expect(keyWithStore(root).keyed.closure).toContain('src/other.ts');
  });

  it('keeps nothing when the parser cannot be loaded', () => {
    const root = makeRepo({ ...repo, [test]: "void import('./dep');\n" });
    jest.isolateModules(() => {
      jest.doMock('@swc/core', () => {
        throw new Error('no native binding');
      });
      const bare = require('../jest/cached-tests.js') as typeof lib;
      const index = bare.buildFileIndex(root, '.cache/');
      const dir = path.join(root, '.cache');
      const analyses = bare.createAnalysisStore(dir, index);
      bare.createKeyer({ root, index, env: {}, analyses }).keyFor(test);
      analyses.save();
      expect(fs.existsSync(path.join(dir, 'analysis.json'))).toBe(false);
    });
    jest.dontMock('@swc/core');
  });

  it('keeps a folder that a test reads, also one added later', () => {
    const root = makeRepo({
      [test]:
        "import * as fs from 'node:fs';\nfs.readFileSync('data1/x.json');\nfs.readFileSync('data2/x.json');\n",
      'data1/x.json': '1',
    });
    keyWithStore(root);
    expect(keyWithStore(root).keyed.domains).toEqual(['data1/']);
    write(root, { 'data2/x.json': '2' });
    expect(keyWithStore(root).keyed.domains).toEqual(['data1/', 'data2/']);
  });

  it('reads every file when the saved file is damaged', () => {
    const root = makeRepo(repo);
    const { keyed, file } = keyWithStore(root);
    fs.writeFileSync(file, '{"version":');
    expect(keyWithStore(root).keyed).toEqual(keyed);
  });
});

describe('runCached', () => {
  const files = ['src/a.test.ts', 'src/b.test.ts', 'src/c.test.ts'];
  const repo = {
    'src/lib/shared.ts': 'export const s = 1;\n',
    'src/lib/solo.ts': 'export const o = 1;\n',
    'src/a.test.ts': "import { s } from './lib/shared';\ntest('a', () => s);\n",
    'src/b.test.ts': "import { s } from './lib/shared';\ntest('b', () => s);\n",
    'src/c.test.ts': "import { o } from './lib/solo';\ntest('c', () => o);\n",
  };

  function setup() {
    const root = makeRepo(repo);
    const storeDir = path.join(root, '.cache');
    const calls: string[][] = [];
    const outcome = new Map<string, 'passed' | 'failed' | 'focused'>();
    // Files that get no result line from Jest.
    const silent = new Set<string>();
    // Jest can report every suite as passed and still exit non-zero (obsolete
    // snapshot under --ci, coverage threshold); `forceExit` simulates that.
    const knobs = { forceExit: null as number | null, explained: false };
    const execute = async (run: string[]): Promise<Run> => {
      calls.push(run);
      const results = new Map<string, 'passed' | 'failed' | 'focused'>();
      for (const file of run)
        if (!silent.has(file)) results.set(file, outcome.get(file) ?? 'passed');
      const failed = [...results.values()].includes('failed');
      return {
        exitCode: knobs.forceExit ?? (failed ? 1 : 0),
        results,
        explained: knobs.explained,
      };
    };
    const go = (
      overrides: Partial<{
        mode: 'use' | 'record' | 'off';
        verifyHits: number;
        seed: string;
        keyer: { keyFor: (file: string) => Keyed };
      }> = {},
    ) =>
      lib.runCached({
        files,
        keyer:
          overrides.keyer ??
          lib.createKeyer({
            root,
            index: lib.buildFileIndex(root, '.cache/'),
            env: {},
          }),
        store: lib.createStore(storeDir),
        execute,
        mode: overrides.mode ?? 'use',
        verifyHits: overrides.verifyHits ?? 0,
        seed: overrides.seed ?? 's',
      });
    return { root, calls, outcome, silent, knobs, go };
  }

  it('skips every file on a second identical run', async () => {
    const { calls, go } = setup();
    const first = await go();
    expect(first.hits).toBe(0);
    expect(calls).toEqual([files]);
    const second = await go();
    expect(second).toMatchObject({ hits: 3, executed: 0, exitCode: 0 });
    expect(calls).toHaveLength(1); // jest not invoked again
  });

  it('reports the key of every pass it reused or recorded', async () => {
    const { root, go } = setup();
    const first = await go();
    expect(first.passes?.map((pass) => pass.file)).toEqual(files);
    write(root, { 'src/lib/solo.ts': 'export const o = 2;\n' });
    const second = await go(); // a and b reused, c recorded under a new key
    expect(second).toMatchObject({ hits: 2, executed: 1 });
    expect(second.passes?.map((pass) => pass.file)).toEqual(files);
    expect(second.passes?.slice(0, 2)).toEqual(first.passes?.slice(0, 2));
    expect(second.passes?.[2].key).not.toBe(first.passes?.[2].key);
  });

  it.each([
    ['a test fails', { c: 'failed', forceExit: null, verifyHits: 0 }],
    ['Jest exits non-zero', { c: 'passed', forceExit: 1, verifyHits: 0 }],
    ['a reused pass is stale', { c: 'failed', forceExit: null, verifyHits: 3 }],
  ] as const)(
    'reports no pass when %s',
    async (_, { c, forceExit, verifyHits }) => {
      const { outcome, knobs, go } = setup();
      if (verifyHits > 0) await go();
      outcome.set('src/c.test.ts', c);
      knobs.forceExit = forceExit;
      const report = await go({ verifyHits });
      expect(report.exitCode).not.toBe(0);
      expect(report.passes).toBeUndefined();
    },
  );

  it('re-runs exactly the files whose inputs changed', async () => {
    const { root, calls, go } = setup();
    await go();
    write(root, { 'src/lib/shared.ts': 'export const s = 2;\n' });
    const report = await go();
    expect(report).toMatchObject({ hits: 1, executed: 2 });
    expect(calls[1].sort()).toEqual(['src/a.test.ts', 'src/b.test.ts']);
  });

  it('never records or skips a file that failed, and records nothing from a failing run', async () => {
    const { outcome, calls, go } = setup();
    outcome.set('src/b.test.ts', 'failed');
    const first = await go();
    expect(first.exitCode).toBe(1);
    outcome.delete('src/b.test.ts');
    // The failing run exited non-zero, so even its passing files were not
    // recorded (Jest cannot tell us which of them the non-zero exit concerns).
    const second = await go();
    expect(second).toMatchObject({ hits: 0, executed: 3, exitCode: 0 });
    expect(calls[1]).toEqual(files);
    // the clean run did record them
    expect(await go()).toMatchObject({ hits: 3, executed: 0 });
  });

  it('keeps the passes of a run that only failed tests explain, but not for main to reuse', async () => {
    const { calls, outcome, knobs, go } = setup();
    outcome.set('src/c.test.ts', 'failed');
    knobs.explained = true;
    const first = await go();
    expect(first.exitCode).toBe(1);
    expect(first.passes).toBeUndefined();
    outcome.clear();
    expect(await go()).toMatchObject({ hits: 2, executed: 1, exitCode: 0 });
    expect(calls[1]).toEqual(['src/c.test.ts']);
  });

  it('record mode runs everything even with hits, and keeps recording', async () => {
    const { calls, go } = setup();
    await go();
    const recorded = await go({ mode: 'record' });
    expect(recorded).toMatchObject({ hits: 0, executed: 3 });
    expect(calls).toHaveLength(2);
    expect(await go()).toMatchObject({ hits: 3, executed: 0 });
  });

  it('forgets a pass once the same file fails with the same inputs', async () => {
    const { calls, outcome, go } = setup();
    await go();
    outcome.set('src/c.test.ts', 'failed');
    await go({ mode: 'record' });
    outcome.clear();
    expect(await go()).toMatchObject({ hits: 2, executed: 1 });
    expect(calls[2]).toEqual(['src/c.test.ts']);
  });

  it('keeps a pass when a later run only skipped some of its tests', async () => {
    const { outcome, go } = setup();
    await go();
    outcome.set('src/c.test.ts', 'focused');
    await go({ mode: 'record' });
    expect(await go()).toMatchObject({ hits: 3, executed: 0 });
  });

  it('fails a run that has no result for a file it asked for', async () => {
    const { silent, go } = setup();
    silent.add('src/b.test.ts');
    const report = await go();
    expect(report.exitCode).toBe(1);
    expect(report.passes).toBeUndefined();
  });

  it('verify-hits re-runs a sample of hits and passes when they still pass', async () => {
    const { calls, go } = setup();
    await go();
    const report = await go({ verifyHits: 2 });
    expect(report.verified).toHaveLength(2);
    expect(report.stale).toEqual([]);
    expect(report.exitCode).toBe(0);
    expect(calls[1]).toEqual(report.verified); // sampled files really re-ran
  });

  it('verify-hits catches a planted wrong cached result and evicts it', async () => {
    const { outcome, go } = setup();
    await go(); // everything recorded as a pass
    // The inputs did not change, so the key still hits; but the file now fails
    // (a hidden input the key cannot see). Sampling must notice.
    outcome.set('src/c.test.ts', 'failed');
    const report = await go({ verifyHits: 3 });
    expect(report.stale).toContain('src/c.test.ts');
    expect(report.exitCode).not.toBe(0);
    // The verification run exited non-zero, so every sampled entry is evicted
    // (not only the failing file): the next run executes them all again.
    outcome.delete('src/c.test.ts');
    const next = await go();
    expect(next).toMatchObject({ hits: 0, executed: 3, exitCode: 0 });
  });

  it('records nothing from a run that exited non-zero, even if every suite reported passed', async () => {
    const { knobs, go, calls } = setup();
    knobs.forceExit = 1; // e.g. an obsolete snapshot under --ci
    const first = await go();
    expect(first.exitCode).toBe(1);
    knobs.forceExit = null;
    const second = await go();
    expect(second).toMatchObject({ hits: 0, executed: 3, exitCode: 0 });
    expect(calls).toHaveLength(2);
  });

  it('treats a verification run that exits non-zero as stale and evicts the sampled entries', async () => {
    const { knobs, go } = setup();
    await go(); // recorded
    knobs.forceExit = 1; // every suite "passes" but the run fails
    const report = await go({ verifyHits: 2 });
    expect(report.stale).toHaveLength(2);
    expect(report.exitCode).not.toBe(0);
    knobs.forceExit = null;
    const next = await go();
    expect(next).toMatchObject({ hits: 1, executed: 2 });
  });

  it('a rejected entry stays rejected when a seed with its pass is restored first', async () => {
    // CI restores main's seed and then the PR's own entries into one
    // directory; extracting the PR's archive cannot delete files, so an
    // eviction must be a file that overwrites main's pass, not a deletion.
    const { root, outcome, go } = setup();
    const storeDir = path.join(root, '.cache');
    await go(); // every file recorded as a pass
    const mainSeed = path.join(root, 'main-seed');
    fs.cpSync(storeDir, mainSeed, { recursive: true });
    outcome.set('src/c.test.ts', 'failed'); // a hidden input breaks c
    expect((await go({ verifyHits: 3 })).stale).toContain('src/c.test.ts');
    const prEntries = path.join(root, 'pr-entries');
    fs.cpSync(storeDir, prEntries, { recursive: true });
    fs.rmSync(storeDir, { recursive: true });
    fs.cpSync(mainSeed, storeDir, { recursive: true }); // restore main first
    fs.cpSync(prEntries, storeDir, { recursive: true }); // then the PR's
    const next = await go(); // no sampling: only the store decides
    expect(next.exitCode).not.toBe(0);
    expect(next.executed).toBe(3);
  });

  it("mode 'off' neither reads nor writes the cache", async () => {
    const { go } = setup();
    const off = await go({ mode: 'off' });
    expect(off).toMatchObject({ hits: 0, executed: 3, exitCode: 0 });
    // nothing was recorded: a 'use' run now executes everything
    expect(await go()).toMatchObject({ hits: 0, executed: 3 });
    // and 'off' ignores entries that exist
    expect(await go({ mode: 'off' })).toMatchObject({ hits: 0, executed: 3 });
  });

  it('fails open: a keying error means the file runs', async () => {
    const { go, calls } = setup();
    const exploding = {
      keyFor: (file: string): Keyed => {
        if (file === 'src/b.test.ts') throw new Error('boom');
        return { key: `k-${file}` };
      },
    };
    await go({ keyer: exploding });
    const report = await go({ keyer: exploding });
    expect(report.executed).toBe(1);
    expect(calls[1]).toEqual(['src/b.test.ts']);
  });

  it('runs unkeyable files every time', async () => {
    const { go, calls } = setup();
    const keyer = {
      keyFor: (file: string): Keyed =>
        file === 'src/a.test.ts'
          ? { unkeyable: 'reads process.env' }
          : { key: `k-${file}` },
    };
    await go({ keyer });
    await go({ keyer });
    expect(calls[1]).toEqual(['src/a.test.ts']);
  });
});

describe('cache mode and sampling', () => {
  it.each([
    [{ uncached: true, passthrough: [], env: {} }, 'record'],
    [{ uncached: false, passthrough: ['--coverage'], env: {} }, 'record'],
    [
      {
        uncached: false,
        passthrough: [],
        env: { GITHUB_EVENT_NAME: 'schedule' },
      },
      'record',
    ],
    [
      {
        uncached: false,
        passthrough: [],
        env: { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main' },
      },
      'use',
    ],
    [
      {
        uncached: false,
        passthrough: [],
        env: { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/feature' },
      },
      'use',
    ],
    [
      {
        uncached: false,
        passthrough: ['--ci'],
        env: { GITHUB_EVENT_NAME: 'pull_request' },
      },
      'use',
    ],
    [
      {
        uncached: false,
        passthrough: ['--ci', '--maxWorkers=4'],
        env: { GITHUB_EVENT_NAME: 'pull_request' },
      },
      'use',
    ],
    // options that select extra inputs or change results: not cached at all
    [
      {
        uncached: false,
        passthrough: ['--setupFilesAfterEnv=./extra.js'],
        env: {},
      },
      'off',
    ],
    [{ uncached: false, passthrough: ['--testTimeout=1'], env: {} }, 'off'],
    [{ uncached: true, passthrough: ['--injectGlobals'], env: {} }, 'off'],
  ])('resolveMode %#', (input, expected) => {
    expect(lib.resolveMode(input)).toBe(expected);
  });

  it('samples deterministically per seed and differently across seeds', () => {
    const files = Array.from({ length: 30 }, (_, i) => `f${i}`);
    expect(lib.verifyOrder(files, 'run1:1')).toEqual(
      lib.verifyOrder(files, 'run1:1'),
    );
    expect(lib.verifyOrder(files, 'run1:1')).not.toEqual(
      lib.verifyOrder(files, 'run2:1'),
    );
    expect([...lib.verifyOrder(files, 'run1:1')].sort()).toEqual(
      [...files].sort(),
    );
  });
});

describe('result stores inside the repo never feed the keys', () => {
  // CI runs two cached-tests invocations in one job (unit, then corpus), each
  // with its own --cache-dir in the checkout. A whole-repo key (here: a read
  // from a path the scanner cannot name) covers every indexed file, so a
  // store that entered the index would change that key on every run.
  const blind = [
    "import * as fs from 'node:fs';",
    "test('reads', () => { fs.readFileSync(process.argv[2], 'utf8'); });",
  ].join('\n');

  it.each([
    ['an untracked store', 'git', ''],
    ['a git-ignored store', 'git', '.jest-result-cache-corpus/\n'],
    ['a store without a git index', 'none', ''],
  ])('%s does not change any key', (_name, vcs, ignore) => {
    const root = makeRepo({
      'other.txt': 'x',
      'src/blind.test.ts': blind,
      '.gitignore': `.jest-result-cache/\n${ignore}`,
    });
    if (vcs === 'git') {
      git(root, 'init', '-q');
      git(root, 'add', '-A');
    }
    const own = '.jest-result-cache/';
    const key = () =>
      lib
        .createKeyer({ root, index: lib.buildFileIndex(root, own), env: {} })
        .keyFor('src/blind.test.ts');
    lib.createStore(path.join(root, '.jest-result-cache'));
    const before = key();
    expect(before.repoWide).toBe(true);
    // another invocation's store appears, then gains entries
    const other = lib.createStore(path.join(root, '.jest-result-cache-corpus'));
    expect(key().key).toBe(before.key);
    other.put('ab'.repeat(32), { file: 'src/corpus.test.ts' });
    expect(key().key).toBe(before.key);
    // a real input still moves the key
    write(root, { 'other.txt': 'y' });
    expect(key().key).not.toBe(before.key);
  });
});

describe('the Jest transform cache of a CI job', () => {
  it('is ignored by git and never read for a key', () => {
    const root = makeRepo({
      'src/a.test.ts':
        "import * as fs from 'node:fs';\nfs.readFileSync(process.argv[2]);\n",
      '.gitignore': fs.readFileSync(
        path.join(__dirname, '../../.gitignore'),
        'utf8',
      ),
    });
    execFileSync('git', ['init', '-q'], { cwd: root });
    const before = lib.buildFileIndex(root);
    write(root, { '.jest-cache/haste/ab/entry': 'compiled' });
    const after = lib.buildFileIndex(root);
    expect(after.has('src/a.test.ts')).toBe(true);
    expect([...after]).toEqual([...before]);
  });
});

describe('result store', () => {
  it('returns null for a missing or corrupt entry and prunes by age', () => {
    const root = makeRepo({});
    const store = lib.createStore(path.join(root, 'store'));
    expect(store.get('ab12')).toBeNull();
    store.put('abcdef', { file: 'x' });
    expect(store.get('abcdef')).toMatchObject({ file: 'x', key: 'abcdef' });
    fs.writeFileSync(path.join(root, 'store', 'ab', 'abcdef.json'), '{corrupt');
    expect(store.get('abcdef')).toBeNull();
    store.put('abcdef', { file: 'x' });
    const old = new Date(Date.now() - 30 * 86400000);
    fs.utimesSync(path.join(root, 'store', 'ab', 'abcdef.json'), old, old);
    expect(store.prune(14)).toBe(1);
    expect(store.get('abcdef')).toBeNull();
  });
});

describe('test result cache key: generated outputs are not inputs', () => {
  // A test run writes the SQLite database, a validation report and
  // scenario-pack output into the tree. They are git-ignored, so the index hashed them,
  // and every local run changed the next run's keys (639 of 3,163 unit keys). A fresh
  // checkout, which is what CI keys, has none of them.
  const files = {
    'package.json': '{}',
    'scripts/real.json': '{"a":1}',
    'src/reader.test.ts':
      "import * as fs from 'fs';\n" +
      "test('x', () => fs.readFileSync(process.cwd() + '/data/app.db'));\n" +
      "test('y', () => fs.readFileSync('scripts/real.json'));\n",
  };
  // tracking is known only with git, so the filter applies only to a git checkout
  const repo = () => {
    const root = makeRepo(files);
    git(root, 'init', '-q');
    git(root, 'add', '-A');
    return root;
  };

  it('drops nothing when git cannot say what is tracked', () => {
    const root = makeRepo(files); // no git repository
    write(root, { 'data/tracked.db': 'v0' });
    const keys = ['v1', 'v2'].map((text) => {
      write(root, { 'data/tracked.db': text });
      return keyOf(root, 'src/reader.test.ts').key;
    });
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('ignores the app database, the validation report and recapture output', () => {
    const root = repo();
    const before = keyOf(root, 'src/reader.test.ts');
    write(root, {
      'data/mekstation.db': 'run 1',
      'equipment-validation-report.json': '{"at":1}',
      '.sisyphus/scenario-pack-recapture/1/results.json': '{}',
    });
    const afterRun1 = keyOf(root, 'src/reader.test.ts');
    write(root, {
      'data/mekstation.db': 'run 2',
      'equipment-validation-report.json': '{"at":2}',
    });
    const afterRun2 = keyOf(root, 'src/reader.test.ts');
    expect(afterRun1.key).toBe(before.key);
    expect(afterRun2.key).toBe(before.key);
  });

  it('ignores tsconfig.tsbuildinfo, which the incremental typecheck rewrites', () => {
    const root = repo();
    const before = keyOf(root, 'src/reader.test.ts');
    write(root, { 'tsconfig.tsbuildinfo': 'typecheck 1' });
    expect(keyOf(root, 'src/reader.test.ts').key).toBe(before.key);
  });

  it('keeps a tracked file under those paths, including successive unstaged edits', () => {
    // an edited tracked file has a content hash, not git:<blob>
    const root = repo();
    write(root, { 'data/tracked.db': 'v0' });
    git(root, 'add', '-A');
    const staged = keyOf(root, 'src/reader.test.ts');
    write(root, { 'data/tracked.db': 'v1' });
    const edit1 = keyOf(root, 'src/reader.test.ts');
    write(root, { 'data/tracked.db': 'v2' });
    const edit2 = keyOf(root, 'src/reader.test.ts');
    expect(new Set([staged.key, edit1.key, edit2.key]).size).toBe(3);
  });

  it('still keys on a real input in the same domain', () => {
    const root = repo();
    const before = keyOf(root, 'src/reader.test.ts');
    write(root, { 'scripts/real.json': '{"a":2}' });
    expect(keyOf(root, 'src/reader.test.ts').key).not.toBe(before.key);
  });
});

describe('test result cache key: global inputs that cannot change a result', () => {
  // A PR that edited one npm script, or refreshed the shard weights, re-ran all
  // ~3,070 unit files on every push (10 of 23 PR runs, 2026-12-06/09).
  const pkg = (scripts: Record<string, string>, extra = {}) =>
    JSON.stringify({
      name: 'x',
      dependencies: { a: '1.0.0' },
      ...extra,
      scripts,
    });
  const files = {
    'package.json': pkg({ lint: 'eslint .' }),
    'config/jest/test-durations.json': '{"src/a.test.ts":1200}',
    'config/jest/shard-planner.js': 'module.exports = {};\n',
    'src/lib/b.ts': 'export const b = 1;\n',
    'src/a.test.ts':
      "import { b } from './lib/b';\ntest('x', () => expect(b).toBe(1));\n",
    'src/pkg.test.ts':
      "import * as fs from 'fs';\ntest('x', () => fs.readFileSync('package.json'));\n",
  };

  it('keeps every key when only package.json scripts change', () => {
    const root = makeRepo(files);
    const before = keyOf(root, 'src/a.test.ts').key;
    write(root, {
      'package.json': pkg({ lint: 'eslint . --fix', qc: 'node q' }),
    });
    expect(keyOf(root, 'src/a.test.ts').key).toBe(before);
  });

  it('changes every key when any other package.json field changes', () => {
    const root = makeRepo(files);
    const before = keyOf(root, 'src/a.test.ts').key;
    write(root, {
      'package.json': pkg(
        { lint: 'eslint .' },
        { dependencies: { a: '1.0.1' } },
      ),
    });
    expect(keyOf(root, 'src/a.test.ts').key).not.toBe(before);
  });

  it('still keys a test that names package.json on its scripts', () => {
    const root = makeRepo(files);
    const before = keyOf(root, 'src/pkg.test.ts').key;
    write(root, { 'package.json': pkg({ lint: 'eslint . --fix' }) });
    expect(keyOf(root, 'src/pkg.test.ts').key).not.toBe(before);
  });

  it('keys the whole package.json when it does not parse', () => {
    const root = makeRepo({ ...files, 'package.json': '{ not json' });
    const before = keyOf(root, 'src/a.test.ts').key;
    write(root, { 'package.json': '{ still not json' });
    expect(keyOf(root, 'src/a.test.ts').key).not.toBe(before);
  });

  it('ignores the shard weights but not the rest of config/jest/', () => {
    const root = makeRepo(files);
    const before = keyOf(root, 'src/a.test.ts').key;
    write(root, {
      'config/jest/test-durations.json': '{"src/a.test.ts":9000}',
    });
    expect(keyOf(root, 'src/a.test.ts').key).toBe(before);
    write(root, {
      'config/jest/shard-planner.js': 'module.exports = { x: 1 };\n',
    });
    expect(keyOf(root, 'src/a.test.ts').key).not.toBe(before);
  });
});

describe('test result cache key: the jest-dom skip list', () => {
  const LIST = 'config/jest/no-jest-dom-tests.json';
  const listOf = (...files: string[]) => JSON.stringify(files);
  const repo = (list: string) =>
    makeRepo({
      [LIST]: list,
      'config/jest/jest-dom-skip.js':
        "module.exports = { skips: (file) => require('./no-jest-dom-tests.json').includes(file) };\n",
      'jest.setup.js': "require('./config/jest/jest-dom-skip');\n",
      'src/listed.test.ts': "test('x', () => {});\n",
      'src/unlisted.test.ts': "test('y', () => {});\n",
      'src/asks.test.ts': "import '../config/jest/jest-dom-skip';\n",
      'src/imports.test.ts':
        "import list from '../config/jest/no-jest-dom-tests.json';\n",
      'src/reads.test.ts':
        "import * as fs from 'fs';\nfs.readdirSync('config/jest');\n",
    });
  const keysAfter = (
    root: string,
    list: string,
    file: string,
  ): (string | undefined)[] => {
    const before = keyOf(root, file).key;
    write(root, { [LIST]: list });
    return [before, keyOf(root, file).key];
  };

  it.each(['src/listed.test.ts', 'src/unlisted.test.ts'])(
    'keeps the key of %s when the list changes for another file',
    (file) => {
      const root = repo(listOf('src/listed.test.ts'));
      const [before, after] = keysAfter(
        root,
        listOf('src/a-new.test.ts', 'src/listed.test.ts'),
        file,
      );
      expect(before).toBeDefined();
      expect(after).toBe(before);
    },
  );

  it.each([
    ['joins', 'src/unlisted.test.ts'],
    ['leaves', 'src/listed.test.ts'],
  ])('changes the key of a file that %s the list', (_, file) => {
    const root = repo(listOf('src/listed.test.ts'));
    const [before, after] = keysAfter(
      root,
      listOf('src/unlisted.test.ts'),
      file,
    );
    expect(after).not.toBe(before);
  });

  it.each(['src/asks.test.ts', 'src/imports.test.ts', 'src/reads.test.ts'])(
    'keys %s, which can see other entries, on the whole list',
    (file) => {
      const root = repo(listOf('src/listed.test.ts'));
      const [before, after] = keysAfter(
        root,
        listOf('src/a-new.test.ts', 'src/listed.test.ts'),
        file,
      );
      expect(after).not.toBe(before);
    },
  );

  it('keys every file on the whole list when another setup file reads it', () => {
    const root = repo(listOf('src/listed.test.ts'));
    write(root, {
      'jest.setup.js':
        "require('./config/jest/jest-dom-skip');\nrequire('./config/jest/no-jest-dom-tests.json');\n",
    });
    const [before, after] = keysAfter(
      root,
      listOf('src/a-new.test.ts', 'src/listed.test.ts'),
      'src/unlisted.test.ts',
    );
    expect(after).not.toBe(before);
  });

  it('keys every file on the whole list when it does not parse as an array', () => {
    const root = repo('{ "broken');
    const [before, after] = keysAfter(
      root,
      '{ "broken differently',
      'src/unlisted.test.ts',
    );
    expect(after).not.toBe(before);
  });
});

describe('renderer settings tests key without a filesystem exemption', () => {
  const realRoot = path.resolve(__dirname, '../..');
  const rendererFiles = [
    'src/components/settings/useElectron.ts',
    'src/components/settings/__tests__/DesktopSettingsDialog.tabs.test.tsx',
  ];

  it('never import node fs in the renderer settings files', () => {
    for (const rel of rendererFiles) {
      const source = fs.readFileSync(path.join(realRoot, rel), 'utf8');
      expect(source).not.toMatch(
        /(?:from\s+|(?:require|import)\s*\(\s*)['"](?:node:)?fs(?:\/promises)?['"]/,
      );
    }
  });

  it('keys the real renderer settings tests narrowly', () => {
    const index = lib.buildFileIndex(realRoot);
    const keyer = lib.createKeyer({ root: realRoot, index, env: {} });
    for (const rel of [
      'src/components/settings/__tests__/DesktopSettingsDialog.tabs.test.tsx',
      'src/components/settings/__tests__/DesktopSettingsDialog.test.tsx',
    ]) {
      const result = keyer.keyFor(rel);
      expect(result.unkeyable).toBeUndefined();
      expect(result.repoWide).toBe(false);
    }
  });
});

// The BV term tests import the library half of the BV pipeline. What starts a
// process lives in its own module, so those tests key on their closure and not on
// the whole repo; importing that module back would key them repo-wide.
describe('BV term tests key narrowly', () => {
  const realRoot = path.resolve(__dirname, '../..');
  const index = lib.buildFileIndex(realRoot);
  const keyer = lib.createKeyer({ root: realRoot, index, env: {} });

  it.each([
    'unit-bv-aerospace-terms',
    'unit-bv-infantry-terms',
    'unit-bv-proto-terms',
    'unit-bv-source-execution',
    'unit-bv-strict',
    'unit-bv-terms',
    'unit-bv-vehicle-terms',
    'unit-construction-quantities-d3',
  ])(
    'scripts/unit-parity/__tests__/%s.test.ts is not keyed repo-wide',
    (name) => {
      const result = keyer.keyFor(
        `scripts/unit-parity/__tests__/${name}.test.ts`,
      );
      expect({ repoWide: result.repoWide, why: result.why }).toEqual({
        repoWide: false,
        why: [],
      });
    },
  );
});

describe('the command line', () => {
  const script = path.resolve(__dirname, '../jest/cached-tests.js');
  // Lists one test file; writes a report for it unless told to stay silent.
  const fakeJest = `
    const fs = require('node:fs');
    const file = require('node:path').resolve('example.test.js');
    const out = process.argv.find((a) => a.startsWith('--outputFile='));
    const fails = process.env.FAKE_JEST === 'fails';
    if (process.argv.includes('--listTests')) console.log(JSON.stringify([file]));
    else if (process.env.FAKE_JEST !== 'no report') {
      fs.writeFileSync(out.slice('--outputFile='.length), JSON.stringify({
        testResults: process.env.FAKE_JEST === 'empty report' ? []
          : [{ name: file, status: fails ? 'failed' : 'passed', assertionResults: [{}] }],
      }));
      process.exitCode = fails ? 1 : 0;
    }
  `;

  function runCli(jest: string, ...args: string[]) {
    const root = makeRepo({
      'example.test.js': "test('a', () => {});\n",
      'node_modules/jest/bin/jest.js': fakeJest,
    });
    const run = spawnSync(
      process.execPath,
      [script, '--cache-dir', 'store', ...args],
      {
        cwd: root,
        encoding: 'utf8',
        // Nothing of this run's CI settings reaches the child.
        env: { PATH: process.env.PATH, NODE_ENV: 'test', FAKE_JEST: jest },
      },
    );
    return { ...run, store: path.join(root, 'store') };
  }

  it('passes when Jest reports the file it was given', () => {
    expect(runCli('reports').status).toBe(0);
  });

  it.each(['no report', 'empty report'])(
    'fails when Jest exits 0 with %s',
    (jest) => {
      const run = runCli(jest);
      expect(run.stdout).toContain('no result for example.test.js');
      expect(run.status).toBe(1);
    },
  );

  it('names a failed file just before its closing line', () => {
    const run = runCli('fails');
    expect(run.status).toBe(1);
    expect(run.stdout.trimEnd().split('\n')).toEqual([
      '[test:cached] FAILED exit=1: 1 of 1 test files reported as failed, 0 gave no result',
      '[test:cached] FAILED "example.test.js"',
      '[test:cached] mode=use files=1 cache-hits=0 executed=1 verified=0 stale=0 exit=1',
    ]);
  });

  it('names a failed file when the cache cannot be set up', () => {
    // The test file stands where the cache folder should go.
    const run = runCli('fails', '--cache-dir', 'example.test.js');
    expect(run.stderr).toContain('cache unavailable');
    expect(run.status).toBe(1);
    expect(run.stdout.trimEnd().split('\n')).toEqual([
      '[test:cached] FAILED exit=1: 1 of 1 test files reported as failed, 0 gave no result',
      '[test:cached] FAILED "example.test.js"',
    ]);
  });

  it('leaves the cache folder alone in off mode', () => {
    const run = runCli('reports', '--', '--testTimeout=2000');
    expect(run.stdout).toContain('mode=off files=1 cache-hits=0 executed=1');
    expect(run.status).toBe(0);
    expect(fs.existsSync(run.store)).toBe(false);
  });
});
