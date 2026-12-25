/**
 * Plants one violation of each kind in a throwaway repository that passes
 * without it, and runs the real gate command on it.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';

import { packageOf } from './check-boundaries.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const gate = path.join(here, 'check-boundaries.mjs');
const EXCEPTIONS = 'scripts/qc/boundaries/exceptions.json';
const MAP = 'scripts/qc/boundaries/packages.json';

// A caller's GIT_DIR (a hook, say) would point the fixtures at its repository.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);
// The planted files stay out of the store that real runs share.
const store = fs.mkdtempSync(path.join(os.tmpdir(), 'boundaries-store-'));
env.MEKSTATION_PARSE_STORE = store;

const map = {
  mayImport: {
    engine: [],
    play: ['engine'],
    server: ['engine', 'play'],
    web: ['engine', 'play'],
  },
  finished: [],
  paths: {
    'packages/engine/src': 'engine',
    'packages/play/src': 'play',
    'packages/server/src': 'server',
    src: 'web',
    'src/engine': 'engine',
    'src/lib': 'play',
  },
};

const baseFiles = {
  'tsconfig.json': JSON.stringify({
    compilerOptions: {
      paths: {
        '@/*': [
          './src/*',
          './packages/engine/src/*',
          './packages/play/src/*',
          './packages/server/src/*',
        ],
      },
    },
  }),
  [MAP]: JSON.stringify(map),
  [EXCEPTIONS]: '[]\n',
  'src/engine/rules.ts': 'export const rules = 1;\n',
  'src/lib/match.ts': "export { rules } from '@/engine/rules';\n",
  'src/components/screen.ts':
    "import { rules } from '../engine/rules';\nexport interface IScreen { id: number }\nexport const screen = rules;\n",
};

const temporary = [store];
after(() => {
  for (const dir of temporary) fs.rmSync(dir, { recursive: true, force: true });
});

function write(root, files) {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    if (text === null) fs.rmSync(file);
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
  }
}

function git(root, ...args) {
  return execFileSync('git', ['-C', root, ...args], {
    env: {
      ...env,
      GIT_AUTHOR_NAME: 'Fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'Fixture',
      GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    },
    encoding: 'utf8',
  }).trim();
}

/** A repository whose `origin/main` holds `main`, with `change` on top. */
function repository(change = {}, main = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'boundaries-'));
  temporary.push(root);
  git(root, 'init', '--quiet');
  write(
    root,
    Object.fromEntries(
      Object.entries({ ...baseFiles, ...main }).filter(
        ([, text]) => text !== null,
      ),
    ),
  );
  git(root, 'add', '-A');
  const commit = git(
    root,
    'commit-tree',
    git(root, 'write-tree'),
    '-m',
    'main',
  );
  git(root, 'update-ref', 'HEAD', commit);
  git(root, 'update-ref', 'refs/remotes/origin/main', commit);
  write(root, change);
  return root;
}

