// Test sections: config/jest/test-sections.js and the commands that use them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

import { buildLaneInvocations } from '../jest/run-jest-lane.mjs';
import { chooseTests } from '../jest/test-changed.mjs';
import { commandsFor, testFiles } from '../jest/test-sections.mjs';

const require = createRequire(import.meta.url);
const { TEST_PACKAGES } = require('../../config/jest/test-packages.js');
const {
  otherSectionsPatterns,
  sectionNames,
  sectionOf,
} = require('../../config/jest/test-sections.js');

test('every section but `other` holds tests', () => {
  const used = new Set(
    testFiles().map((file) => Object.values(sectionOf(file)).join(' ')),
  );
  const empty = TEST_PACKAGES.flatMap((name) =>
    sectionNames(name)
      .filter((section) => section !== 'other')
      .map((section) => `${name} ${section}`),
  ).filter((key) => !used.has(key));
  assert.deepEqual(empty, []);
});

test('Jest runs exactly the files of the sections it is given', () => {
  // `melee` comes after `movement` and `other` after all: both must lose the
  // files an earlier section takes.
  const chosen = ['melee', 'other'];
  const { env, invocations } = buildLaneInvocations('engine', [
    ...chosen,
    '--listTests',
    '--json',
  ]);
  const stdout = execFileSync(
    process.execPath,
    ['node_modules/jest/bin/jest.js', ...invocations[0].args.slice(1)],
    { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 26 },
  );
  const listed = JSON.parse(
    stdout.split('\n').find((line) => line.startsWith('[')),
  ).map((file) => path.relative(process.cwd(), file).split(path.sep).join('/'));
  const expected = testFiles().filter((file) => {
    const { testPackage, section } = sectionOf(file);
    return testPackage === 'engine' && chosen.includes(section);
  });
  assert.deepEqual(listed.sort(), expected.sort());
});

test('section names come first; everything after them goes to Jest', () => {
  const plan = buildLaneInvocations('engine', [
    'melee',
    'damage',
    'kick',
    '-b',
  ]);
  assert.deepEqual(plan.env, {
    TEST_PACKAGE: 'engine',
    TEST_SECTIONS: 'melee,damage',
  });
  assert.deepEqual(plan.invocations, [
    { args: ['jest', '--watchAll=false', 'kick', '-b'] },
  ]);
});

test('an unknown section is refused with the names that exist', () => {
  assert.throws(
    () => otherSectionsPatterns('play', 'melee'),
    /"melee" is not a section of play; expected simulator, campaign-days, /,
  );
});

test('changed files become one command per package', () => {
  assert.deepEqual(
    commandsFor([
      'docs/ci/tests.md',
      'packages/engine/src/utils/gameplay/physicalAttacks/damage.ts',
      'packages/engine/src/simulation/SimulationRunner.ts',
      'src/pages/api/units/index.ts',
    ]),
    [
      'npm run test:engine -- melee',
      'npm run test:play -- simulator',
      'npm run test:server -- api',
    ],
  );
});

test('test:changed picks the tests that cover a file directly', () => {
  const engine = 'packages/engine/src';
  const sources = {
    [`${engine}/rules/fall.ts`]: '',
    [`${engine}/rules/index.ts`]: "export * from './kick';",
    [`${engine}/rules/kick.ts`]: "import { fall } from './fall';",
    [`${engine}/rules/lonely.ts`]: '',
    [`${engine}/rules/__tests__/fall.test.ts`]: '',
    [`${engine}/rules/__tests__/fall.damage.test.ts`]: '',
    [`${engine}/other/__tests__/fall.test.ts`]: '',
    [`${engine}/rules/__tests__/a.test.ts`]:
      "import {\n  fall,\n} from '@/rules/fall';",
    [`${engine}/rules/__tests__/b.test.ts`]: "jest.mock('../fall');",
    [`${engine}/rules/__tests__/c.test.ts`]:
      "import type { Fall } from '../fall';",
    [`${engine}/rules/__tests__/d.test.ts`]: "import { kick } from '..';",
  };
  const choose = (...changed) =>
    chooseTests(changed, Object.keys(sources), (file) => sources[file]);
  const names = ({ chosen }) =>
    [...chosen].map(([file, why]) => [path.posix.basename(file), why]);

  // Not the test in another folder, and not the type-only import.
  assert.deepEqual(names(choose(`${engine}/rules/fall.ts`)), [
    ['fall.test.ts', 'named after fall.ts'],
    ['fall.damage.test.ts', 'named after fall.ts'],
    ['a.test.ts', 'imports fall.ts'],
    ['b.test.ts', 'imports fall.ts'],
  ]);
  // Nothing imports kick.ts itself, so the index file counts.
  assert.deepEqual(names(choose(`${engine}/rules/kick.ts`)), [
    ['d.test.ts', 'imports kick.ts through index.ts'],
  ]);
  const { chosen, uncovered } = choose(
    'README.md',
    `${engine}/rules/lonely.ts`,
    `${engine}/rules/__tests__/a.test.ts`,
    `${engine}/rules/__tests__/deleted.test.ts`,
  );
  assert.deepEqual([...chosen.values()], ['changed itself']);
  assert.deepEqual(uncovered, [`${engine}/rules/lonely.ts`]);
});

