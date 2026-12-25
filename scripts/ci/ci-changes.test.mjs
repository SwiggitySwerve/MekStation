import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  GATES,
  TESTS_ON,
  PACKAGING_SERVER_INPUTS,
  decide,
  dataSpecsForDiff,
  detect,
  flowSpecsForDiff,
  opensE2eCheckout,
  packagingServerInputsDrift,
  referencedFiles,
  testsRun,
} from './ci-changes.mjs';
import { importClosure } from './import-closure.cjs';
import { modelTestFiles, selectModelFiles } from './miniature-model-tests.mjs';
import { readWorkflow } from './workflow-graph.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);

const allTrue = Object.fromEntries(GATES.map((gate) => [gate, true]));

test('no unit diff produces no data-keyed specs', () => {
  assert.deepEqual(dataSpecsForDiff(root, 'HEAD', 'HEAD'), {
    specs: [],
    nightly: [],
  });
});

test('data-keyed selection never picks env-gated tooling or nightly-only specs', () => {
  // flow-audits and scenario-pack-minting have no tests in the PR census
  // (playwright.config.ts testIgnore / env selection), so the data step's
  // planner throws "Missing PR spec" on every shard when one is selected.
  // Specs only in nightly-tier flows or on the by-design list never run on
  // PRs (§69); they come back in `nightly` for the Branch Nightly warning.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-changes-data-'));
  try {
    const git = (...args) =>
      execFileSync(
        'git',
        ['-c', 'user.name=ci', '-c', 'user.email=ci@example.invalid', ...args],
        { cwd: dir, encoding: 'utf8' },
      ).trim();
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    };
    const unit = 'public/data/units/battlemechs/Foo FOO-1.json';
    const uses = "const unit = 'foo-foo-1';\n";
    git('init', '-q');
    write(unit, '{"id":"foo-foo-1","chassis":"Foo","model":"FOO-1"}\n');
    for (const spec of [
      'plain',
      'both',
      'mp',
      'bd',
      'flow-audits',
      'scenario-pack-minting',
    ])
      write(`e2e/${spec}.spec.ts`, uses);
    write(
      'config/playwright/shared-flows.json',
      JSON.stringify({
        flows: [
          {
            id: 'a',
            tier: 'pr',
            paths: ['src/a/**'],
            specs: ['e2e/both.spec.ts'],
          },
          {
            id: 'n',
            tier: 'nightly',
            paths: ['server.js'],
            specs: ['e2e/both.spec.ts', 'e2e/mp.spec.ts'],
          },
        ],
        'nightly-only-by-design': [{ spec: 'e2e/bd.spec.ts', reason: 'x' }],
      }),
    );
    git('add', '-A');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    write(unit, '{"id":"foo-foo-1","chassis":"Foo","model":"FOO-1","x":1}\n');
    git('commit', '-qam', 'head');
    assert.deepEqual(dataSpecsForDiff(dir, base, 'HEAD'), {
      specs: ['e2e/both.spec.ts', 'e2e/plain.spec.ts'],
      nightly: ['e2e/bd.spec.ts', 'e2e/mp.spec.ts'],
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('no diff produces no flow-keyed specs', () => {
  assert.deepEqual(flowSpecsForDiff(root, 'HEAD', 'HEAD'), {
    flows: [],
    specs: [],
    dropped: [],
    nightly: [],
  });
});

test('flow-keyed selection reads the diff and both revisions of the map', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-changes-flows-'));
  try {
    const git = (...args) =>
      execFileSync(
        'git',
        ['-c', 'user.name=ci', '-c', 'user.email=ci@example.invalid', ...args],
        { cwd: dir, encoding: 'utf8' },
      ).trim();
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    };
    const map = (specs) =>
      JSON.stringify({
        flows: [
          { id: 'a', tier: 'pr', paths: ['src/a/**'], specs },
          { id: 'mp', tier: 'nightly', paths: ['server.js'], specs: [] },
        ],
      });
    git('init', '-q');
    write(
      'config/playwright/shared-flows.json',
      map(['e2e/a.spec.ts', 'e2e/b.spec.ts']),
    );
    write('src/a/x.ts', 'export const x = 1;\n');
    write('server.js', '\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    write('server.js', '// changed\n');
    git('commit', '-qam', 'nightly-tier path only');
    const nightlyOnly = flowSpecsForDiff(dir, base, 'HEAD');
    assert.deepEqual(nightlyOnly.specs, []);
    assert.deepEqual(nightlyOnly.nightly, [{ id: 'mp', file: 'server.js' }]);
    write('src/a/x.ts', 'export const x = 2;\n');
    write('config/playwright/shared-flows.json', map(['e2e/a.spec.ts']));
    git('commit', '-qam', 'head');
    assert.deepEqual(flowSpecsForDiff(dir, base, 'HEAD'), {
      flows: [{ id: 'a', file: 'src/a/x.ts' }],
      specs: ['e2e/a.spec.ts'],
      dropped: ['e2e/b.spec.ts'],
      nightly: [{ id: 'mp', file: 'server.js' }],
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('every path a PR-tier flow selects from opens the E2E checkout', () => {
  // The data step runs whenever data-specs is non-empty, but the shard checks
  // out only when the code or e2e gate is on. Each glob's literal prefix keeps
  // its first segment, which is all the anchored CODE/E2E rules read.
  const map = JSON.parse(
    fs.readFileSync(
      path.join(root, 'config/playwright/shared-flows.json'),
      'utf8',
    ),
  );
  const paths = map.flows
    .filter(({ tier }) => tier === 'pr')
    .flatMap((flow) => [...flow.paths, ...flow.specs]);
  for (const glob of [...paths, 'config/playwright/shared-flows.json']) {
    const prefix = glob.slice(0, glob.search(/[*?[{]|$/));
    assert.ok(prefix.includes('/') || prefix === glob, glob);
    assert.ok(opensE2eCheckout(prefix), glob);
  }
  assert.ok(!opensE2eCheckout('docs/readme.md'));
});

test('non-pull-request events check everything', () => {
  for (const event of ['push', 'schedule', 'workflow_dispatch']) {
    const { gates } = detect(root, { GITHUB_EVENT_NAME: event });
    assert.deepEqual(gates, allTrue, event);
  }
});

test('an unreadable diff fails open', () => {
  const { gates, reason } = detect(
    root,
    { GITHUB_EVENT_NAME: 'pull_request' },
    'refs/heads/no-such-ref-for-ci-changes',
    'HEAD',
  );
  assert.deepEqual(gates, allTrue);
  assert.match(reason, /failing open/);
});

test('dependency, compiler, test-config and CI changes turn every gate on', () => {
  for (const file of [
    'package-lock.json',
    'desktop/package.json',
    'tsconfig.json',
    'jest.config.js',
    'jest.setup.ts',
    'next.config.ts',
    '.github/workflows/pr-checks.yml',
    '.github/actions/setup-node-and-install/action.yml',
    'scripts/ci/ci-changes.mjs',
  ]) {
    // `compilers` and `mac` follow their own paths, even on a global change.
    const compilers = /^(package(-lock)?|tsconfig[^/]*)\.json$/.test(file);
    assert.deepEqual(
      decide(root, [file]).gates,
      { ...allTrue, compilers, mac: file.startsWith('desktop/') },
      file,
    );
  }
});

test('a change runs the tests of its package and of those that may import it', () => {
  const all = ['engine', 'play', 'server', 'web'];
  for (const [file, expected] of [
    ['packages/engine/src/utils/uuid.ts', all],
    [
      'packages/play/src/lib/campaign/battleUnitManifest.ts',
      ['play', 'server', 'web'],
    ],
    ['packages/server/src/services/persistence/SQLiteService.ts', ['server']],
    ['src/pages/api/units/index.ts', ['server']],
    ['src/pages/settings.tsx', ['web']],
    ['src/components/Nav.tsx', ['web']],
    // A test file is read by its own package only.
    ['packages/engine/src/engine/__tests__/x.test.ts', ['engine']],
    ['packages/server/src/__tests__/api/vault/x.test.ts', ['server']],
    ['scripts/__tests__/x.test.ts', ['web']],
    // Outside the packages: what no lower package reads is web, the rest all.
    ['docs/README.md', ['web']],
    ['e2e/customizer.spec.ts', ['web']],
    ['e2e/helpers/matchLogSeeding.ts', all],
    ['docs/data/examples/x.json', all],
    ['public/data/units/battlemechs/x.json', all],
    ['config/jest/perf-sensitive.js', all],
    ['scripts/lib/statistics.mjs', all],
    ['some-new-folder/x.ts', all],
  ]) {
    const { gates } = decide(root, [file]);
    assert.deepEqual(
      all.filter((name) => gates[name]),
      expected,
      file,
    );
  }
});

test('one switch turns tests on, a manual run always has them, and failing open does not', () => {
  assert.equal(testsRun({ GITHUB_EVENT_NAME: 'workflow_dispatch' }), true);
  for (const event of ['pull_request', 'push', 'schedule', undefined])
    assert.equal(testsRun({ GITHUB_EVENT_NAME: event }), TESTS_ON, event);
  assert.ok(!GATES.includes('tests'));
});

test('documentation changes skip every code gate', () => {
  const { gates } = decide(root, ['docs/readme.md']);
  assert.equal(gates.code, false);
  assert.equal(gates.e2e, false);
  assert.equal(gates.desktop, false);
  assert.equal(gates.equipment, false);
  assert.equal(gates.combat, false);
});

test('deleting a file a check imports or cites still runs the check', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-changes-del-'));
  try {
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    // The importer still names './gone' and cites 'src/cited.ts#L3', but
    // this change deleted both files.
    fs.writeFileSync(
      path.join(dir, 'src', 'entry.test.ts'),
      "import { x } from './gone';\nimport { y } from './esm-gone.js';\nconst ref = 'src/cited.ts#L3';\n",
    );
    const closure = importClosure(dir, ['src/entry.test.ts']);
    assert.ok(closure.has('src/gone.ts'));
    assert.ok(closure.has('src/gone/index.tsx'));
    // A '.js' specifier naming a deleted TypeScript source.
    assert.ok(closure.has('src/esm-gone.ts'));
    assert.ok(referencedFiles(dir, ['src/entry.test.ts']).has('src/cited.ts'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('e2e-only changes run the browser gates but no code gate', () => {
  const { gates } = decide(root, ['e2e/customizer.spec.ts']);
  assert.equal(gates.e2e, true);
  assert.equal(gates.code, false);
});

test('a source file no check imports runs code but no closure gate', () => {
  const { gates } = decide(root, ['src/not-imported-by-any-check.ts']);
  assert.equal(gates.code, true);
  assert.equal(gates.equipment, false);
  assert.equal(gates.combat, false);
});

test('a file in a check import closure turns that check on', () => {
  // The equipment guard loads EquipmentRegistry through tsx by path string.
  const equipment = decide(root, [
    'packages/engine/src/services/equipment/EquipmentRegistry.ts',
  ]);
  assert.equal(equipment.gates.equipment, true);

  const combat = decide(root, ['packages/engine/src/utils/gameplay/heat.ts']);
  assert.equal(combat.gates.combat, true);
});

test('style, public file and build config changes run the code and web checks', () => {
  for (const file of [
    'src/styles/globals.css',
    'public/icons/icon.svg',
    'postcss.config.mjs',
  ]) {
    const { gates } = decide(root, [file]);
    assert.equal(gates.code, true, file);
    assert.equal(gates.web, true, file);
  }
});

test('runtime data inputs turn their checks on', () => {
  const units = decide(root, ['public/data/units/battlemechs/x.json']);
  assert.equal(units.gates.equipment, true);
  assert.equal(units.gates.combat, true);
});

test('desktop changes run the desktop gate', () => {
  assert.equal(decide(root, ['desktop/src/main.ts']).gates.desktop, true);
  assert.equal(
    decide(root, ['packages/engine/src/utils/uuid.ts']).gates.desktop,
    false,
  );
});

test('each packaging input turns the packaging gate on', () => {
  for (const file of [
    'desktop/package.json',
    'desktop/package-lock.json',
    'desktop/tsconfig.json',
    'desktop/tsconfig.test.json',
    'desktop/electron/main.ts',
    'desktop/scripts/rebuild-next-standalone.js',
    'desktop/scripts/electron-native-modules.js',
    'desktop/scripts/electron-builder/afterPack.js',
    'desktop/scripts/linux/after-install.sh',
    'desktop/assets/icons/icon.png',
    'electron-builder.yml',
    'LICENSE',
    'package.json',
    'package-lock.json',
    'next.config.ts',
    'server.js',
    'scripts/next/run-next.mjs',
    'scripts/next/deployment-files.mjs',
    'scripts/next/copy-directory.mjs',
    'scripts/next/runtime-packages.mjs',
    'scripts/next/hydrate-next-standalone-multiplayer-server.mjs',
    'scripts/mm-data/sync-browser-config.mjs',
    'config/mm-data-assets.json',
    'scripts/ci/package-contents.mjs',
    '.github/actions/setup-node-and-install/action.yml',
    '.github/workflows/pr-checks.yml',
  ]) {
    assert.equal(decide(root, [file]).gates.packaging, true, file);
  }
});

test('the committed packaging server inputs match the server.js import closure', () => {
  const committed = JSON.parse(
    fs.readFileSync(path.join(root, PACKAGING_SERVER_INPUTS), 'utf8'),
  );
  assert.equal(packagingServerInputsDrift(root, committed), null);
  for (const file of committed) {
    assert.equal(decide(root, [file]).gates.packaging, true, file);
  }
});

test('a packaging server inputs list missing one closure file fails the check', () => {
  const committed = JSON.parse(
    fs.readFileSync(path.join(root, PACKAGING_SERVER_INPUTS), 'utf8'),
  );
  const dropped = 'server.js';
  assert.ok(committed.includes(dropped));
  const drift = packagingServerInputsDrift(
    root,
    committed.filter((file) => file !== dropped),
  );
  assert.match(drift ?? '', new RegExp(`missing: ${dropped}`));
  assert.match(
    drift ?? '',
    /Regenerate with node scripts\/ci\/ci-changes\.mjs --write-packaging-server-inputs/,
  );
});

test('source, data and documentation changes leave the packaging gate off', () => {
  for (const files of [
    ['packages/engine/src/utils/uuid.ts'],
    ['src/components/x/New.tsx'],
    ['public/data/units/vehicles/Scapha Hovertank (A).json'],
    ['public/data/units/units-manifest.json'],
    ['docs/readme.md'],
    ['e2e/some.spec.ts'],
    ['desktop/docs/notes.md'],
  ]) {
    assert.equal(decide(root, files).gates.packaging, false, files.join());
  }
});

test('the packaging gate is on outside pull requests and when detection fails', () => {
  for (const event of ['push', 'schedule', 'workflow_dispatch']) {
    assert.equal(
      detect(root, { GITHUB_EVENT_NAME: event }).gates.packaging,
      true,
      event,
    );
  }
  const failed = detect(
    root,
    { GITHUB_EVENT_NAME: 'pull_request' },
    'refs/heads/no-such-ref-for-ci-changes',
    'HEAD',
  );
  assert.equal(failed.gates.packaging, true);
});

test('importClosure follows aliases, relative paths, mocks and side-effect imports', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-changes-'));
  try {
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    };
    write(
      'entry.test.ts',
      [
        "import { a } from '@/lib/a';",
        'import type {',
        '  B,',
        "} from './b';",
        "import './styles.css';",
        "jest.mock('@/lib/mocked');",
        "const lazy = () => import('./lazy');",
        "export * from './reexport.js';",
        "import 'react';",
      ].join('\n'),
    );
    write('src/lib/a.ts', "import { c } from './c';\n");
    write('src/lib/c/index.ts', 'export const c = 1;\n');
    write('src/lib/mocked.tsx', 'export {};\n');
    write('b.ts', 'export type B = 1;\n');
    write('styles.css', 'body {}\n');
    write('lazy.ts', 'export {};\n');
    write('reexport.ts', 'export {};\n');
    write('unrelated.ts', 'export {};\n');

    const closure = importClosure(dir, ['entry.test.ts']);
    assert.deepEqual([...closure].sort(), [
      'b.ts',
      'entry.test.ts',
      'lazy.ts',
      'reexport.ts',
      'src/lib/a.ts',
      'src/lib/c/index.ts',
      'src/lib/mocked.tsx',
      'styles.css',
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('catalog and converter changes run the corpus suites', () => {
  assert.equal(
    decide(root, ['public/data/units/battlemechs/x.json']).gates.corpus,
    true,
  );
  assert.equal(
    decide(root, [
      'packages/engine/src/utils/construction/battleValueEquipment.ts',
    ]).gates.corpus,
    true,
  );
  assert.equal(
    decide(root, ['src/not-imported-by-any-check.ts']).gates.corpus,
    false,
  );
});

test('the miniature model tests run for the pack manifests, the pin, the builders and their own imports', () => {
  const on = (file) =>
    assert.equal(decide(root, [file]).gates.miniatures, true, file);
  const off = (file) =>
    assert.equal(decide(root, [file]).gates.miniatures, false, file);
  // Data the tests read from disk rather than import.
  on('public/miniatures/manifest.json');
  on('public/miniature-mounts/manifest.json');
  on('config/miniature-packs.json');
  on('scripts/miniatures/mounts/recipes/wasp.json');
  on('public/data/equipment/official/weapons/energy.json');
  // Mount and disclosure tests load stock unit records by id at runtime.
  on(
    'public/data/units/battlemechs/3-succession-wars/standard/Wasp WSP-1L.json',
  );
  on('public/data/units/battlemechs/index.json');
  // A pr-part model test, the helper that marks it, and a source file one
  // imports.
  for (const file of selectModelFiles(modelTestFiles(root), { part: 'pr' })) {
    on(file);
  }
  on(
    'src/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support.ts',
  );
  on('src/components/gameplay/miniatureAssets/catalog.ts');
  // Unrelated code and docs leave the pack unfetched.
  off('src/not-imported-by-any-check.ts');
  off('packages/engine/src/simulation/runner/SimulationRunner.ts');
  off('docs/readme.md');
});

test('a gallery-only change leaves the model pack unfetched, and a gallery module the pr part imports does not', () => {
  const miniatures = (file) => decide(root, [file]).gates.miniatures;
  const all = modelTestFiles(root);
  // Nightly Validation runs the gallery part; PR Checks cannot exercise it.
  for (const file of selectModelFiles(all, { part: 'gallery' })) {
    assert.equal(miniatures(file), false, file);
  }
  // Builders only the gallery part imports.
  for (const file of [
    'scripts/miniatures/gallery/heldMace.ts',
    'scripts/miniatures/gallery/toolGrip.ts',
  ]) {
    assert.equal(miniatures(file), false, file);
  }
  const shared = [
    ...importClosure(root, selectModelFiles(all, { part: 'pr' })),
  ].filter(
    (file) =>
      file.startsWith('scripts/miniatures/gallery/') &&
      fs.existsSync(path.join(root, file)),
  );
  assert.ok(shared.includes('scripts/miniatures/gallery/stripMesh.ts'));
  for (const file of shared) assert.equal(miniatures(file), true, file);
  // The rest of the builders still run the pr part on any change.
  assert.equal(miniatures('scripts/miniatures/mounts/hardpoints.ts'), true);
  assert.equal(miniatures('scripts/miniatures/fetch.ts'), true);
});

test('a snapshot-only change runs the suite that owns the snapshot', () => {
  const snap =
    'src/services/printing/__tests__/__snapshots__/catalogRecordSheets.battlemechs.1.test.ts.snap';
  assert.ok(fs.existsSync(path.join(root, snap)));
  assert.equal(decide(root, [snap]).gates.corpus, true);
});

test('the compilers gate follows manifests, the lockfile, any tsconfig and the comparison script', () => {
  const gate = (file) => decide(root, [file]).gates.compilers;
  for (const file of [
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'scripts/tsconfig.json',
    'desktop/tsconfig.test.json',
    'scripts/qc/tsrs-side-check.mjs',
    'scripts/qc/typecheck.mjs',
  ])
    assert.equal(gate(file), true, file);
  for (const file of [
    'packages/engine/src/utils/uuid.ts',
    'desktop/package.json',
    '.github/workflows/pr-checks.yml',
    'docs/tsconfig.md',
  ])
    assert.equal(gate(file), false, file);
});

test('a pull request builds the Mac app only for desktop/ and electron-builder.yml, and always the Windows one with it', () => {
  for (const file of [
    'desktop/electron/main.ts',
    'desktop/package-lock.json',
    'electron-builder.yml',
  ]) {
    const { gates } = decide(root, [file]);
    assert.equal(gates.mac, true, file);
    assert.equal(gates.desktop, true, file);
  }
  for (const file of [
    'package-lock.json',
    'server.js',
    'next.config.ts',
    'scripts/next/hydrate-next-standalone-multiplayer-server.mjs',
    '.github/workflows/pr-checks.yml',
  ]) {
    const { gates } = decide(root, [file]);
    assert.equal(gates.mac, false, file);
    assert.equal(gates.desktop, true, file);
  }
  assert.equal(decide(root, ['src/pages/settings.tsx']).gates.mac, false);
  assert.equal(
    decide(root, ['package.json', 'desktop/electron/main.ts']).gates.mac,
    true,
  );
});

test('the simulation job runs on a pull request only for what it packs, compiles or times', () => {
  const simulation = (file) => decide(root, [file]).gates.simulation;
  for (const file of [
    'desktop/src/main.ts',
    'package-lock.json',
    'tsconfig.json',
    'packages/engine/src/simulation/runner/SimulationRunner.ts',
    'config/jest/perf-sensitive.js',
    'scripts/qc/validate-combat-simulation-coverage.mjs',
  ])
    assert.equal(simulation(file), true, file);
  for (const file of [
    'packages/engine/src/utils/uuid.ts',
    'src/components/Nav.tsx',
    'public/data/units/battlemechs/x.json',
    'e2e/customizer.spec.ts',
    'docs/readme.md',
  ])
    assert.equal(simulation(file), false, file);
  // Every timing test the job names starts it, wherever the test moves to.
  const { steps } = readWorkflow(root).jobs['simulation-checks'];
  const named = steps
    .flatMap(({ run = '' }) => run.match(/\S+\.test\.tsx?\b/g) ?? [])
    .filter((file) => fs.existsSync(path.join(root, file)));
  assert.ok(named.length > 0);
  for (const file of named) assert.equal(simulation(file), true, file);
});

test('E2E starts for code or e2e files, and the play tests start their shared job', () => {
  for (const [file, browser] of [
    ['docs/readme.md', false],
    ['e2e/customizer.spec.ts', true],
    ['src/components/Nav.tsx', true],
  ])
    assert.equal(decide(root, [file]).gates.browser, browser, file);
  const { gates } = decide(root, [
    'packages/play/src/lib/campaign/battleUnitManifest.ts',
  ]);
  assert.equal(gates.play, true);
  assert.equal(gates.suites, true);
  assert.equal(decide(root, ['docs/readme.md']).gates.suites, false);
});
