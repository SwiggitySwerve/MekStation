import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'report-retry-passes.mjs',
);

/** One Playwright JSON-reporter spec: [title, line, status, ...attempts]. */
function spec([title, line, status, ...attempts]) {
  return {
    title,
    file: 'demo.spec.ts',
    line,
    column: 7,
    tests: [
      {
        projectName: 'chromium',
        expectedStatus: status === 'skipped' ? 'skipped' : 'passed',
        status,
        results: attempts.map(([result, message], retry) => ({
          status: result,
          retry,
          duration: 1000,
          ...(message
            ? { error: { message }, errors: [{ message }] }
            : { errors: [] }),
        })),
      },
    ],
  };
}

/** A report shaped like the CI one: rootDir is <workspace>/e2e. */
function report(workspace, specs) {
  return {
    config: { rootDir: path.join(workspace, 'e2e') },
    suites: [
      {
        title: 'demo.spec.ts',
        file: 'demo.spec.ts',
        specs: [],
        suites: [{ title: 'Demo suite', specs: specs.map(spec), suites: [] }],
      },
    ],
    errors: [],
  };
}

const PASS = ['plain pass', 10, 'expected', ['passed']];
const SKIP = ['skipped test', 20, 'skipped', ['skipped']];
const HARD = [
  'hard failure',
  30,
  'unexpected',
  ['failed', 'Error: always broken'],
  ['failed', 'Error: always broken'],
  ['failed', 'Error: always broken'],
];
const FLAKY = [
  'flaky at 50% | then fine',
  40,
  'flaky',
  // Real reports colour the message and continue it over several lines.
  [
    'failed',
    '\u001b[2mexpect(\u001b[22mlocator\u001b[2m).toHaveCount\u001b[22m failed\n\nExpected: 3',
  ],
  ['timedOut'],
  ['passed'],
];

function run(t, files, { summary = true } = {}) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-retry-pass-'));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const paths = [];
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(workspace, 'e2e-timings', name);
    paths.push(file);
    if (content === null) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      typeof content === 'string'
        ? content
        : JSON.stringify(report(workspace, content)),
    );
  }
  const summaryFile = path.join(workspace, 'summary.md');
  const env = { ...process.env, GITHUB_WORKSPACE: workspace };
  delete env.GITHUB_STEP_SUMMARY;
  if (summary) env.GITHUB_STEP_SUMMARY = summaryFile;
  const result = spawnSync(process.execPath, [script, ...paths], {
    cwd: workspace,
    encoding: 'utf8',
    env,
  });
  return {
    ...result,
    warnings: result.stdout
      .split('\n')
      .filter((l) => l.startsWith('::warning')),
    notices: result.stdout.split('\n').filter((l) => l.startsWith('::notice')),
    summary: fs.existsSync(summaryFile)
      ? fs.readFileSync(summaryFile, 'utf8')
      : null,
  };
}

test('annotates only the test that passed on retry', (t) => {
  const out = run(t, {
    'library-smoke.json': [PASS, SKIP, HARD, FLAKY],
  });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(out.warnings, [
    '::warning file=e2e/demo.spec.ts,line=40,title=E2E retry-pass (library-smoke)::Demo suite › flaky at 50%25 | then fine failed 2 time(s) before passing: expect(locator).toHaveCount failed',
  ]);
  assert.deepEqual(out.notices, []);
});

test('writes one summary table row per retry-pass', (t) => {
  const out = run(t, {
    'library-smoke.json': [PASS, SKIP, HARD, FLAKY],
  });
  assert.equal(out.status, 0, out.stderr);
  const rows = out.summary.split('\n').filter((l) => l.startsWith('|'));
  assert.deepEqual(rows, [
    '| Suite | Spec:line | Test | Attempts | First failure |',
    '| --- | --- | --- | --- | --- |',
    '| library-smoke | `e2e/demo.spec.ts:40` | Demo suite › flaky at 50% \\| then fine | 3 | expect(locator).toHaveCount failed |',
  ]);
});

test('a run with no retry-passes adds one line and no annotation', (t) => {
  const out = run(t, { 'gates.json': [PASS, SKIP, HARD] });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(out.warnings, []);
  assert.equal(out.summary.trim(), 'No E2E retry-passes (gates).');
});

test('a missing report is skipped and an unreadable one is a notice', (t) => {
  const out = run(t, {
    'gates.json': null,
    'data.json': '{ not json',
    'library-smoke.json': [FLAKY],
  });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /No Playwright report at .*gates\.json/);
  assert.equal(out.notices.length, 1);
  assert.match(
    out.notices[0],
    /^::notice title=E2E retry-pass report::Cannot read .*data\.json/,
  );
  assert.equal(out.warnings.length, 1);
});

test('a time-out with no message still names its status', (t) => {
  const out = run(t, {
    'data.json': [['slow once', 50, 'flaky', ['timedOut'], ['passed']]],
  });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(out.warnings, [
    '::warning file=e2e/demo.spec.ts,line=50,title=E2E retry-pass (data)::Demo suite › slow once failed 1 time(s) before passing: timedOut',
  ]);
});

test('runs without a step summary and with no arguments', (t) => {
  const out = run(t, { 'data.json': [FLAKY] }, { summary: false });
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.warnings.length, 1);
  assert.equal(out.summary, null);
  const bare = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(bare.status, 0, bare.stderr);
});

test('an unwritable step summary is a notice, not a failure', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-retry-summary-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    // A directory cannot be appended to.
    env: { ...process.env, GITHUB_STEP_SUMMARY: dir },
  });
  assert.equal(out.status, 0, out.stderr);
  assert.match(
    out.stdout,
    /^::notice title=E2E retry-pass report::Cannot write the step summary/m,
  );
});

test('a line break in a test title cannot start a log command', (t) => {
  const out = run(t, {
    'data.json': [
      [
        'multi\n::error::injected',
        60,
        'flaky',
        ['failed', 'Error: x'],
        ['passed'],
      ],
    ],
  });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(
    out.stdout.split('\n').filter((l) => l.startsWith('::error')),
    [],
  );
  const rows = out.summary.split('\n').filter((l) => l.startsWith('| data'));
  assert.equal(rows.length, 1);
  assert.match(rows[0], /multi ::error::injected/);
});

test('counts only the attempts that failed, not skipped ones', (t) => {
  const out = run(t, {
    'data.json': [
      [
        'skips once',
        70,
        'flaky',
        ['failed', 'Error: x'],
        ['skipped'],
        ['passed'],
      ],
    ],
  });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.warnings[0], /skips once failed 1 time\(s\) before passing/);
});