function run(root, ...args) {
  const result = spawnSync(process.execPath, [gate, '--root', root, ...args], {
    env,
    encoding: 'utf8',
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

function fails(change, expected, main) {
  const result = run(repository(change, main));
  assert.equal(result.status, 1, result.output);
  for (const pattern of expected) assert.match(result.output, pattern);
  return result.output;
}

function passes(change, main) {
  const result = run(repository(change, main));
  assert.equal(result.status, 0, result.output);
  return result.output;
}

const excepted = JSON.stringify(['engine/bad.ts -> components/screen.ts']);
const badImport = "import { screen } from '@/components/screen';\n";

test('the fixture passes before anything is planted', () => {
  assert.match(
    passes(),
    /Package boundaries OK: 3 production files, 0 test files, 0 /,
  );
});

const kinds = {
  'value import': badImport,
  'type-only import': "import type { IScreen } from '@/components/screen';\n",
  're-export': "export * from '@/components/screen';\n",
  'dynamic import':
    "export const load = () => import('@/components/screen');\n",
  'dynamic import of a template literal':
    'export const load = () => import(`@/components/screen`);\n',
  require: "export const screen = require('@/components/screen');\n",
  'import() type':
    "export type Screen = import('@/components/screen').IScreen;\n",
  'import equals require':
    "import screen = require('@/components/screen');\nexport { screen };\n",
  'relative path': "export * from '../components/screen';\n",
  'relative .js specifier': "export * from '../components/screen.js';\n",
};

for (const [kind, source] of Object.entries(kinds))
  test(`fails on a wrong-way ${kind}, naming the line and both packages`, () => {
    fails({ 'src/engine/bad.ts': `// planted\n${source}` }, [
      /src\/engine\/bad\.ts:2: engine -> web import of src\/components\/screen\.ts/,
      /engine may import nothing outside itself\. Move the shared code down/,
    ]);
  });

test('names what the importer may import', () => {
  fails({ 'src/lib/bad.ts': badImport }, [
    /src\/lib\/bad\.ts:1: play -> web .* play may import only itself, engine\./,
  ]);
});

test('ignores imports that leave the source roots', () => {
  passes({
    'src/engine/data.ts':
      "import data from '../../public/data.json';\nexport default data;\n",
    'public/data.json': '{}\n',
  });
});

const testsChecked = {
  [MAP]: JSON.stringify({ ...map, testsChecked: ['engine'] }),
};

test('ignores the test files of a package that testsChecked does not list', () => {
  const tests = {
    'src/engine/__tests__/rules.test.ts': badImport,
  };
  assert.match(passes(tests), / 0 test files, /);
  passes(
    { 'src/lib/__tests__/match.test.ts': badImport },
    { ...testsChecked, 'src/engine/__tests__/rules.test.ts': '' },
  );
});

test('passes a checked test that imports its own package, and mocks a library', () => {
  const output = passes(
    {
      'src/engine/__tests__/rules.test.ts':
        "import { rules } from '../rules';\njest.mock('@/engine/rules');\njest.mock('react');\nit('is 1', () => expect(rules).toBe(1));\n",
    },
    testsChecked,
  );
  assert.match(output, / 1 test files, /);
});

const testKinds = {
  ...kinds,
  'jest.mock': "jest.mock('@/components/screen', () => ({ screen: 2 }));\n",
  'jest.doMock': "jest.doMock('../../components/screen');\n",
  'typed jest.requireActual':
    "const s = jest.requireActual<typeof import('react')>(\n  '@/components/screen',\n);\n",
};
delete testKinds['relative path'];
delete testKinds['relative .js specifier'];

for (const [kind, source] of Object.entries(testKinds))
  test(`fails on a wrong-way ${kind} in a checked test`, () => {
    fails(
      { 'src/engine/__tests__/bad.test.ts': `// planted\n${source}` },
      [
        /src\/engine\/__tests__\/bad\.test\.ts:2: engine -> web import of src\/components\/screen\.ts in a test\. engine may import nothing outside itself\. Move the test to web/,
      ],
      testsChecked,
    );
  });

for (const file of [
  '__tests__/setup.ts',
  '__fixtures__/battle.ts',
  'test-utils/build.ts',
])
  test(`checks the helper ${file} like a test`, () => {
    fails(
      { [`src/engine/${file}`]: badImport },
      [/:1: engine -> web import of src\/components\/screen\.ts in a test/],
      testsChecked,
    );
  });

test('accepts no exception for a test', () => {
  fails({}, [/bad\.test\.ts:1: engine -> web .* a test gets no exception/], {
    ...testsChecked,
    'src/engine/bad.test.ts': badImport,
    [EXCEPTIONS]: JSON.stringify([
      'engine/bad.test.ts -> components/screen.ts',
    ]),
  });
});

test('fails when a package is dropped from testsChecked unstated', () => {
  fails(
    { [MAP]: JSON.stringify(map) },
    [/map differs from main[^]*"testsChecked: engine -> \(nothing\)"/],
    testsChecked,
  );
});

test('follows `@/` through the fallback roots, after a move', () => {
  const { 'src/engine': _moved, ...paths } = map.paths;
  const moved = {
    ...remap({ paths, changes: ['paths src/engine: engine -> web'] }),
    'src/engine/rules.ts': null,
    'packages/engine/src/engine/rules.ts': 'export const rules = 1;\n',
  };
  passes(moved);
  fails({ ...moved, 'packages/engine/src/engine/bad.ts': badImport }, [
    /packages\/engine\/src\/engine\/bad\.ts:1: engine -> web/,
  ]);
  // The importer stays; its `@/` target has moved to another package.
  fails(
    {
      'packages/play/src/lib/turn.ts': 'export const turn = 1;\n',
      'src/engine/bad.ts': "export * from '@/lib/turn';\n",
    },
    [
      /src\/engine\/bad\.ts:1: engine -> play import of packages\/play\/src\/lib\/turn\.ts/,
    ],
  );
});

test('fails on a production file with no package', () => {
  fails({ 'packages/tools/src/thing.ts': 'export const thing = 1;\n' }, [
    /packages\/tools\/src\/thing\.ts:1: no package\./,
  ]);
});

test('fails on an import of a file with no package', () => {
  fails(
    {
      'packages/engine/loose.ts': 'export const loose = 1;\n',
      'src/engine/bad.ts': "export * from '../../packages/engine/loose';\n",
    },
    [
      /src\/engine\/bad\.ts:1: engine imports packages\/engine\/loose\.ts, which has no package\./,
    ],
  );
});

test('fails when a mapped file is renamed, so it cannot change package unseen', () => {
  const mapped = JSON.stringify({
    ...map,
    paths: { ...map.paths, 'src/lib/store.ts': 'server' },
  });
  const importer = "export * from '@/lib/store';\n";
  const main = { [MAP]: mapped, 'src/lib/store.ts': 'export const s = 1;\n' };
  passes({}, main);
  fails(
    { 'src/components/bad.ts': importer },
    [/web -> server import of src\/lib\/store\.ts/],
    main,
  );
  fails(
    {
      'src/lib/store.ts': null,
      'src/lib/renamed.ts': 'export const s = 1;\n',
      'src/components/bad.ts': importer.replace('store', 'renamed'),
    },
    [/packages\.json: "src\/lib\/store\.ts" \(server\) no longer exists/],
    main,
  );
});

test('fails on a package name the map does not define', () => {
  fails({ [MAP]: JSON.stringify({ ...map, finished: ['engin'] }) }, [
    /"engin" is not a package/,
  ]);
});

for (const [kind, copy] of [
  ['the same file name', 'packages/engine/src/engine/rules.ts'],
  ['an index file', 'packages/engine/src/engine/rules/index.tsx'],
])
  test(`fails on a module path in two roots: ${kind}`, () => {
    fails({ [copy]: 'export const rules = 2;\n' }, [
      /"@\/engine\/rules" exists twice: src\/engine\/rules\.ts \(engine\) and packages\/engine\/src\/\S+ \(engine\)/,
    ]);
  });

test('fails on a non-code file in two roots', () => {
  fails(
    { 'packages/engine/src/engine/table.json': '{}\n' },
    [/"@\/engine\/table\.json" exists twice/],
    { 'src/engine/table.json': '{}\n' },
  );
});

test('accepts an exception that main lists', () => {
  const output = passes(
    {},
    { 'src/engine/bad.ts': badImport, [EXCEPTIONS]: excepted },
  );
  assert.match(output, /1 wrong-way imports, 1 exceptions listed/);
});

test('accepts the first list, before main has one', () => {
  passes(
    { 'src/engine/bad.ts': badImport, [EXCEPTIONS]: excepted },
    { [EXCEPTIONS]: null },
  );
});

test('fails on a new exception entry, at its line and at the import', () => {
  fails(
    {
      'src/engine/bad.ts': badImport,
      [EXCEPTIONS]: `[\n  "engine/bad.ts -> components/screen.ts"\n]\n`,
    },
    [
      /exceptions\.json:2: "engine\/bad\.ts -> components\/screen\.ts" \(engine -> web\) is a new entry\. The list only shrinks/,
      /src\/engine\/bad\.ts:1: engine -> web/,
    ],
  );
});

test('fails on an exception in a finished package, fixed or not', () => {
  const finished = {
    [MAP]: JSON.stringify({ ...map, finished: ['engine'] }),
    [EXCEPTIONS]: excepted,
  };
  fails(
    {},
    [
      /src\/engine\/bad\.ts:1: engine -> web .* engine is finished/,
      /exceptions\.json:1: .*engine is finished, so it has no exceptions\. Delete/,
    ],
    { ...finished, 'src/engine/bad.ts': badImport },
  );
  fails({}, [/engine is finished, so it has no exceptions/], finished);
});

test('only warns about a fixed exception', () => {
  const output = passes(
    { 'src/engine/bad.ts': 'export const fixed = 1;\n' },
    { 'src/engine/bad.ts': badImport, [EXCEPTIONS]: excepted },
  );
  assert.match(
    output,
    /warning: .*exceptions\.json:1: "engine\/bad\.ts -> components\/screen\.ts" \(engine -> web\) is fixed\. Delete it/,
  );
});

test('keeps an exception when the importer moves between roots', () => {
  passes(
    {
      'src/engine/bad.ts': null,
      'packages/engine/src/engine/bad.ts': badImport,
    },
    { 'src/engine/bad.ts': badImport, [EXCEPTIONS]: excepted },
  );
});

test('--write drops a fixed entry and cannot add one', () => {
  const root = repository(
    {
      'src/engine/bad.ts': 'export const fixed = 1;\n',
      'src/engine/worse.ts': badImport,
    },
    { 'src/engine/bad.ts': badImport, [EXCEPTIONS]: excepted },
  );
  const result = run(root, '--write');
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /src\/engine\/worse\.ts:1: engine -> web/);
  assert.equal(fs.readFileSync(path.join(root, EXCEPTIONS), 'utf8'), '[]\n');
});

const loose = { 'src/engine/loose.ts': 'export const loose = 1;\n' };
const remap = (edit) => ({ [MAP]: JSON.stringify({ ...map, ...edit }) });
const asWeb = { paths: { ...map.paths, 'src/engine/loose.ts': 'web' } };
const engineMayUseWeb = { mayImport: { ...map.mayImport, engine: ['web'] } };

test('fails on a file the branch moves to another package', () => {
  fails(
    remap(asWeb),
    [
      /map change: paths src\/engine\/loose\.ts: engine -> web/,
      /packages\.json: the map differs from main\./,
      /"changes": \["paths src\/engine\/loose\.ts: engine -> web"\]/,
    ],
    loose,
  );
});

test('fails on a newly allowed import direction', () => {
  fails(remap(engineMayUseWeb), [
    /map change: mayImport engine: \(nothing\) -> web/,
  ]);
});

test('fails when a package stops being finished', () => {
  fails(remap({}), [/map change: finished: engine -> \(nothing\)/], {
    ...remap({ finished: ['engine'] }),
  });
});

test('passes, and still prints, a change the map states', () => {
  const output = passes(
    remap({
      ...asWeb,
      changes: ['paths src/engine/loose.ts: engine -> web'],
    }),
    loose,
  );
  assert.match(
    output,
    /map change: paths src\/engine\/loose\.ts: engine -> web/,
  );
});

test("fails when the statement is main's earlier one, or covers only part", () => {
  const changes = ['mayImport play: (nothing) -> engine'];
  const main = { ...remap({ changes }), ...loose };
  passes({}, main);
  fails(remap({ ...asWeb, changes }), [/the map differs from main/], main);
  fails(
    remap({
      ...asWeb,
      ...engineMayUseWeb,
      changes: ['mayImport engine: (nothing) -> web'],
    }),
    [/the map differs from main/],
    main,
  );
});

test('refuses to pass when it cannot read main', () => {
  const root = repository();
  git(root, 'update-ref', '-d', 'refs/remotes/origin/main');
  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(
    result.output,
    /^Cannot compare .* Run `git fetch origin main:refs\/remotes\/origin\/main`/,
  );
  assert.doesNotMatch(result.output, /\n\s+at /);
});

test('counts every route file in src/pages/api as server', () => {
  const root = path.resolve(here, '../../..');
  const { paths } = JSON.parse(fs.readFileSync(path.join(root, MAP), 'utf8'));
  const routes = fs
    .readdirSync(path.join(root, 'src/pages/api'), { recursive: true })
    .map((name) => `src/pages/api/${name.replaceAll('\\', '/')}`)
    .filter((name) => name.endsWith('.ts') && !name.includes('__tests__'));
  assert.ok(routes.length > 0);
  assert.deepEqual(
    routes.filter((name) => packageOf(paths, name) !== 'server'),
    [],
  );
});

test('finds a planted import with every other file stored, and again once it is', () => {
  const root = repository();
  assert.equal(run(root).status, 0);
  write(root, { 'src/engine/bad.ts': badImport });
  const first = run(root);
  assert.equal(first.status, 1, first.output);
  assert.match(first.output, /src\/engine\/bad\.ts:1: engine -> web/);
  assert.deepEqual(run(root), first);
});

test('judges stored text by where the file is now', () => {
  const text = '// the same text in two packages\n' + badImport;
  passes({ 'src/components/same.ts': text });
  fails({ 'src/engine/same.ts': text }, [/src\/engine\/same\.ts:2: engine/]);
});

test('finds a planted import when the stored packs are damaged', () => {
  const root = repository({ 'src/engine/bad.ts': badImport });
  const expected = run(root);
  assert.equal(expected.status, 1, expected.output);
  const packs = fs.readdirSync(store).map((name) => path.join(store, name));
  assert.ok(packs.length > 0);
  for (const damage of [
    () => '',
    () => 'not a pack',
    (text) => text.slice(0, -20),
    (text) => text.replace('@/components/screen', '@/components/scream'),
  ]) {
    for (const pack of packs)
      fs.writeFileSync(pack, damage(fs.readFileSync(pack, 'utf8')));
    assert.deepEqual(run(root), expected);
  }
});