test('files that are gone never count, and unrelated imports are not looked up', () => {
  const gone = 'src/a/__tests__/fall.gone.test.ts';
  const sources = {
    'src/a/fall.ts': '',
    'src/a/fall/index.ts': '',
    [gone]: '',
    'src/a/__tests__/uses.test.ts': "import '../fall';",
    // Names no file, and means the fall.ts beside the folder.
    'src/a/fall/dot.test.ts': "import '.';",
    'src/a/barrel.ts': "export * from './fall';",
    'src/a/__tests__/barrel.test.ts': '',
    'src/other/one.ts': "import './two';",
    'src/other/two.ts': '',
  };
  const asked = new Set();
  const { chosen } = chooseTests(
    ['src/a/fall.ts'],
    Object.keys(sources),
    (file) => sources[file],
    false,
    (file) => {
      asked.add(file);
      return file !== gone;
    },
  );
  assert.deepEqual(
    [...chosen],
    [
      ['src/a/__tests__/barrel.test.ts', 'named after barrel.ts'],
      ['src/a/__tests__/uses.test.ts', 'imports fall.ts'],
      ['src/a/fall/dot.test.ts', 'imports fall.ts'],
    ],
  );
  assert.deepEqual(
    [...asked].filter((file) => file.startsWith('src/other/')),
    [],
  );
});

