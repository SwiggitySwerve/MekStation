import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { parse } from 'yaml';

import { STATIC_CHECKS } from '../ci/static-checks.mjs';
import { auditAgentInvariants } from '../qc/check-agent-invariants.mjs';
import {
  BV_PROVENANCE_FILES,
  COMBAT_SUITE_FILES,
  JOB_ENVS,
  MODELED_ENV_VARS,
} from '../qc/wall-clock-gate-env.mjs';

const tempDirs = [];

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
// Starts Jest only through a module it loads (cached-tests.js).
const JEST_LAUNCHER_FILES = new Set(['scripts/jest/seed-tests.js']);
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
    if (JEST_LAUNCHER_FILES.has(file) || JEST_LAUNCH_RE.test(readFile(file)))
      return true;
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
      ['engine', 'play', 'server', 'web'].flatMap((name) =>
        ['Run package tests', 'Run campaign calendar tests west of UTC'].map(
          (step) => [
            `pr-checks.yml › ${name}-tests › ${step}`,
            [JOB_ENVS.packageTests],
          ],
        ),
      ),
    ),
    'pr-checks.yml › catalog-and-model-tests › Run corpus tests': [
      JOB_ENVS.corpus,
    ],
    'pr-checks.yml › catalog-and-model-tests › Validate Combat Suite': [
      JOB_ENVS.combatSuite,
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
  // The combat step runs Jest over exactly COMBAT_SUITE_FILES.
  assert.equal(
    steps['Validate Combat Suite'].trim(),
    'npm run validate:combat',
  );
  assert.equal(
    scripts['validate:combat'],
    'node scripts/qc/validate-combat-suite.mjs',
  );
  assert.match(
    readFile('scripts/qc/validate-combat-suite.mjs'),
    /'node_modules\/jest\/bin\/jest\.js',\s*'--runTestsByPath',\s*\.\.\.COMBAT_VALIDATION_TESTS,?\s*\]/,
  );
  assert.ok(
    COMBAT_SUITE_FILES.has(
      'packages/engine/src/simulation/__tests__/simulation-combat-integration.test.ts',
    ),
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

  it('rejects budgets in a11y and corpus jobs, which set no JEST_EXCLUDE_PERF_SENSITIVE', () => {
    // simulation.test.ts's perfIt: closed where JEST_EXCLUDE_PERF_SENSITIVE is
    // true, open where nothing perf-related is set.
    const orPerfIt =
      "const perfIt = process.env.SIMULATION_PERF_ASSERTIONS === 'true' || process.env.JEST_EXCLUDE_PERF_SENSITIVE !== 'true' ? it : it.skip;\n";
    const gatedBudget = `perfIt('b', () => {\n${clocked(['expect(elapsed).toBeLessThan(5);'])}});\n`;
    const hits = wallClockHits({
      'src/ui/__tests__/panel.a11y.test.tsx': clocked([
        'expect(elapsed).toBeLessThan(5);', // 5
      ]),
      'src/ui/__tests__/gated.a11y.test.tsx': [
        "const on = process.env.SIMULATION_PERF_ASSERTIONS === 'true';",
        clocked(['if (on) expect(elapsed).toBeLessThan(5);']),
      ].join('\n'),
      'packages/engine/src/services/units/__tests__/realCatalog.families.test.ts':
        orPerfIt + gatedBudget, // 7
      'packages/engine/src/types/contracts/__tests__/unit.contract.test.ts':
        clocked([
          "if (process.env.JEST_EXCLUDE_PERF_SENSITIVE !== 'true') expect(elapsed).toBeLessThan(5);", // 5
        ]),
      // The same gate in an ordinary unit file is closed in its jobs.
      'src/sim/__tests__/unit.test.ts': orPerfIt + gatedBudget,
    });
    assert.deepEqual(hits, [
      'packages/engine/src/services/units/__tests__/realCatalog.families.test.ts:7',
      'packages/engine/src/types/contracts/__tests__/unit.contract.test.ts:5',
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
    const orPerfIt =
      "const perfIt = process.env.SIMULATION_PERF_ASSERTIONS === 'true' || process.env.JEST_EXCLUDE_PERF_SENSITIVE !== 'true' ? it : it.skip;\n";
    const gatedBudget = `perfIt('b', () => {\n${clocked(['expect(elapsed).toBeLessThan(5);'])}});\n`;
    const hits = wallClockHits({
      // Open in the a11y job, which sets no JEST_EXCLUDE_PERF_SENSITIVE.
      'src/ui/__tests__/perf.a11y.test.tsx': orPerfIt + gatedBudget, // 7
      // No entry is seen to load it, so every job env applies.
      'src/sim/__tests__/orphan.test-helpers.ts': orPerfIt + gatedBudget, // 7
      // Closed in the corpus shard, open in Nightly coverage.
      'packages/engine/src/services/units/__tests__/realCatalog.battlemechs.1.test.ts':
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
      'packages/engine/src/services/units/__tests__/realCatalog.battlemechs.1.test.ts:5',
      'scripts/unit-parity/__tests__/unit-bv-provenance.test.ts:7',
      'src/sim/__tests__/orphan.test-helpers.ts:7',
      'src/ui/__tests__/perf.a11y.test.tsx:7',
    ]);
  });

  it('models Unit Tests 3/4 "Validate Combat Suite", which runs its files with no perf env', () => {
    const excludeGate =
      "if (process.env.JEST_EXCLUDE_PERF_SENSITIVE !== 'true') expect(elapsed).toBeLessThan(5);";
    const hits = wallClockHits({
      // Perf-sensitive: no unit shard or coverage job runs it, but this step does.
      'packages/engine/src/simulation/__tests__/simulation-combat-integration.test.ts':
        [
          clocked(['expect(elapsed).toBeLessThan(5);']), // 5
          clocked([excludeGate]), // 11
          clocked([
            "if (process.env.SIMULATION_PERF_ASSERTIONS === 'true') expect(elapsed).toBeLessThan(5);",
          ]),
        ].join(''),
      // Closed in the unit shard and coverage, open in this step.
      'packages/engine/src/utils/gameplay/__tests__/heat.test.ts': clocked([
        excludeGate,
      ]), // 5
      // Not on COMBAT_VALIDATION_TESTS: closed in every job that runs it.
      'src/utils/gameplay/__tests__/heatOther.test.ts': clocked([excludeGate]),
    });
    assert.deepEqual(hits, [
      'packages/engine/src/simulation/__tests__/simulation-combat-integration.test.ts:11',
      'packages/engine/src/simulation/__tests__/simulation-combat-integration.test.ts:5',
      'packages/engine/src/utils/gameplay/__tests__/heat.test.ts:5',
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
      // package.json validate:combat → validate-combat-suite.mjs → jest/bin/jest.js
      'planted `npm run validate:combat`': plant('npm run validate:combat'),
      'planted `node node_modules/jest/bin/jest.js`': plant(
        'node node_modules/jest/bin/jest.js --ci',
      ),
      // test is `jest`.
      'planted `npm test`': plant('npm test -- --ci'),
      'planted seed-tests.js': plant(
        'node scripts/jest/seed-tests.js --import seed.json',
      ),
      // test:coverage is `jest --coverage`.
      'planted `npm run test:coverage`': plant('npm run test:coverage'),
      // verify:full → … && npm run validate:combat && …
      'planted `npm run verify:full`': plant('npm run verify:full'),
      'planted `npx tsx` of a script that spawns Jest': plant(
        'npx tsx scripts/jest/run-jest-lane.mjs stable',
      ),
      'Validate Combat Suite sets JEST_EXCLUDE_PERF_SENSITIVE': withEnv(
        'catalog-and-model-tests',
        'Validate Combat Suite',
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
      'Validate Combat Suite runs another script': (workflows) => {
        stepOf(
          workflows,
          'catalog-and-model-tests',
          'Validate Combat Suite',
        ).run = 'npm run lint && npm run validate:combat';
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
    // The script must run Jest over the list the guard reads.
    assert.throws(
      () =>
        assertJestStepsModeled(real, scripts, (rel) =>
          readRepoFile(rel).replace(
            '...COMBAT_VALIDATION_TESTS,',
            "...COMBAT_VALIDATION_TESTS.slice(1), 'x.test.ts',",
          ),
        ),
      assert.AssertionError,
    );
    assert.throws(
      () =>
        assertJestStepsModeled(
          real,
          {
            ...scripts,
            'validate:combat':
              'node scripts/qc/validate-combat-suite.mjs && npx jest --ci',
          },
          readRepoFile,
        ),
      assert.AssertionError,
    );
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
