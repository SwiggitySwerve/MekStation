import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import { COMBAT_PROOF_TEST } from '../ci/ci-changes.mjs';
import { STATIC_CHECKS } from '../ci/static-checks.mjs';
import { auditAgentInvariants } from '../qc/check-agent-invariants.mjs';
import {
  BV_PROVENANCE_FILES,
  JOB_ENVS,
  MODELED_ENV_VARS,
} from '../qc/wall-clock-gate-env.mjs';

const CHECKER = fileURLToPath(
  new URL('../qc/check-agent-invariants.mjs', import.meta.url),
);

const tempDirs = [];
// The planted files stay out of the store that real runs share.
const store = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-agent-inv-store-'));
process.env.MEKSTATION_PARSE_STORE = store;
after(() => fs.rmSync(store, { recursive: true, force: true }));

function createTempRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-agent-inv-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A command or script file that starts Jest: `npx jest`, `node …jest/bin/jest.js`
// (also as path.join parts) or a spawn of `npx` with `['jest', …]`.
const JEST_LAUNCH_RE =
  /\bnpx jest\b|jest[/\\'",\s]+bin[/\\'",\s]+jest\.js|\[\s*['"]jest['"]\s*,/;
const RUN_FILE_RE =
  /\b(?:node|npx tsx|tsx)\s+(?:-[\w-]+(?:=\S+)?\s+)*([\w./-]+\.[cm]?[jt]sx?)\b/g;
const NPM_RUN_RE =
  /\bnpm\s+(?:run(?:-script)?\s+([\w:.-]+)|(?:test|t)(?![\w:-]))/g;

/**
 * Whether shell text `command` starts Jest, directly or through the files it
 * runs and the package.json scripts it runs, recursively.
 */
function startsJest(command, scripts, readFile, seen = new Set()) {
  if (JEST_LAUNCH_RE.test(command)) return true;
  for (const [, file] of command.matchAll(RUN_FILE_RE)) {
    // node --test files run node:test, not Jest.
    if (/(^|\/)__tests__\/|\.test\.[cm]?[jt]sx?$/.test(file)) continue;
    if (JEST_LAUNCH_RE.test(readFile(file))) return true;
  }
  for (const [, name = 'test'] of command.matchAll(NPM_RUN_RE)) {
    if (seen.has(name) || !Object.hasOwn(scripts, name)) continue;
    seen.add(name);
    const script = scripts[name];
    if (
      /(?:^|[\s;&|(])jest(?=\s|$)/.test(script) ||
      startsJest(script, scripts, readFile, seen)
    )
      return true;
  }
  return false;
}

/**
 * Asserts every workflow step that starts Jest is a perf lane or is modeled in
 * JOB_ENVS, with its MODELED_ENV_VARS env exactly as modeled.
 */
function assertJestStepsModeled(
  workflows,
  scripts,
  readFile,
  staticChecks = STATIC_CHECKS,
) {
  const jestSteps = Object.entries(workflows).flatMap(([file, workflow]) =>
    Object.entries(workflow.jobs ?? {}).flatMap(([jobName, job]) =>
      (job.steps ?? [])
        .filter((s) => startsJest(s.run ?? '', scripts, readFile))
        .map((s) => `${file} › ${jobName} › ${s.name}`),
    ),
  );
  const MODELED = {
    ...Object.fromEntries(
      ['engine', 'server', 'web'].flatMap((name) =>
        ['Run package tests', 'Run campaign calendar tests west of UTC'].map(
          (step) => [
            `pr-checks.yml › ${name}-tests › ${step}`,
            [JOB_ENVS.packageTests],
          ],
        ),
      ),
    ),
    'pr-checks.yml › catalog-and-model-tests › Run play tests': [
      JOB_ENVS.packageTests,
    ],
    'pr-checks.yml › catalog-and-model-tests › Run corpus tests': [
      JOB_ENVS.corpus,
    ],
    'pr-checks.yml › catalog-and-model-tests › Run full-size combat proofs': [
      JOB_ENVS.combatProofs,
    ],
    // The model tests are ordinary unit files, run again with the model
    // pack present, so they keep the package tests' env: the PR part in PR
    // Checks, the gallery part in Nightly Validation.
    'pr-checks.yml › catalog-and-model-tests › Miniature model tests': [
      JOB_ENVS.packageTests,
    ],
    'nightly-validation.yml › gallery-model-tests › Gallery model tests': [
      JOB_ENVS.packageTests,
    ],
    'nightly-validation.yml › coverage › Run unit tests with coverage thresholds':
      [JOB_ENVS.coverage],
    'pr-checks.yml › simulation-checks › Generate combat/simulation coverage summary':
      [JOB_ENVS.coverage],
    'pr-checks.yml › static-checks › Run static checks': [
      JOB_ENVS.a11y,
      JOB_ENVS.bvProvenance,
    ],
  };
  // Perf lanes run their budgets on purpose: --runInBand on a quiet job, with
  // SIMULATION_PERF_ASSERTIONS or only perf-sensitive files.
  const PERF_LANES = [
    'pr-checks.yml › simulation-checks › Run CI-sized perf-sensitive simulation tests',
    'pr-checks.yml › simulation-checks › Run simulation wall-clock budgets',
    'pr-checks.yml › simulation-checks › Run 100-game statistical combat proofs',
    'nightly-validation.yml › full-statistical-proofs › Run full-size statistical and perf proof suites',
  ];
  assert.deepEqual(
    jestSteps.sort(),
    [...Object.keys(MODELED), ...PERF_LANES].sort(),
  );

  const steps = {};
  for (const [key, envs] of Object.entries(MODELED)) {
    const [file, jobName, stepName] = key.split(' › ');
    const job = workflows[file].jobs[jobName];
    const step = job.steps.find((s) => s.name === stepName);
    const env = { ...workflows[file].env, ...job.env, ...step.env };
    const modeled = Object.fromEntries(
      Object.entries(env).filter(([name]) => MODELED_ENV_VARS.has(name)),
    );
    for (const expected of envs) assert.deepEqual(modeled, expected, key);
    steps[stepName] = step.run;
  }
  assert.match(steps['Run package tests'], /--project unit\b/);
  assert.match(
    steps['Run unit tests with coverage thresholds'],
    /--selectProjects unit\b/,
  );
  // The static check list starts Jest in two checks, neither with an env.
  const jestChecks = staticChecks.filter(({ run }) =>
    startsJest(run.join('\n'), scripts, readFile),
  );
  assert.deepEqual(
    jestChecks.map(({ name, env }) => ({ name, env })),
    [
      { name: 'Test BV converted-input provenance gate', env: undefined },
      { name: 'A11y Tests', env: undefined },
    ],
  );
  const [bvProvenance, a11y] = jestChecks.map(({ run }) => run.join('\n'));
  assert.match(a11y, /--selectProjects a11y\b/);
  assert.match(bvProvenance, /--selectProjects unit\b/);
  assert.deepEqual(
    bvProvenance.split('--runTestsByPath ')[1].trim().split(/\s+/),
    BV_PROVENANCE_FILES,
  );
  // The combat step runs exactly the file the guard and the combat gate name.
  assert.equal(
    steps['Run full-size combat proofs'].trim(),
    `node scripts/ci/background-step.mjs start combat-proofs -- npx jest --selectProjects unit --ci --cacheDirectory=.jest-cache --runTestsByPath ${COMBAT_PROOF_TEST}`,
  );
}

const readWorkflows = () =>
  Object.fromEntries(
    fs
      .readdirSync('.github/workflows')
      .filter((file) => /\.ya?ml$/.test(file))
      .map((file) => [
        file,
        parse(fs.readFileSync(`.github/workflows/${file}`, 'utf8')),
      ]),
  );
const readRepoFile = (rel) =>
  fs.existsSync(rel) ? fs.readFileSync(rel, 'utf8') : '';
const packageScripts = () =>
  JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts;

describe('check-agent-invariants planted-violation & real-tree proof', () => {
  it('passes cleanly on the real MekStation repository tree', () => {
    const repoRoot = path.resolve(import.meta.dirname, '..', '..');
    const result = auditAgentInvariants({ root: repoRoot });
    assert.equal(
      result.ok,
      true,
      `Expected 0 violations on real tree, got:\n${result.violations.map((v) => `${v.file}:${v.line} [${v.rule}] ${v.message}`).join('\n')}`,
    );
  });

  it('rejects src/app directory and next/navigation imports (no-app-router)', () => {
    const dir = createTempRepo({
      'src/app/page.tsx': 'export default function Page() { return null; }\n',
      'src/components/Nav.tsx':
        "import { useRouter } from 'next/navigation';\nexport const x = useRouter;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    const rules = result.violations.filter((v) => v.rule === 'no-app-router');
    assert.equal(rules.length, 2);
  });

  it('rejects SQLite/fs/server runtime imports in browser components while allowing import type', () => {
    const dir = createTempRepo({
      'src/components/Good.tsx':
        "import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';\nexport type T = IMatchStore;\n",
      'src/components/BadSqlite.tsx':
        "import Database from 'better-sqlite3';\nexport const db = Database;\n",
      'src/pages/BadServer.tsx':
        "import { ServerMatchHost } from '@/lib/multiplayer/server/ServerMatchHost';\nexport const h = ServerMatchHost;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(
      result.violations.filter(
        (v) => v.rule === 'no-server-runtime-imports-in-browser',
      ).length,
      2,
    );
  });

  it('rejects React/Zustand/component imports in multiplayer server and API helpers', () => {
    const dir = createTempRepo({
      'src/lib/multiplayer/server/BadHost.ts':
        "import { useState } from 'react';\nexport const x = useState;\n",
      'packages/server/src/api-routes/BadApi.ts':
        "import { useGameplayStore } from '@/stores/useGameplayStore';\nexport const y = useGameplayStore;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(
      result.violations.filter((v) => v.rule === 'no-browser-imports-in-server')
        .length,
      2,
    );
  });

  it('enforces validation layer direction types -> utils -> services', () => {
    const dir = createTempRepo({
      'src/types/validation/BadType.ts':
        "import { helper } from '@/utils/validation/helper';\nexport const h = helper;\n",
      'src/utils/validation/BadUtil.ts':
        "import { svc } from '@/services/validation/svc';\nexport const s = svc;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(
      result.violations.filter((v) => v.rule === 'validation-layer-direction')
        .length,
      2,
    );
  });

  it('rejects @/ or ../src/ imports in new e2e specs', () => {
    const dir = createTempRepo({
      'e2e/new-leak.spec.ts':
        "import { Foo } from '@/services/Foo';\nexport const x = Foo;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(result.violations[0].rule, 'no-e2e-app-imports');
  });

  it('rejects ambient Math.random() in packages/engine/src/engine/', () => {
    const dir = createTempRepo({
      'src/engine/BadEngine.ts':
        'export function roll() { return Math.random(); }\n',
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(
      result.violations.filter((v) => v.rule === 'no-unseeded-engine-random')
        .length,
      1,
    );
  });

  it('rejects a screen that draws its own icon, and allows artwork and comments', () => {
    const drawing = 'export const A = () => <svg><path d="M1 1" /></svg>;\n';
    const dir = createTempRepo({
      'src/components/x/Own.tsx': drawing,
      'src/components/x/Frame.tsx': 'export const A = () => <SvgIcon />;\n',
      'src/components/x/Sign.tsx':
        "export const A = () => <b>{open ? '▾' : '⚠'}</b>;\n",
      'src/components/x/Fine.tsx':
        '/* ✓ <svg> */\n// ✕\nexport const A = () => <AppIcon name="check" />;\n',
      'src/components/gameplay/minimap/Board.tsx': drawing,
      'src/components/gameplay/ArmorSilhouette.tsx': drawing,
      'src/components/gameplay/ArmorButton.tsx': drawing,
      // Comment marks inside a string open no comment.
      'src/components/x/Upload.tsx': [
        'export const A = () => <input accept="image/*" />;',
        drawing.trim().replace('A', 'B'),
        '/** A doc comment. */',
        "export const c = 'https://x'; export const d = () => <svg />;",
        '',
      ].join('\n'),
    });
    const found = auditAgentInvariants({ root: dir })
      .violations.filter((v) => v.rule === 'one-icon-component')
      .map((v) => `${v.file}:${v.line}`)
      .sort();
    assert.deepEqual(found, [
      'src/components/gameplay/ArmorButton.tsx:1',
      'src/components/x/Frame.tsx:1',
      'src/components/x/Own.tsx:1',
      'src/components/x/Sign.tsx:1',
      'src/components/x/Upload.tsx:2',
      'src/components/x/Upload.tsx:4',
    ]);
  });

  it('reuses comments and imports without rescanning unchanged files', () => {
    const dir = createTempRepo({
      'src/components/x/Own.tsx':
        "/* ✓\n * <svg>\n */\nexport const a = 'image/*'; // ✕\nexport const A = () => <svg />;\nexport const b = 'rounded-lg';\n",
      'src/components/gameplay/compactBattle/Size.ts':
        '/** surface?.phone\n */\nexport const a = surface?.phone;\n',
      'src/components/gameplay/GameplayLayout.tsx':
        "/* <dialog /> */\nimport { Button } from '@/components/ui';\n",
    });
    const refuseRescan = `import { registerHooks } from 'node:module';
      registerHooks({
        load(url, context, next) {
          if (url.endsWith('/source-scanner.ts') || url.endsWith('/ast-signals.mjs'))
            throw new Error('rescanned unchanged file');
          return next(url, context);
        },
      });`;
    const run = (...nodeArgs) => {
      const { status, stdout, stderr } = spawnSync(
        process.execPath,
        [...nodeArgs, CHECKER, '--root', dir, '--json'],
        { encoding: 'utf8' },
      );
      assert.equal(stderr, '');
      assert.equal(status, 1);
      return JSON.parse(stdout);
    };
    const hook = `data:text/javascript,${encodeURIComponent(refuseRescan)}`;

    const first = run();
    assert.deepEqual(
      first.violations.map((v) => `${v.rule} ${v.file}:${v.line}`).sort(),
      [
        'battle-control-owner src/components/gameplay/compactBattle/Size.ts:3',
        'battle-window-owner src/components/gameplay/GameplayLayout.tsx:2',
        'design-system src/components/x/Own.tsx:6',
        'one-icon-component src/components/x/Own.tsx:5',
      ],
    );
    assert.deepEqual(run('--import', hook), first);
  });

  describe('design-system', () => {
    const found = (files) =>
      auditAgentInvariants({ root: createTempRepo(files) })
        .violations.filter((v) => v.rule === 'design-system')
        .map((v) => `${path.posix.basename(v.file)}:${v.line} ${v.message}`)
        .map((text) => text.split('. ')[0].replace(' outside the system', ''))
        .sort();

    it('rejects a corner, a step and an edge of its own', () => {
      assert.deepEqual(
        found({
          'src/components/x/Corner.tsx':
            "export const a = 'flex rounded-lg p-4';\nexport const b = 'flex-1 rounded p-4';\nexport const c = 'sm:rounded-t-[9px]';\n",
          'src/components/x/Space.tsx':
            "export const a = 'flex gap-5';\nexport const b = 'sm:-mt-1.5';\nexport const c = 'p-[10px]!';\n",
          'src/pages/Edge.tsx':
            "export const a = 'border border-border-theme-subtle';\nexport const b = 'divide-y divide-gray-700';\n",
          'src/components/x/Sheet.module.css':
            '.a {\n  border-radius: 9px;\n  padding: 8px 10px;\n  border: 1px solid var(--border-default);\n}\n',
        }),
        [
          'Corner.tsx:1 Corner: rounded-lg',
          'Corner.tsx:2 Corner: rounded',
          'Corner.tsx:3 Corner: rounded-t-[9px]',
          'Edge.tsx:1 Edge: border-border-theme-subtle',
          'Edge.tsx:2 Edge: divide-gray-700',
          'Sheet.module.css:2 Corner: 9px',
          'Sheet.module.css:3 Space: 10px',
          'Sheet.module.css:4 Edge: var(--border-default)',
          'Space.tsx:1 Space: gap-5',
          'Space.tsx:2 Space: -mt-1.5',
          'Space.tsx:3 Space: p-[10px]',
        ],
      );
    });

    it('rejects a text size and a weight of its own', () => {
      assert.deepEqual(
        found({
          'src/components/x/Text.tsx':
            "export const a = 'text-lg sm:text-[13px]';\nexport const b = 'text-base/5 font-medium';\nexport const c = '[&_p]:text-2xl hover:font-bold font-[650]';\nexport const d = 'text-[min(0.8rem,13px)]';\nexport const e = '@[32rem]:text-[11px] data-[on=true]:font-medium';\n",
          'src/components/x/Text.module.css':
            '.a {\n  font-size: 13px;\n  font-weight: 700;\n}\n',
        }),
        [
          'Text.module.css:2 Text size: 13px',
          'Text.module.css:3 Text weight: 700',
          'Text.tsx:1 Text size: text-[13px]',
          'Text.tsx:1 Text size: text-lg',
          'Text.tsx:2 Text size: text-base/5',
          'Text.tsx:2 Text weight: font-medium',
          'Text.tsx:3 Text size: text-2xl',
          'Text.tsx:3 Text weight: font-[650]',
          'Text.tsx:3 Text weight: font-bold',
          'Text.tsx:4 Text size: text-[min(0.8rem,13px)]',
          'Text.tsx:5 Text size: text-[11px]',
          'Text.tsx:5 Text weight: font-medium',
        ],
      );
    });

    it('accepts the five text sizes, two weights and text colours', () => {
      assert.deepEqual(
        found({
          'src/components/x/Text.tsx':
            "// text-lg font-bold\nexport const a = 'text-xs text-sm text-card text-section sm:text-page font-normal font-semibold font-mono';\nexport const b = 'text-accent text-[#fff] text-[var(--ink)] text-center';\n",
          'src/components/x/Text.module.css':
            '.a {\n  font-size: 0.875rem;\n  font-weight: 600;\n}\n.b {\n  font-size: inherit;\n  font-weight: normal;\n}\n',
        }),
        [],
      );
    });

    it('accepts the system, coloured edges and sentences on and off the board', () => {
      assert.deepEqual(
        found({
          'src/components/x/Good.tsx':
            "// rounded-lg\nexport const a = 'rounded-box p-4 -mb-px gap-0.5 border-edge-press border-red-500 hover:border-border-theme-strong pb-[calc(1rem+3px)]';\nexport const b = 'Half a ton is rounded up.';\n",
          'src/components/x/Good.module.css':
            '/* padding: 5px; */\n.a { padding: 8px; }\n.b {\n  border-radius: 50%;\n  padding: 0 1rem;\n  border-color: var(--edge-box);\n}\n',
          'src/components/gameplay/compactBattle/Bar.tsx':
            "export const a = 'rounded-control p-2';\n",
        }),
        [],
      );
    });

    it('also rejects off-scale corners and spacing in battle and hosted controls', () => {
      assert.deepEqual(
        found({
          'src/components/gameplay/compactBattle/Bar.tsx':
            "export const a = 'rounded-lg p-5';\n",
          'src/components/multiplayer/NetworkedGameSurface.tsx':
            "export const b = 'p-5';\n",
        }).sort(),
        [
          'Bar.tsx:1 Corner: rounded-lg',
          'Bar.tsx:1 Space: p-5',
          'NetworkedGameSurface.tsx:1 Space: p-5',
        ],
      );
    });

    it('rejects a listed exception that is gone', () => {
      assert.deepEqual(
        found({
          'src/components/ui/Input.tsx': "export const a = 'pl-9 pr-3';\n",
        }),
        [
          'Input.tsx:1 Listed for "pr-9" in scripts/qc/design-system.mjs, but no longer has it',
        ],
      );
    });
  });

  describe('battle-window-owner', () => {
    const faultsIn = (files) =>
      auditAgentInvariants({ root: createTempRepo(files) })
        .violations.filter((v) => v.rule === 'battle-window-owner')
        .map(
          (v) =>
            `${path.posix.basename(v.file)}:${v.line} ${v.message.split('.')[0]}`,
        )
        .sort();

    it('protects the common glass itself and allows the solid accessibility preference', () => {
      const battle = 'src/components/gameplay/compactBattle/';
      assert.deepEqual(
        faultsIn({
          [battle + 'PlayableBattle.tsx']:
            "import './BattleWindow.module.css';",
          [battle + 'BattleWindow.module.css']:
            ".window { composes: glass from './BattleButton.module.css'; }",
          [battle + 'BattleButton.module.css']: [
            '.frame { --tool-glass: color-mix(in srgb, var(--tactical-surface) 58%, transparent); }',
            '.glass { background: var(--tool-glass); }',
            '@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {',
            '  .frame { --tool-glass: var(--tactical-surface); }',
            '}',
            '.frame { --tool-glass: var(--tactical-surface); }',
            '.glass { background: var(--tactical-primary); }',
            '@media (width < 500px) { .frame { --tool-glass: black; } }',
            '.glass { background-image: linear-gradient(black, black); }',
          ].join('\n'),
        }),
        [6, 7, 8, 9].map(
          (n) => `BattleButton.module.css:${n} Window background`,
        ),
      );
    });

    it('allows only the shared effects on the glass sheet, including applied utilities', () => {
      const battle = 'src/components/gameplay/compactBattle/';
      assert.deepEqual(
        faultsIn({
          [battle + 'PlayableBattle.tsx']:
            "import './BattleButton.module.css';",
          [battle + 'BattleButton.module.css']: [
            '.glass { background: var(--tool-glass); backdrop-filter: blur(5px); box-shadow: var(--button-rim); }',
            '.active { box-shadow: var(--selected-rim); }',
            '.panel { @apply bg-tactical-border; }',
            '.panel { box-shadow: 0 4px 8px black; }',
            '.panel { backdrop-filter: blur(5px); }',
            '.frame { --selected-rim: inset 0 0 0 80px black; }',
            '.frame { --button-rim: inset 0 0 0 80px black; }',
            '.glass { @apply bg-tactical-danger/10; }',
          ].join('\n'),
        }),
        [
          'BattleButton.module.css:3 Window background',
          ...[4, 5, 6, 7].map(
            (n) => 'BattleButton.module.css:' + n + ' Independent window style',
          ),
          'BattleButton.module.css:8 Window background',
        ],
      );
    });

    it('keeps solid status paint on marks and actions, even in the sheet that owns them', () => {
      const battle = 'src/components/gameplay/compactBattle/';
      const loss =
        '.content [data-armor-table] :is([data-breached], [data-lost])';
      const tint =
        'color-mix(in srgb, var(--tactical-danger-confirm) 32%, transparent)';
      assert.deepEqual(
        faultsIn({
          [battle + 'PlayableBattle.tsx']:
            "import './SheetNavigation.module.css'; import './Other.module.css';",
          [battle + 'Other.module.css']: `${loss} { background: ${tint}; }`,
          [battle + 'SheetNavigation.module.css']: [
            `${loss} { background: ${tint}; }`,
            `${loss} { background: color-mix( in srgb, var(--tactical-danger-confirm) 32%, transparent ); }`,
            `.panel { background: ${tint}; }`,
            `${loss}, .panel { background: ${tint}; }`,
            `.panel { ${loss} { background: ${tint}; } }`,
            `${loss} { background: var(--tactical-danger-confirm); }`,
            `${loss} { background: ${tint}, url(opaque.png); }`,
            `${loss} { background: ${tint.replace('32%', '95%')}; }`,
            `${loss} { --tool-glass: ${tint}; }`,
          ].join('\n'),
        }),
        [
          'Other.module.css:1 Window background',
          ...[3, 4, 5, 6, 7, 8, 9].map(
            (n) => 'SheetNavigation.module.css:' + n + ' Window background',
          ),
        ],
      );
      assert.deepEqual(
        faultsIn({
          [battle + 'PlayableBattle.tsx']:
            "import './BattleRoster.module.css'; import './BattleWindow.module.css';",
          [battle + 'BattleRoster.module.css']: [
            '.activeDot { width: 7px; height: 7px; background: var(--tactical-allied); }',
            '.roster [data-force-tone]::before { background: var(--side-color, var(--tactical-allied)); }',
            '.panel { background: var(--tactical-allied); }',
            '.panel { background: var(--tactical-text-secondary); }',
            '.panel { background: var(--tactical-border); }',
            '.panel { background: currentColor; }',
            '.panel { background: color-mix(in srgb, var(--tactical-danger) 95%, transparent); }',
            '.panel, .roster [data-force-tone]::before { background: var(--tactical-opposing); }',
            '.panel { @apply bg-tactical-border; }',
          ].join('\n'),
          [battle + 'BattleWindow.module.css']: [
            ".action[data-battle-action='primary'] { background: var(--tactical-primary); }",
            '.action[data-danger-confirm] { background: var(--tactical-danger-confirm); }',
            '.panel { background: var(--tactical-primary); }',
          ].join('\n'),
        }),
        [
          ...[3, 4, 5, 6, 7, 8, 9].map(
            (n) => 'BattleRoster.module.css:' + n + ' Window background',
          ),
          'BattleWindow.module.css:3 Window background',
        ],
      );
    });

    it('distinguishes side and heat marks from new panels using the same utility', () => {
      assert.deepEqual(
        faultsIn({
          'src/pages-modules/gameplay/GuidedBattleViewer.tsx': [
            'const meter = <div role="progressbar"><div className="bg-tactical-primary h-full" /></div>;',
            'const panel = <div className="bg-tactical-primary h-full" />;',
          ].join('\n'),
          'src/components/gameplay/GameplayLayout.tsx':
            "import './RecordSheetPanels.heat'; import '../multiplayer/SideMark';",
          'src/components/gameplay/RecordSheetPanels.heat.tsx': [
            'const tick = <span className="absolute w-px bg-current" />;',
            'const highlight = <aside className="bg-tactical-danger/15" />;',
            'const panel = <aside className="bg-current" />;',
            'const alert = <div className="bg-tactical-danger/95" />;',
            'const layer = <section className="bg-tactical-border" />;',
            'const window = <aside className="bg-tactical-heat-high" />;',
          ].join('\n'),
          'src/components/multiplayer/SideMark.tsx': [
            "const SIDE_LOOK = { player: 'bg-tactical-allied rounded-full' };",
            'const panel = <div className="bg-tactical-allied" />;',
            'const side = <aside className="bg-(--side-color)" />;',
            'const wash = <section className="bg-tactical-opposing/100" />;',
          ].join('\n'),
        }),
        [
          'GuidedBattleViewer.tsx:2 Window background',
          ...[3, 4, 5, 6].map(
            (n) => 'RecordSheetPanels.heat.tsx:' + n + ' Window background',
          ),
          ...[2, 3, 4].map((n) => 'SideMark.tsx:' + n + ' Window background'),
        ],
      );
    });

    it('only takes the open and resting rims from the shared battle button', () => {
      assert.deepEqual(
        faultsIn({
          'src/components/gameplay/compactBattle/PlayableBattle.tsx':
            "import './window.css';",
          'src/components/gameplay/compactBattle/window.css': [
            '.open { box-shadow: var(--selected-rim); }',
            '.closed { box-shadow: var(--button-rim); }',
            '.override { --selected-rim: 0 0 0 20px black; }',
            '.extra { box-shadow: var(--selected-rim), 0 0 3px black; }',
            '.custom { box-shadow: var(--local-rim); }',
            '.hover:hover { background: var(--tactical-surface-raised); }',
          ].join('\n'),
        }),
        [
          'window.css:3 Independent window style',
          'window.css:4 Independent window style',
          'window.css:5 Independent window style',
          'window.css:6 Window background',
        ],
      );
    });

    it('requires one complete allowed paint, including across lines and quoted style keys', () => {
      assert.deepEqual(
        faultsIn({
          'src/components/gameplay/GameplayLayout.tsx': [
            "import './pane.css';",
            'const a = { background: "transparent linear-gradient(black, black)" };',
            'const b = { "backgroundColor": "black" };',
            'const c = { background: "transparent", color: "white" };',
            'const d = { background: "transparent" + " url(solid.png)" };',
            "import './HexMapDisplay';",
            'const e = { filter: effect, background: "black" };',
          ].join('\n'),
          'src/components/gameplay/HexMapDisplay.tsx': [
            'const map = {',
            '  backgroundColor: BOARD_SURROUND_BACKDROP,',
            '};',
            'const popup = { backgroundColor: BOARD_SURROUND_BACKDROP + " url(solid.png)" };',
          ].join('\n'),
          'src/components/gameplay/pane.css': [
            '.cover { background: transparent linear-gradient(black, black); }',
            '.cover { background: none,',
            '  linear-gradient(black, black); }',
            '.cover { background: var(--tactical-danger) url(solid.png); }',
            '.cover { background: color-mix(in srgb, var(--tactical-text) 8%, transparent) url(tile.png); }',
            '.cover { background: var(--side-color, black); }',
            '.mark::before { width: 8px; height: 8px; background: var(--side-color, var(--tactical-allied)); }',
            '.hot { background: color-mix(in srgb,',
            ' var(--tactical-danger) 12%, transparent); }',
            '.dot::after { width: 8px; height: 8px; background: currentColor; }',
            '.range { background: transparent; }',
            '.pane { --tool-glass: var(--tactical-primary); }',
            '.pane { @apply bg-black drop-shadow-lg; }',
          ].join('\n'),
        }),
        [
          'GameplayLayout.tsx:2 Window background',
          'GameplayLayout.tsx:3 Window background',
          'GameplayLayout.tsx:5 Window background',
          'GameplayLayout.tsx:7 Window background',
          'HexMapDisplay.tsx:4 Window background',
          'pane.css:1 Window background',
          'pane.css:12 Window background',
          'pane.css:13 Independent window style',
          'pane.css:13 Window background',
          'pane.css:2 Window background',
          'pane.css:4 Window background',
          'pane.css:5 Window background',
          'pane.css:6 Window background',
        ],
      );
    });

    it('rejects window filters and fake rims but keeps icon contrast and focus indicators', () => {
      assert.deepEqual(
        faultsIn({
          'src/components/gameplay/GameplayLayout.tsx': [
            "import './panel.css';",
            'const a = <div className="hover:drop-shadow-lg" />;',
            'const b = <div className="drop-shadow-[0_0_4px_black]" />;',
            'const c = { WebkitBackdropFilter: "blur(5px)" };',
            'const d = { filter: "brightness(1.2) drop-shadow(0 1px black)" };',
            'const e = <div className="drop-shadow-none" />;',
          ].join('\n'),
          'src/components/gameplay/panel.css': [
            '.window { -webkit-backdrop-filter: blur(2px); }',
            '.window { filter: brightness(1)',
            '  drop-shadow(0 2px black); }',
            '.window { --button-rim: 0 0 0 8px black; }',
            '.window svg { filter: drop-shadow(0 0 1px black); }',
            '.focus { outline: 2px solid white; border: 1px solid; }',
            '.panel { -webkit-backdrop-filter: none; }',
            '.active { filter: brightness(1.1); }',
            '.panel, .panel svg { filter: drop-shadow(0 2px black); }',
          ].join('\n'),
        }),
        [
          'GameplayLayout.tsx:2 Independent window style',
          'GameplayLayout.tsx:3 Independent window style',
          'GameplayLayout.tsx:4 Independent window style',
          'GameplayLayout.tsx:5 Independent window style',
          'panel.css:1 Independent window style',
          'panel.css:2 Independent window style',
          'panel.css:4 Independent window style',
          'panel.css:9 Independent window style',
        ],
      );
    });

    it('recognises app windows behind aliases, namespaces and re-exports, including caller slots', () => {
      assert.deepEqual(
        faultsIn({
          'src/components/gameplay/GameplayLayout.tsx': [
            "import * as UI from '@/components/ui';",
            "import { PressCard as Tile } from '@/components/ui';",
            "import Prompt from '@/components/ui/Dialog.tsx';",
            "import { Panel } from './Barrel';",
            "import { Mark } from './Marks';",
            'const a = <UI.Notice />;',
          ].join('\n'),
          'src/components/gameplay/Barrel.ts':
            "export { Card as Panel } from '@/components/ui';",
          'src/components/gameplay/Marks.ts':
            "export { AppIcon as Mark } from '@/components/ui';",
          'src/pages/Room.tsx': [
            "import * as UI from '@/components/ui';",
            'const Room = () => <SoloBattleBoard info={<UI.Card />} />;',
          ].join('\n'),
        }),
        [
          'Barrel.ts:1 App window',
          'GameplayLayout.tsx:1 App window',
          'GameplayLayout.tsx:2 App window',
          'GameplayLayout.tsx:3 App window',
          'Room.tsx:2 App window',
        ],
      );
    });

    it('follows the home network, devices and address selector passed by the room', () => {
      assert.deepEqual(
        faultsIn({
          'src/pages/multiplayer/lobby/[roomCode].tsx': [
            "import { NetworkedGameSurface as Surface } from '@/components/multiplayer/NetworkedGameSurfaceLoader';",
            "import { Door } from '@/components/multiplayer/HomeDoorControl';",
            "import { Button } from '@/components/ui';",
            'function Room() {',
            '  if (!launched) return <Button />;',
            '  const homeDoor = <Door />;',
            '  return <Surface fitViewport roomHeader={open && homeDoor} />;',
            '}',
          ].join('\n'),
          'src/components/multiplayer/HomeDoorControl.tsx': [
            "import { Devices } from './HomeDoorDevices';",
            "import { Address } from './HomeNetworkSelect';",
            'export const Door = () => <aside className="bg-surface-deep"><Devices /><Address /></aside>;',
          ].join('\n'),
          'src/components/multiplayer/HomeDoorDevices.tsx':
            "import { Disclosure } from '@/components/ui'; export const Devices = () => <Disclosure />;",
          'src/components/multiplayer/HomeNetworkSelect.tsx':
            "import { Select } from '@/components/ui'; export const Address = () => <Select />;",
        }),
        [
          'HomeDoorControl.tsx:3 Window background',
          'HomeDoorDevices.tsx:1 App window',
          'HomeNetworkSelect.tsx:1 App window',
        ],
      );
    });

    it('checks a solo menu and local notice supplied to a lazy board, but not the report', () => {
      assert.deepEqual(
        faultsIn({
          'src/pages-modules/gameplay/campaigns/solo/SoloOperationsScreen.tsx':
            [
              "import { Notice as Failure, Button } from '@/components/ui';",
              "const SoloBattleBoard = dynamic(() => import('@/components/gameplay/soloBattle/SoloBattleBoard'));",
              'function Problem() { return <Failure />; }',
              'function Screen() {',
              '  if (complete) return <div className="bg-surface-deep"><Button /></div>;',
              '  return <SoloBattleBoard notice={error && <Problem />} />;',
              '}',
            ].join('\n'),
          'src/components/gameplay/soloBattle/SoloBattleBoard.tsx':
            "import { Menu } from './SoloBattlePanels'; export const SoloBattleBoard = () => <Menu />;",
          'src/components/gameplay/soloBattle/SoloBattlePanels.tsx':
            "import { Button } from '@/components/ui'; export const Menu = () => <Button />;",
        }),
        [
          'SoloBattlePanels.tsx:1 App window',
          'SoloOperationsScreen.tsx:3 App window',
        ],
      );
    });

    it('checks a live connection helper and frame without bringing in its sign-in view', () => {
      assert.deepEqual(
        faultsIn({
          'src/pages/multiplayer/spectate/[matchId].tsx': [
            "import { LobbyMatchFrame, sessionErrorNotice } from '@/pages-modules/multiplayer/LobbyMatchFrame';",
            'const error = sessionErrorNotice(session);',
            'export const Watch = () => <LobbyMatchFrame notice={error}><NetworkedGameSurface fitViewport /></LobbyMatchFrame>;',
          ].join('\n'),
          'src/pages-modules/multiplayer/LobbyMatchFrame.tsx': [
            "import { Notice, Button } from '@/components/ui';",
            'export function SignIn() { return <Button />; }',
            'export function sessionErrorNotice() { return <Notice />; }',
            'export function LobbyMatchFrame({children}) { return <main className="shadow-md">{children}</main>; }',
          ].join('\n'),
        }),
        [
          'LobbyMatchFrame.tsx:3 App window',
          'LobbyMatchFrame.tsx:4 Independent window style',
        ],
      );
    });

    it('follows re-exported headers, delayed slots and their CSS without auditing lobby siblings', () => {
      assert.deepEqual(
        faultsIn({
          'src/pages/Room.tsx': [
            "import { Header, Frame } from './Frame';",
            "const Window = dynamic(() => import('./Window'));",
            'export const Room = () => playing ? <Frame><NetworkedGameSurface fitViewport roomHeader={<Header />} rejoin={<Window />} /></Frame> : <dialog />;',
          ].join('\n'),
          'src/pages/Frame.tsx': [
            "import { Notice } from '@/components/ui';",
            "export { RoomHeader as Header } from './RoomHeader';",
            'export function Form() { return <Notice />; }',
            'export function Frame({children}) { return <main>{children}</main>; }',
          ].join('\n'),
          'src/pages/RoomHeader.tsx':
            'export const RoomHeader = () => <div className="bg-red-900" />;',
          'src/pages/Window.tsx':
            "import styles from './window.module.css'; export default () => <section className={styles.window} />;",
          'src/pages/window.module.css': '.window { background: black; }',
        }),
        [
          'RoomHeader.tsx:1 Window background',
          'window.module.css:1 Window background',
        ],
      );
    });

    it('keeps the live co-op board out of the encounter frame and at viewport size', () => {
      assert.deepEqual(
        faultsIn({
          'src/pages/gameplay/encounters/[id].tsx': [
            "import { PageLayout } from '@/components/ui';",
            'const Encounter = () => <PageLayout>{active ? <CoopMissionTacticalPanel /> : <dialog />}<aside className="bg-red-950" /></PageLayout>;',
          ].join('\n'),
          'src/pages-modules/gameplay/encounters/CoopMissionTacticalPanel.tsx':
            [
              "import { Notice } from '@/components/ui';",
              'function Coop() {',
              '  if (!started) return <Notice />;',
              '  return <><dialog /><NetworkedGameSurface fitViewport={false} /></>;',
              '}',
            ].join('\n'),
        }),
        [
          'CoopMissionTacticalPanel.tsx:4 Independent dialog',
          'CoopMissionTacticalPanel.tsx:4 Inset battle map',
          '[id].tsx:2 App window',
          '[id].tsx:2 Window background',
        ],
      );
    });

    it('allows the same focus helper in a slot as on the board itself', () => {
      assert.deepEqual(
        faultsIn({
          'src/pages/gameplay/Room.tsx': [
            "import { trapFocus } from '@/components/ui/ModalOverlay';",
            "import { AppIcon } from '@/components/ui';",
            'export const Room = () => <SoloBattleBoard details={<section onKeyDown={trapFocus}><AppIcon name="map" /></section>} />;',
          ].join('\n'),
        }),
        [],
      );
    });

    it('keeps solid app fields and fake tactical backgrounds off the board', () => {
      const root = createTempRepo({
        'src/components/gameplay/GameplayLayout.tsx': [
          "import { Stepper as Count } from '@/components/ui';",
          "import { Select } from '@/components/ui/Input';",
          'const panel = <aside className="bg-tactical-text" />;',
          'const line = <aside style={{background: "var(--tactical-text)"}} />;',
        ].join('\n'),
      });
      assert.deepEqual(
        auditAgentInvariants({ root })
          .violations.filter((v) => v.rule === 'battle-window-owner')
          .map((v) => v.line)
          .sort(),
        [1, 2, 3, 4],
      );
    });

    it('rejects a private skin on a lazy panel, including native and utility spellings', () => {
      const root = createTempRepo({
        'src/components/gameplay/GameplayLayout.tsx':
          "import './board.css'; import('./Overlay'); import '../multiplayer/sharedScreen';",
        'src/components/gameplay/Overlay.tsx': [
          "import { Dialog as Popup } from '@/components/ui';",
          'const a = <section className="bg-red-900" />;',
          'const b = <aside className="bg-[#152332]" />;',
          'const c = <div style={{backgroundColor: chosen}} />;',
          'const d = <div className="shadow-[0_0_4px_black]" />;',
          'const e = <div role={"dialog"} />;',
          'const f = <span className="bg-transparent" />;',
        ].join('\n'),
        'src/components/gameplay/board.css': '@import "./skin.css";',
        'src/components/gameplay/skin.css': [
          '.menu { background-color: #112233; }',
          '.screen { background: var(--tactical-surface); }',
          '.panel { box-shadow: 0 1px 3px black; }',
          '.news { background-image: linear-gradient(black, black); }',
          '.shelf { --tool-glass: var(--tactical-surface); }',
          '.dot { background: transparent; }',
        ].join('\n'),
        'src/components/multiplayer/sharedScreen.tsx': [
          'const handoff = <div data-testid="pass-screen" className="bg-surface-deep" />;',
          'const menu = <div className="bg-surface-deep" />;',
        ].join('\n'),
      });
      const faults = auditAgentInvariants({ root })
        .violations.filter((v) => v.rule === 'battle-window-owner')
        .map((v) => path.posix.basename(v.file) + ':' + v.line)
        .sort();
      assert.deepEqual(faults, [
        'Overlay.tsx:1',
        'Overlay.tsx:2',
        'Overlay.tsx:3',
        'Overlay.tsx:4',
        'Overlay.tsx:5',
        'Overlay.tsx:6',
        'sharedScreen.tsx:2',
        'skin.css:1',
        'skin.css:2',
        'skin.css:3',
        'skin.css:4',
        'skin.css:5',
      ]);
    });

    it('follows the board through a re-export, dynamic import and sheet, without pulling in the lobby', () => {
      const root = createTempRepo({
        'src/components/gameplay/GameplayLayout.tsx':
          "import { Board } from './Board'; import type { Seat } from './Lobby';",
        'src/components/gameplay/Board.ts': "export * from './Round';",
        'src/components/gameplay/Round.tsx':
          "import { Notice as Banner } from '@/components/ui';\nimport('./News');\nimport './round.css';\nexport const bar = <div className=\"bg-surface-deep/85\" />;",
        'src/components/gameplay/News.tsx':
          "import { AppIcon } from '@/components/ui/AppIcon';\nconst pop = <dialog style={{backgroundColor: '#14181a'}} />;",
        'src/components/gameplay/round.css':
          '/* background: white; */\n.pop { backdrop-filter: blur(5px); }\n.alert { background:\n var(--hud-surface); }',
        'src/components/gameplay/Lobby.tsx':
          "import { Dialog } from '@/components/ui/Dialog';",
        'src/components/multiplayer/NetworkedGameSurface.tsx':
          "import { Modal } from '../ui/Modal';",
        'src/components/audit/replay/GameReplayPage.footer.tsx':
          'const bar = <div className="shadow-xl" />;',
      });
      const faults = auditAgentInvariants({ root })
        .violations.filter((v) => v.rule === 'battle-window-owner')
        .map(
          (v) =>
            `${path.posix.basename(v.file)}:${v.line} ${v.message.split('.')[0]}`,
        )
        .sort();
      assert.deepEqual(faults, [
        'GameReplayPage.footer.tsx:1 Independent window style',
        'NetworkedGameSurface.tsx:1 App window',
        'News.tsx:2 Independent dialog',
        'News.tsx:2 Window background',
        'Round.tsx:1 App window',
        'Round.tsx:4 Window background',
        'round.css:2 Independent window style',
        'round.css:3 Window background',
      ]);
    });
  });

  describe('battle-control-owner', () => {
    const BATTLE = 'src/components/gameplay/compactBattle';
    const SHOOTING = 'src/components/gameplay/AttackIntentComposer';
    const sheet = `${BATTLE}/BattleButton.module.css`;
    const found = (files) =>
      auditAgentInvariants({ root: createTempRepo(files) }).violations.filter(
        (v) => v.rule === 'battle-control-owner',
      );
    /** What it says of the planted files alone. */
    const foundIn = (planted) =>
      found({
        [sheet]: '.glass { --tool-glass: #fff8; clip-path: inset(50%); }\n',
        ...planted,
      })
        .filter((v) => Object.hasOwn(planted, v.file) && v.file !== sheet)
        .map((v) => `${path.posix.basename(v.file)}:${v.line} ${v.message}`)
        .sort();

    it('rejects a second button style', () => {
      const messages = foundIn({
        [`${BATTLE}/Glass.module.css`]:
          '/* --tool-glass */\n.own {\n  background: var(--tool-glass);\n}\n',
        [`${BATTLE}/Shot.module.css`]: '.own { --shot-glass: #fff8; }\n',
        [`${BATTLE}/Hidden.module.css`]:
          '.own {\n  clip-path: inset( 50% );\n}\n',
        [`${BATTLE}/Inline.tsx`]:
          "export const a = <b style={{ background: 'var(--tool-glass)' }} />;\n",
        // Allowed: taken from the shared sheet, only named, and another screen.
        [`${BATTLE}/Shared.module.css`]:
          "/* clip-path: inset(50%) */\n.own { composes: button from './BattleButton.module.css'; }\n",
        'src/components/customizer/Bench.module.css':
          '.own { clip-path: inset(50%); }\n',
      });
      assert.deepEqual(
        messages.map((text) => text.split('. ')[0]),
        [
          'Glass.module.css:3 A second button style',
          'Hidden.module.css:2 A second button style',
          'Inline.tsx:1 A second button style',
          'Shot.module.css:1 A second button style',
        ],
      );
    });

    it('rejects a second build of each listed control', () => {
      const marks = [
        'Close Game Master Tools',
        'Dump Ammunition',
        'Pass Activation',
        'Torso twist',
        'attack-focused-target',
        'battle-goal-full',
        'compact-hold',
        'compact-menu',
        'compact-orders',
        'compact-panel-close',
        'compact-pass',
        'compact-pending',
        'compact-status',
        'compact-system-orders',
        'compact-unit',
        'focused-movement-effects',
        'movement-lock-in-btn',
        'movement-risk',
        'movement-step',
        'sp-advance-phase-button',
        'undo-step',
        'volley-fire-button',
        'volley-hold-fire-button',
      ];
      const copies = Object.fromEntries(
        marks.map((mark, index) => [
          `${BATTLE}/Copy${index}.tsx`,
          `// one\nexport const a = <button data-testid="${mark}" />;\n`,
        ]),
      );
      const messages = foundIn({
        ...copies,
        [`${BATTLE}/Chosen.tsx`]:
          "export const a = (b) => <i data-testid={b ? undefined : 'undo-step'} />;\n",
        // Allowed: the owner, a selector that looks for the control, a longer
        // name, a comment, a test, and a copy with its step on the list.
        [`${BATTLE}/RecordButton.tsx`]:
          'export const a = <button data-testid="compact-unit" />;\n',
        [`${BATTLE}/Finder.tsx`]:
          "// 'compact-menu'\nexport const a = '[data-testid=\"compact-menu\"]';\nexport const b = 'compact-menu-open';\n",
        [`${BATTLE}/__tests__/Copy.test.tsx`]:
          'export const a = <button data-testid="compact-unit" />;\n',
        // A second hosted board with buttons of its own.
        'src/components/multiplayer/OlderBoard.tsx':
          'export const a = <button aria-label="Pass Activation" />;\nexport const b = <button data-testid="eject-button" />;\n',
      });
      assert.deepEqual(
        messages.map((text) =>
          text.replace(/ A second build of .*\("| *"\).*/g, ' '),
        ),
        [
          'Chosen.tsx:1 undo-step ',
          ...marks.map((mark, index) => `Copy${index}.tsx:2 ${mark} `),
          'OlderBoard.tsx:1 Pass Activation ',
          'OlderBoard.tsx:2 eject-button ',
        ].sort(),
      );
    });

    it('rejects a new size switch', () => {
      const messages = foundIn({
        [`${BATTLE}/A.tsx`]: '\nexport const a = surface?.phone && b;\n',
        [`${BATTLE}/B.ts`]: 'export const a = compact?.desktop;\n',
        [`${BATTLE}/C.ts`]: 'export const a = view.phoneLayout;\n',
        [`${BATTLE}/D.tsx`]: 'const phone = useBattleSurface()?.phone;\n',
        [`${BATTLE}/E.tsx`]: 'const { turning, phone } = useBattleSurface();\n',
        [`${BATTLE}/F.module.css`]: '.a {\n}\n[data-phone-battle] .b {\n}\n',
        'src/components/shared/G.tsx':
          "export const a = '[data-battle-root]';\n",
        // Allowed: another question to the surface, the size of the battle
        // itself, and a file with its reason on the list.
        [`${BATTLE}/H.tsx`]: 'export const a = surface?.turning;\n',
        [`${BATTLE}/I.module.css`]:
          '/* data-phone-battle */\n@container battle (width < 480px) {\n}\n',
        'src/components/gameplay/GameplayLayout.mapPanel.tsx':
          "export const a = '[data-battle-root]';\n",
      });
      assert.deepEqual(
        messages.map((text) => text.split('. ')[0]),
        [
          'A.tsx:2 A new size switch',
          'B.ts:1 A new size switch',
          'C.ts:1 A new size switch',
          'D.tsx:1 A new size switch',
          'E.tsx:1 A new size switch',
          'F.module.css:3 A new size switch',
          'G.tsx:1 A new size switch',
        ],
      );
    });

    it('rejects an exception that is no longer needed', () => {
      const kept = {
        [sheet]: '.glass { --tool-glass: #fff8; }\n',
        [`${SHOOTING}/ShotTotal.tsx`]:
          'export const a = <button data-testid="volley-fire-button" />;\n',
        'src/components/gameplay/GameplayLayout.mapPanel.tsx':
          "export const a = '[data-battle-root]';\n",
      };
      const stale = (files) =>
        found(files)
          .filter((v) => Object.hasOwn(kept, v.file))
          .map(
            (v) => `${path.posix.basename(v.file)} ${v.message.split('"')[1]}`,
          )
          .sort();
      // It fires but no longer holds fire.
      assert.deepEqual(stale(kept), ['ShotTotal.tsx volley-hold-fire-button']);
      assert.deepEqual(stale({ [sheet]: kept[sheet] }), [
        'GameplayLayout.mapPanel.tsx size',
        'ShotTotal.tsx volley-fire-button',
        'ShotTotal.tsx volley-hold-fire-button',
      ]);
    });
  });

  it('rejects wall-clock budgets that PR unit shards can run, and allows gated or perf-lane ones', () => {
    const timed = (bound) =>
      `const start = Date.now();\nwork();\nconst elapsed = Date.now() - start;\nconst avg = elapsed / 10;\n${bound}\n`;
    const dir = createTempRepo({
      // Flagged: helper loaded by an ordinary unit test, plus a direct one.
      'src/sim/__tests__/gen.test.ts': "import './gen.chunk.test-helpers';\n",
      'src/sim/__tests__/gen.chunk.test-helpers.ts': `it('budget', () => {\n${timed('expect(avg).toBeLessThan(10);')}});\n`,
      'src/sim/__tests__/hr.test.ts':
        "it('hr', () => {\nconst t0 = process.hrtime.bigint();\nconst t1 = process.hrtime.bigint();\nexpect(Number(t1 - t0) / 1e6).toBeLessThanOrEqual(5);\n});\n",
      // Allowed: perfIt and if gates declared from the perf env vars.
      'src/sim/__tests__/gated.test.ts': [
        "const perfIt = process.env.JEST_EXCLUDE_PERF_SENSITIVE !== 'true' ? it : it.skip;",
        "const assertBudget = process.env.SIMULATION_PERF_ASSERTIONS === 'true';",
        `perfIt('a', () => {\n${timed('expect(elapsed).toBeLessThan(10);')}});`,
        `it('b', () => {\n${timed('if (assertBudget) expect(avg).toBeLessThan(10);')}});`,
        'const derived = Boolean(process.env.FOG_OF_WAR_BROADCAST_BUDGET_MS) || assertBudget;',
        `it('d', () => {\n${timed('if (derived) expect(avg).toBeLessThan(10);')}});`,
        "it('c', () => { expect(run().durationMs).toBeGreaterThan(-1); });",
      ].join('\n'),
      // Allowed: only perf-sensitive test files load this helper.
      'packages/engine/src/simulation/__tests__/integration.test.ts':
        "import './integration.chunk.test-helpers';\n",
      'packages/engine/src/simulation/__tests__/integration.chunk.test-helpers.ts': `it('slow', () => {\n${timed('expect(elapsed).toBeLessThan(10);')}});\n`,
      // Not a measurement: timestamp bracketing and earlier timestamps.
      'src/sim/__tests__/stamps.test.ts':
        "it('s', () => {\nconst before = Date.now();\nconst sent = Date.now() - 50;\nconst after = Date.now();\nexpect(stamp()).toBeLessThanOrEqual(after);\nexpect(sent).toBeLessThan(before);\n});\n",
    });
    const result = auditAgentInvariants({ root: dir, postPrune: false });
    const hits = result.violations
      .filter((v) => v.rule === 'no-ungated-wall-clock-budgets')
      .map((v) => `${v.file}:${v.line}`);
    assert.deepEqual(hits.sort(), [
      'src/sim/__tests__/gen.chunk.test-helpers.ts:6',
      'src/sim/__tests__/hr.test.ts:4',
    ]);
  });

  const wallClockHits = (files) =>
    auditAgentInvariants({ root: createTempRepo(files), postPrune: false })
      .violations.filter((v) => v.rule === 'no-ungated-wall-clock-budgets')
      .map((v) => `${v.file}:${v.line}`)
      .sort();
  const clocked = (lines) =>
    [
      "it('t', () => {",
      'const start = performance.now();',
      'work();',
      'const elapsed = performance.now() - start;',
      ...lines,
      '});',
    ].join('\n') + '\n';

  it('rejects boolean, reversed and throughput budgets, not lower bounds on time', () => {
    const hits = wallClockHits({
      'src/sim/__tests__/forms.test.ts': clocked([
        'expect(elapsed < 5).toBe(true);', // 5
        'expect(5).toBeGreaterThan(elapsed);', // 6
        'const opsPerSec = 1000 / elapsed;',
        'expect(opsPerSec).toBeGreaterThan(100);', // 8
        'expect(elapsed >= 5).toBeFalsy();', // 9
        'expect(elapsed).not.toBeGreaterThan(5);', // 10
        'expect(100).toBeLessThan(opsPerSec);', // 11
        // Not budgets: a floor on time, a ceiling on throughput, a count.
        'expect(elapsed).toBeGreaterThanOrEqual(0);',
        'expect(elapsed > 0).toBe(true);',
        'expect(opsPerSec).toBeLessThan(1e12);',
        'const samples = [elapsed];',
        'expect(samples.length).toBeLessThan(2);',
      ]),
    });
    assert.deepEqual(hits, [
      'src/sim/__tests__/forms.test.ts:10',
      'src/sim/__tests__/forms.test.ts:11',
      'src/sim/__tests__/forms.test.ts:5',
      'src/sim/__tests__/forms.test.ts:6',
      'src/sim/__tests__/forms.test.ts:8',
      'src/sim/__tests__/forms.test.ts:9',
    ]);
  });

  it('evaluates gate polarity: a gate open in the shards is no gate', () => {
    const hits = wallClockHits({
      'src/sim/__tests__/polarity.test.ts': [
        "const excluded = process.env.JEST_EXCLUDE_PERF_SENSITIVE === 'true';",
        "const on = process.env.SIMULATION_PERF_ASSERTIONS === 'true';",
        "const shardIt = process.env.JEST_EXCLUDE_PERF_SENSITIVE === 'true' ? it : it.skip;",
        'const perfOnly = on ? it : it.skip;',
        clocked([
          'if (excluded) expect(elapsed).toBeLessThan(5);', // 9
          'if (!on) expect(elapsed).toBeLessThan(5);', // 10
          'if (on) {} else expect(elapsed).toBeLessThan(5);', // 11
          '!on && expect(elapsed).toBeLessThan(5);', // 12
          // Closed in every job without the perf env.
          'if (on) expect(elapsed).toBeLessThan(5);',
          'on && expect(elapsed).toBeLessThan(5);',
          'if (!excluded) expect(elapsed).toBeLessThan(5);',
        ]),
        clocked(['if (!on) return;', 'expect(elapsed).toBeLessThan(5);']),
        `shardIt('s', () => {\n${clocked(['expect(elapsed).toBeLessThan(5);'])}});`, // 31
        `perfOnly('p', () => {\n${clocked(['expect(elapsed).toBeLessThan(5);'])}});`,
      ].join('\n'),
    });
    assert.deepEqual(hits, [
      'src/sim/__tests__/polarity.test.ts:10',
      'src/sim/__tests__/polarity.test.ts:11',
      'src/sim/__tests__/polarity.test.ts:12',
      'src/sim/__tests__/polarity.test.ts:31',
      'src/sim/__tests__/polarity.test.ts:9',
    ]);
  });

  // simulation.test.ts's perfIt: closed where JEST_EXCLUDE_PERF_SENSITIVE is
  // true, open where nothing perf-related is set.
  const orPerfIt =
    "const perfIt = process.env.SIMULATION_PERF_ASSERTIONS === 'true' || process.env.JEST_EXCLUDE_PERF_SENSITIVE !== 'true' ? it : it.skip;\n";
  const gatedBudget = `perfIt('b', () => {\n${clocked(['expect(elapsed).toBeLessThan(5);'])}});\n`;

  it('rejects budgets in a11y and corpus jobs, which set no JEST_EXCLUDE_PERF_SENSITIVE', () => {
    const hits = wallClockHits({
      'src/ui/__tests__/panel.a11y.test.tsx': clocked([
        'expect(elapsed).toBeLessThan(5);', // 5
      ]),
      'src/ui/__tests__/gated.a11y.test.tsx': [
        "const on = process.env.SIMULATION_PERF_ASSERTIONS === 'true';",
        clocked(['if (on) expect(elapsed).toBeLessThan(5);']),
      ].join('\n'),
      'src/components/customizer/tabs/__tests__/realCatalog.families.test.ts':
        orPerfIt + gatedBudget, // 7
      'packages/engine/src/types/contracts/__tests__/unit.contract.test.ts':
        clocked([
          "if (process.env.JEST_EXCLUDE_PERF_SENSITIVE !== 'true') expect(elapsed).toBeLessThan(5);", // 5
        ]),
      // The same gate in an ordinary unit file is closed in its jobs.
      'src/sim/__tests__/unit.test.ts': orPerfIt + gatedBudget,
    });
    assert.deepEqual(hits, [
      'packages/engine/src/types/contracts/__tests__/unit.contract.test.ts:5',
      'src/components/customizer/tabs/__tests__/realCatalog.families.test.ts:7',
      'src/ui/__tests__/panel.a11y.test.tsx:5',
    ]);
  });

  it('rejects measured .durationMs fields, not literal ones', () => {
    const hits = wallClockHits({
      'src/ui/__tests__/anim.test.ts': [
        "it('a', () => {",
        'const anim = { durationMs: 200 };',
        'expect(anim.durationMs).toBeLessThanOrEqual(300);',
        "expect({ 'durationMs': 5 }.durationMs).toBeLessThan(10);",
        'const t0 = performance.now();',
        'const timed = { durationMs: performance.now() - t0 };',
        'expect(timed.durationMs).toBeLessThan(5);', // 7
        'const result = runBatch();',
        'expect(result.durationMs).toBeLessThan(100);', // 9
        'expect(runBatch().durationMs).toBeLessThan(100);', // 10
        'const copy = { ...runBatch() };',
        'expect(copy.durationMs).toBeLessThan(100);', // 12
        'expect({ ...runBatch(), durationMs: 5 }.durationMs).toBeLessThan(10);',
        '});',
      ].join('\n'),
    });
    assert.deepEqual(hits, [
      'src/ui/__tests__/anim.test.ts:10',
      'src/ui/__tests__/anim.test.ts:12',
      'src/ui/__tests__/anim.test.ts:7',
      'src/ui/__tests__/anim.test.ts:9',
    ]);
  });

  it('pins the job surfaces: a11y env, unloaded helpers, split suites in coverage, bv-provenance', () => {
    const hits = wallClockHits({
      // Open in the a11y job, which sets no JEST_EXCLUDE_PERF_SENSITIVE.
      'src/ui/__tests__/perf.a11y.test.tsx': orPerfIt + gatedBudget, // 7
      // No entry is seen to load it, so every job env applies.
      'src/sim/__tests__/orphan.test-helpers.ts': orPerfIt + gatedBudget, // 7
      // Closed in the corpus shard, open in Nightly coverage.
      'src/components/customizer/tabs/__tests__/realCatalog.battlemechs.1.test.ts':
        clocked([
          "if (process.env.JEST_SPLIT_CORPUS !== 'true') expect(elapsed).toBeLessThan(5);", // 5
        ]),
      // Static Checks' bv-provenance lane sets no perf env.
      'scripts/unit-parity/__tests__/unit-bv-provenance.test.ts':
        orPerfIt + gatedBudget, // 7
      // Loaded only by an ordinary unit test: closed in its jobs.
      'src/sim/__tests__/loader.test.ts': "import './loaded.test-helpers';\n",
      'src/sim/__tests__/loaded.test-helpers.ts': orPerfIt + gatedBudget,
    });
    assert.deepEqual(hits, [
      'scripts/unit-parity/__tests__/unit-bv-provenance.test.ts:7',
      'src/components/customizer/tabs/__tests__/realCatalog.battlemechs.1.test.ts:5',
      'src/sim/__tests__/orphan.test-helpers.ts:7',
      'src/ui/__tests__/perf.a11y.test.tsx:7',
    ]);
  });

  it('models "Run full-size combat proofs", which runs its file with no perf env', () => {
    const excludeGate =
      "if (process.env.JEST_EXCLUDE_PERF_SENSITIVE !== 'true') expect(elapsed).toBeLessThan(5);";
    const hits = wallClockHits({
      // Perf-sensitive: no unit shard or coverage job runs it, but this step does.
      [COMBAT_PROOF_TEST]: [
        clocked(['expect(elapsed).toBeLessThan(5);']), // 5
        clocked([excludeGate]), // 11
        clocked([
          "if (process.env.SIMULATION_PERF_ASSERTIONS === 'true') expect(elapsed).toBeLessThan(5);",
        ]),
      ].join(''),
      // Not that file: closed in every job that runs it.
      'packages/engine/src/utils/gameplay/__tests__/heat.test.ts': clocked([
        excludeGate,
      ]),
    });
    assert.deepEqual(hits, [
      `${COMBAT_PROOF_TEST}:11`,
      `${COMBAT_PROOF_TEST}:5`,
    ]);
  });

  it('treats variables outside MODELED_ENV_VARS as unknown, so their gates stay open', () => {
    const hits = wallClockHits({
      'src/sim/__tests__/env.test.ts': clocked([
        "if (process.env.NODE_ENV === 'test') expect(elapsed).toBeLessThan(5);", // 5
        'if (process.env.JEST_WORKER_ID) expect(elapsed).toBeLessThan(5);', // 6
        'if (process.env.CI) expect(elapsed).toBeLessThan(5);', // 7
        "if (process.env['GITHUB_ACTIONS']) expect(elapsed).toBeLessThan(5);", // 8
        'if (process.env.X_BUDGET_MS) expect(elapsed).toBeLessThan(5);', // 9
        // Modeled: unset in every job without a perf lane (pinned below).
        'if (process.env.FOG_OF_WAR_BROADCAST_BUDGET_MS) expect(elapsed).toBeLessThan(5);',
        "if (process.env.SIMULATION_PERF_ASSERTIONS === 'true') expect(elapsed).toBeLessThan(5);",
      ]),
    });
    assert.deepEqual(hits, [
      'src/sim/__tests__/env.test.ts:5',
      'src/sim/__tests__/env.test.ts:6',
      'src/sim/__tests__/env.test.ts:7',
      'src/sim/__tests__/env.test.ts:8',
      'src/sim/__tests__/env.test.ts:9',
    ]);
  });

  it('evaluates a gate name only when it is declared exactly once', () => {
    // The later `on` must not lend its initializer to the shadowed one.
    const hits = wallClockHits({
      'src/sim/__tests__/shadow.test.ts': [
        clocked([
          'const on = true;',
          'if (on) expect(elapsed).toBeLessThan(5);', // 6
        ]),
        "const on = process.env.SIMULATION_PERF_ASSERTIONS === 'true';",
      ].join('\n'),
    });
    assert.deepEqual(hits, ['src/sim/__tests__/shadow.test.ts:6']);
  });

  it("models each Jest step's env as the workflows set it", () => {
    assertJestStepsModeled(readWorkflows(), packageScripts(), readRepoFile);
  });

  it('goes red on an unmodeled Jest step, direct or through package scripts, or a stray modeled variable', () => {
    const stepOf = (workflows, jobName, stepName) =>
      workflows['pr-checks.yml'].jobs[jobName].steps.find(
        (s) => s.name === stepName,
      );
    const plant = (run) => (workflows) => {
      workflows['pr-checks.yml'].jobs['static-checks'].steps.push({
        name: 'Planted step',
        run,
      });
    };
    const withEnv = (jobName, stepName, env) => (workflows) => {
      const step = stepOf(workflows, jobName, stepName);
      step.env = { ...step.env, ...env };
    };
    const cases = {
      'planted `node node_modules/jest/bin/jest.js`': plant(
        'node node_modules/jest/bin/jest.js --ci',
      ),
      'planted `npm test`': plant('npm test -- --ci'),
      'planted `npm run test:coverage`': plant('npm run test:coverage'),
      'planted `npm run verify:full`': plant('npm run verify:full'),
      'planted `npx tsx` of a script that spawns Jest': plant(
        'npx tsx scripts/jest/run-jest-lane.mjs stable',
      ),
      'the combat proofs set JEST_EXCLUDE_PERF_SENSITIVE': withEnv(
        'catalog-and-model-tests',
        'Run full-size combat proofs',
        { JEST_EXCLUDE_PERF_SENSITIVE: 'true' },
      ),
      'the package tests set VIRTUALIZED_RENDER_BUDGET_MS': withEnv(
        'web-tests',
        'Run package tests',
        { VIRTUALIZED_RENDER_BUDGET_MS: '5' },
      ),
      'Miniature model tests drops the package tests env': (workflows) => {
        delete stepOf(
          workflows,
          'catalog-and-model-tests',
          'Miniature model tests',
        ).env;
      },
      'the combat proofs run another file': (workflows) => {
        stepOf(
          workflows,
          'catalog-and-model-tests',
          'Run full-size combat proofs',
        ).run = 'npx jest --selectProjects unit --runTestsByPath x.test.ts';
      },
    };
    const real = readWorkflows();
    const scripts = packageScripts();
    for (const [name, mutate] of Object.entries(cases)) {
      const workflows = structuredClone(real);
      mutate(workflows);
      assert.throws(
        () => assertJestStepsModeled(workflows, scripts, readRepoFile),
        assert.AssertionError,
        name,
      );
    }
  });

  it('rejects legacy imports, forbidden ServiceImpl/V2 suffixes, and production test-reset hooks', () => {
    const dir = createTempRepo({
      'src/services/BadServiceImpl.ts':
        "import { x } from '@/types/systemComponents';\nimport { _resetDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';\nexport class FooV2 { run() { _resetDefaultMatchStore(); return x; } }\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    const matches = result.violations.filter(
      (v) => v.rule === 'no-legacy-paths-and-suffixes',
    );
    assert.ok(
      matches.length >= 4,
      `Expected >= 4 legacy/suffix/hook violations, got ${matches.length}`,
    );
  });

  it('rejects root src/ or react imports inside desktop/electron and desktop/services', () => {
    const dir = createTempRepo({
      'desktop/electron/badMain.ts':
        "import { something } from '../../src/lib/foo';\nexport const x = something;\n",
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    assert.equal(result.violations[0].rule, 'desktop-no-root-browser-imports');
  });

  it('rejects external workflow bleed and broken backticked paths in AGENTS.md', () => {
    const dir = createTempRepo({
      'AGENTS.md': 'See `src/does/not/exist.ts` for details.\n',
      'src/bleed.ts':
        '// Check Open Brain before deploying.\nexport const x = 1;\n',
    });
    const result = auditAgentInvariants({ root: dir, postPrune: true });
    assert.equal(result.ok, false);
    assert.ok(
      result.violations.some((v) => v.rule === 'agent-doc-path-integrity'),
    );
    assert.ok(
      result.violations.some((v) => v.rule === 'no-external-workflow-bleed'),
    );
  });

  it('rejects reintroduced deprecated clutter by default and allows subdirectory AGENTS.md', () => {
    const dir = createTempRepo({
      'AGENTS.md': '# Root instructions\n',
      '.cursorrules': '# stale rules\n',
      'src/engine/AGENTS.md': '# domain guide\n',
    });
    const result = auditAgentInvariants({ root: dir });
    assert.equal(result.ok, false);
    const clutter = result.violations.filter(
      (v) => v.rule === 'no-legacy-agent-clutter',
    );
    assert.deepEqual(
      clutter.map((v) => v.file),
      ['.cursorrules'],
    );
  });

  it('rejects a reintroduced docs/plans file', () => {
    const dir = createTempRepo({ 'docs/plans/new-plan.md': '# plan\n' });
    const result = auditAgentInvariants({ root: dir });
    assert.deepEqual(
      result.violations
        .filter((v) => v.rule === 'no-legacy-agent-clutter')
        .map((v) => v.file),
      ['docs/plans'],
    );
  });

  it('ignores git-ignored leftovers under a banned path', () => {
    const dir = createTempRepo({
      '.gitignore': '.opencode/node_modules/\n.opencode/package.json\n',
      '.opencode/package.json': '{}\n',
      '.opencode/node_modules/pkg/index.js': 'module.exports = 1;\n',
    });
    const result = auditAgentInvariants({ root: dir });
    assert.ok(
      !result.violations.some((v) => v.rule === 'no-legacy-agent-clutter'),
      result.violations.map((v) => `${v.file} [${v.rule}]`).join('\n'),
    );
  });

  it('skips the clutter ban when postPrune is false', () => {
    const dir = createTempRepo({ '.cursorrules': '# stale rules\n' });
    const result = auditAgentInvariants({ root: dir, postPrune: false });
    assert.ok(
      !result.violations.some((v) => v.rule === 'no-legacy-agent-clutter'),
    );
  });
});