test('test:changed does not ask the disk about every file git lists', () => {
  const probe = `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const { existsSync } = fs;
    const asked = { tests: 0, data: 0 };
    fs.existsSync = (file) => {
      if (/\\.test\\.\\w+$/.test(file)) asked.tests += 1;
      if (/[\\\\/]public[\\\\/]data[\\\\/]/.test(file)) asked.data += 1;
      return existsSync(file);
    };
    syncBuiltinESMExports();
    process.on('exit', () => console.log(JSON.stringify(asked)));`;
  const stdout = execFileSync(
    process.execPath,
    [
      '--import',
      `data:text/javascript,${encodeURIComponent(probe)}`,
      'scripts/jest/test-changed.mjs',
      '--list',
      'scripts/jest/test-sections.mjs',
    ],
    { encoding: 'utf8' },
  );
  assert.match(stdout, /test-sections\.test\.mjs {2}\(imports test-sections/);
  const asked = JSON.parse(stdout.trim().split('\n').at(-1));
  assert.ok(asked.tests > 0, 'the probe sees the questions');
  assert.equal(asked.data, 0, 'files under public/data asked about');
});

test('a joined branch also gets the tests that name no changed file', () => {
  const engine = 'packages/engine/src';
  const sources = {
    'src/pages-modules/battle/sections.tsx': '',
    'src/pages-modules/battle/index.ts': "export * from './sections';",
    'src/pages/battle.tsx': "import '@/pages-modules/battle';",
    'src/__tests__/pages/links.test.tsx': "import '@/pages/battle';",
    'src/__tests__/pages/other.test.tsx': "import '@/pages/other';",
    'scripts/__tests__/callers.test.ts':
      'readdirSync(dir).filter((name) => /\\.(ts|tsx)$/.test(name));',
    'scripts/__tests__/data.test.ts': "readdirSync('public/data');",
    'packages/play/src/readiness.ts': '',
    'packages/server/src/deploy.ts': "import '@/readiness';",
    'packages/server/src/__tests__/casualty.test.ts': "import '../deploy';",
    [`${engine}/rules/fall.ts`]: '',
    [`${engine}/engine/__tests__/fire.scenario.test.ts`]: '',
    [`${engine}/engine/__tests__/catalogArmor.test.ts`]: '',
    [`${engine}/engine/__tests__/session.test.ts`]: '',
    [`${engine}/rules/__tests__/parts.test.ts`]: "import './parts.fragment';",
    [`${engine}/rules/__tests__/parts.fragment.ts`]: "import '../fall';",
    [`${engine}/rules/ruleTypes.ts`]:
      "/** All rules. */\nexport { fall, type IFall } from './fall';\nexport * from './kick';",
    [`${engine}/rules/__tests__/ruleTypes.test.ts`]: "import '../ruleTypes';",
    [`${engine}/rules/__tests__/far.test.ts`]: "import '../ruleTypes';",
    [`${engine}/rules/usesFall.ts`]:
      "export * from './fall';\nexport const b = 1;",
    [`${engine}/rules/__tests__/uses.test.ts`]: "import '../usesFall';",
    [`${engine}/rules/__tests__/list.test.ts`]: "read('src/rules/fall.ts');",
  };
  const choose = (file, bundle) =>
    [
      ...chooseTests(
        [file],
        Object.keys(sources),
        (name) => sources[name],
        bundle,
      ).chosen,
    ].map(([name, why]) => [path.posix.basename(name), why]);
  const page = 'src/pages-modules/battle/sections.tsx';
  const readsSource = ['callers.test.ts', 'reads the source tree'];
  assert.deepEqual(choose(page, false), []);
  assert.deepEqual(choose(page, true), [
    ['links.test.tsx', 'reaches sections.tsx through battle.tsx'],
    readsSource,
  ]);
  // From one package into the next.
  assert.deepEqual(choose('packages/play/src/readiness.ts', true), [
    ['casualty.test.ts', 'reaches readiness.ts through deploy.ts'],
    readsSource,
  ]);
  const named = ['ruleTypes.test.ts', 'named after ruleTypes.ts'];
  assert.deepEqual(choose(`${engine}/rules/fall.ts`, false), [named]);
  assert.deepEqual(choose(`${engine}/rules/fall.ts`, true), [
    named,
    ['parts.test.ts', 'uses fall.ts through other files'],
    ['far.test.ts', 'uses fall.ts through other files'],
    readsSource,
    ['list.test.ts', 'names fall.ts'],
    ['fire.scenario.test.ts', 'an engine scenario'],
    ['catalogArmor.test.ts', 'an engine scenario'],
  ]);
  assert.deepEqual(choose('README.md', true), []);
});

test('a joined branch gets the tests of what uses a changed engine file', () => {
  const engine = 'packages/engine/src';
  const sources = {
    [`${engine}/utils/load.ts`]: '',
    [`${engine}/units/UnitApi.ts`]: "import '@/utils/load';",
    [`${engine}/units/__tests__/UnitApi.test.ts`]:
      "import './UnitApi.test-helpers';",
    [`${engine}/units/__tests__/UnitApi.test-helpers.ts`]:
      "import '../UnitApi';",
    // One of the many tests that only happen to use it.
    [`${engine}/units/__tests__/screen.test.ts`]: "import '../UnitApi';",
    [`${engine}/utils/index.ts`]: "export * from './load';",
    [`${engine}/units/Mount.ts`]: "import '@/utils';",
    [`${engine}/units/__tests__/Mount.test.ts`]: "import './mounts';",
  };
  const choose = (bundle) => [
    ...chooseTests(
      [`${engine}/utils/load.ts`],
      Object.keys(sources),
      (name) => sources[name],
      bundle,
    ).chosen,
  ];
  assert.deepEqual(choose(false), []);
  assert.deepEqual(choose(true), [
    [
      `${engine}/units/__tests__/UnitApi.test.ts`,
      'named after UnitApi.ts, which uses load.ts',
    ],
    [
      `${engine}/units/__tests__/Mount.test.ts`,
      'named after Mount.ts, which uses load.ts',
    ],
  ]);
});

test('a joined branch gets the tests that name the folder of changed data', () => {
  const sources = {
    'public/data/equipment/official/ammunition/other.json': '',
    'public/data/units/index.json': '',
    'src/__tests__/count.test.ts':
      "join(cwd, 'public/data/equipment/official');",
    'src/__tests__/apart.test.ts': "join(cwd, 'public', 'data', 'equipment');",
    'src/__tests__/files.test-helpers.ts': "read('public/data/equipment');",
    'src/__tests__/helped.test.ts': "import './files.test-helpers';",
    'src/__tests__/units.test.ts': "read('public/data/units');",
    'src/__tests__/beside.test.ts':
      "read('public/data/equipment/official/weapons/missile.json');",
    'src/__tests__/schema.test.ts':
      "read('public/data/equipment/_schema/unit-schema.json');",
  };
  const choose = (bundle) => [
    ...chooseTests(
      ['public/data/equipment/official/ammunition/other.json'],
      Object.keys(sources),
      (name) => sources[name],
      bundle,
    ).chosen,
  ];
  const why = 'reads public/data/equipment';
  assert.deepEqual(choose(false), []);
  assert.deepEqual(choose(true), [
    ['src/__tests__/count.test.ts', `${why}/official`],
    ['src/__tests__/apart.test.ts', why],
    ['src/__tests__/helped.test.ts', why],
    ['src/__tests__/beside.test.ts', `${why}/official/weapons/missile.json`],
  ]);
});

test('a file split into parts is one step for a joined branch', () => {
  const sources = {
    'src/token/Token.marks.tsx': '',
    'src/token/Token.tsx': "import './Token.marks';",
    'src/map/Map.layers.tsx': "import '../token/Token';",
    'src/map/Map.tsx': "import './Map.layers';",
    'src/map/__tests__/Map.opening.test.tsx': "import '../Map';",
    'src/map/Mapper.tsx': "import './Map.layers';",
    'src/map/__tests__/Mapper.test.tsx': "import '../Mapper';",
    'src/page/Page.tsx': "import '../map/Map';",
    'src/page/__tests__/Page.test.tsx': "import '../Page';",
  };
  const { chosen } = chooseTests(
    ['src/token/Token.marks.tsx'],
    Object.keys(sources),
    (name) => sources[name],
    true,
  );
  // Not the page or the mapper: they are one step further.
  assert.deepEqual(
    [...chosen],
    [
      [
        'src/map/__tests__/Map.opening.test.tsx',
        'reaches Token.marks.tsx through Map.tsx',
      ],
    ],
  );
});
