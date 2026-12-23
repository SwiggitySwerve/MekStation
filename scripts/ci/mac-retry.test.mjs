import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import http from 'node:http';
import { test } from 'node:test';
import { promisify } from 'node:util';

import { assertJobResults } from './budget-aggregate.mjs';
import { jobGate, jobRetryOf, readWorkflow } from './budget-workflow.mjs';
import { macRetryVerdict } from './mac-retry-gate.mjs';

// D-macretry option 1: one in-run retry of the macOS Build Test leg when
// GitHub never acquired a runner for it.
const root = process.cwd();
const workflow = readWorkflow(root);
const step = workflow.jobs['lint-and-test'].steps.find(
  (entry) => entry.run === 'node scripts/ci/budget-aggregate.mjs',
);
const gates = JSON.parse(step.env.GATES_JSON);
const retries = JSON.parse(step.env.RETRIES_JSON);
const expected = Object.keys(workflow.jobs).filter(
  (id) => id !== 'lint-and-test',
);

// Hosted run 48351185634 attempt 1, job 148475114789.
const unacquiredMac = {
  id: 148475114789,
  run_attempt: 1,
  name: 'Build Test / mac',
  conclusion: 'cancelled',
  runner_id: 0,
  runner_name: '',
  labels: ['macos-15'],
  steps: [],
};
const passedWin = {
  id: 148475114622,
  run_attempt: 1,
  name: 'Build Test / win',
  conclusion: 'success',
  runner_id: 1000147604,
  runner_name: 'GitHub Actions 1000147604',
  labels: ['windows-latest'],
  steps: [{ name: 'Set up job' }],
};

function needsWith(buildTest, retry, outputs = {}) {
  return Object.fromEntries(
    expected.map((id) => [
      id,
      {
        result:
          id === 'build-test'
            ? buildTest
            : id === 'build-test-mac-retry'
              ? retry
              : 'success',
        ...(id === 'detect-changes'
          ? {
              outputs: {
                code: 'true',
                'pr-desktop': 'true',
                ready: 'true',
                ...outputs,
              },
            }
          : {}),
      },
    ]),
  );
}
const judge = (buildTest, retry, outputs) =>
  assertJobResults(
    expected,
    gates,
    needsWith(buildTest, retry, outputs),
    retries,
  );

test('the workflow retries only Build Test, on macos-15, with the same steps and no ignored failure', () => {
  assert.deepEqual(retries, { 'build-test-mac-retry': 'build-test' });
  const retry = workflow.jobs['build-test-mac-retry'];
  const original = workflow.jobs['build-test'];
  assert.equal(jobRetryOf(retry), 'build-test');
  assert.equal(jobRetryOf(original), null);
  assert.deepEqual(jobGate(retry), jobGate(original));
  assert.deepEqual(retry.needs, ['detect-changes', 'build-test']);
  assert.deepEqual(retry.strategy.matrix.include, [
    { os: 'macos-15', platform: 'mac' },
  ]);
  assert.ok(
    original.strategy.matrix.include.some(
      (leg) => leg.os === 'macos-15' && leg.platform === 'mac',
    ),
  );
  assert.equal(retry['runs-on'], original['runs-on']);
  assert.deepEqual(retry.env, original.env);
  assert.deepEqual(retry.steps, original.steps);
  assert.equal(retry['continue-on-error'], undefined);
  assert.equal(original['continue-on-error'], undefined);
  for (const entry of retry.steps)
    assert.equal(entry['continue-on-error'], undefined, entry.name);
  assert.equal(retry.permissions.actions, 'read');
  // The gate is the first step after checkout and runs only in the retry.
  assert.equal(retry.steps[0].uses, 'actions/checkout@v6');
  assert.equal(retry.steps[1].run, 'node scripts/ci/mac-retry-gate.mjs');
  assert.equal(retry.steps[1].if, "github.job == 'build-test-mac-retry'");
  assert.equal(retry.steps[1].env.GH_TOKEN, '${{ github.token }}');
});

test('a retry condition must need the job it retries', () => {
  assert.throws(
    () =>
      jobRetryOf({
        needs: ['detect-changes'],
        if: "!cancelled() && needs.detect-changes.outputs.ready == 'true' && (needs.build-test.result == 'cancelled' || needs.build-test.result == 'abandoned')",
      }),
    /Retry does not need its job/,
  );
});

test('Lint and Test passes on the first mac leg or on the retry after a cancel', () => {
  assert.doesNotThrow(() => judge('success', 'skipped'));
  // GitHub's needs result for the unacquired leg in run 48351185634 attempt 1.
  assert.doesNotThrow(() => judge('abandoned', 'success'));
  assert.doesNotThrow(() => judge('cancelled', 'success'));
  // Gated off (no desktop inputs): both skip.
  assert.doesNotThrow(() =>
    judge('skipped', 'skipped', { 'pr-desktop': 'false' }),
  );
});

test('Lint and Test fails when both legs fail, neither ran, or the pair is inconsistent', () => {
  for (const [buildTest, retry] of [
    ['abandoned', 'failure'], // both legs failed
    ['abandoned', 'skipped'], // the retry never ran
    ['abandoned', 'abandoned'],
    ['cancelled', 'failure'],
    ['cancelled', 'cancelled'], // the retry was not acquired either
    ['cancelled', 'skipped'], // neither leg ran to success
    ['skipped', 'skipped'], // neither ran, with every gate on
    ['failure', 'skipped'], // a real failure never retries
    ['failure', 'success'],
    ['success', 'success'],
    ['success', 'failure'],
    ['skipped', 'success'],
    [undefined, 'skipped'],
  ])
    assert.throws(
      () => judge(buildTest, retry),
      /build-test=/,
      `${buildTest}/${retry}`,
    );
});

test('on a draft the skipped pair is excused, so only the draft itself fails', () => {
  assert.throws(
    () => judge('skipped', 'skipped', { ready: 'false' }),
    /Draft pull request/,
  );
});

test('a malformed retry map fails closed', () => {
  for (const bad of [
    null,
    [],
    { ghost: 'build-test' },
    { 'build-test-mac-retry': 'ghost' },
    { 'build-test-mac-retry': 'build-test-mac-retry' },
    { 'build-test-mac-retry': 'build-test', e2e: 'build-test' },
  ])
    assert.throws(
      () =>
        assertJobResults(
          expected,
          gates,
          needsWith('cancelled', 'success'),
          bad,
        ),
      /Unknown retry job/,
      JSON.stringify(bad),
    );
});

test('the gate retries only an unacquired mac leg next to a passing win leg', () => {
  assert.equal(macRetryVerdict([passedWin, unacquiredMac]).retry, true);
  for (const [label, jobs] of [
    [
      'real mac failure',
      [passedWin, { ...unacquiredMac, conclusion: 'failure' }],
    ],
    [
      'acquired then cancelled (timeout)',
      [
        passedWin,
        {
          ...unacquiredMac,
          runner_id: 7,
          runner_name: 'GitHub Actions 7',
          steps: [{ name: 'Set up job' }],
        },
      ],
    ],
    [
      'runner named, no steps',
      [passedWin, { ...unacquiredMac, runner_name: 'GitHub Actions 7' }],
    ],
    ['win failed', [{ ...passedWin, conclusion: 'failure' }, unacquiredMac]],
    ['win missing', [unacquiredMac]],
    ['mac missing', [passedWin]],
    ['no jobs', []],
    ['not a list', null],
  ]) {
    const verdict = macRetryVerdict(jobs);
    assert.equal(verdict.retry, false, label);
    assert.match(verdict.reason, /no retry/, label);
  }
});

test('within one attempt the gate reads the newest job id', () => {
  assert.equal(
    macRetryVerdict([
      passedWin,
      { ...unacquiredMac, id: 9, conclusion: 'failure' },
      { ...unacquiredMac, id: 10 },
    ]).retry,
    true,
  );
  assert.equal(
    macRetryVerdict([
      passedWin,
      { ...unacquiredMac, id: 10, conclusion: 'failure' },
      { ...unacquiredMac, id: 9 },
    ]).retry,
    false,
  );
});

test('the gate reads the latest attempt of each leg', () => {
  // Re-run failed jobs: win kept from attempt 1, mac unacquired again in 2.
  assert.equal(
    macRetryVerdict([
      passedWin,
      { ...unacquiredMac, id: 2, run_attempt: 2 },
      { ...unacquiredMac, id: 1, run_attempt: 1, conclusion: 'failure' },
    ]).retry,
    true,
  );
  // An older unacquired record never excuses a newer real failure.
  assert.equal(
    macRetryVerdict([
      passedWin,
      unacquiredMac,
      { ...unacquiredMac, id: 3, run_attempt: 2, conclusion: 'failure' },
    ]).retry,
    false,
  );
  assert.equal(
    macRetryVerdict([
      passedWin,
      { ...passedWin, id: 4, run_attempt: 2, conclusion: 'failure' },
      { ...unacquiredMac, id: 5, run_attempt: 2 },
    ]).retry,
    false,
  );
});

test('gate CLI exits 0 only for an unacquired leg and fails closed on API errors', async () => {
  let jobs = [passedWin, unacquiredMac];
  let status = 200;
  const urls = [];
  const server = http.createServer((req, res) => {
    urls.push(req.url);
    assert.equal(req.headers.authorization, 'Bearer test-token');
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(status === 200 ? JSON.stringify({ jobs }) : 'down');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const env = {
    ...process.env,
    GITHUB_REPOSITORY: 'SwiggitySwerve/MekStation',
    GITHUB_RUN_ID: '48351185634',
    GH_TOKEN: 'test-token',
    GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
  };
  const gate = async (overrides = {}) => {
    try {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        ['scripts/ci/mac-retry-gate.mjs'],
        { cwd: root, encoding: 'utf8', env: { ...env, ...overrides } },
      );
      return { status: 0, out: stdout };
    } catch (error) {
      return { status: error.code, out: error.stderr };
    }
  };
  try {
    const go = await gate();
    assert.equal(go.status, 0, go.out);
    assert.match(go.out, /never acquired by a runner; retrying on macos-15/);
    assert.equal(
      urls[0],
      '/repos/SwiggitySwerve/MekStation/actions/runs/48351185634/jobs?filter=all&per_page=100&page=1',
    );

    jobs = [passedWin, { ...unacquiredMac, conclusion: 'failure' }];
    const failed = await gate();
    assert.equal(failed.status, 1);
    assert.match(failed.out, /not an unacquired leg/);

    status = 503;
    const outage = await gate();
    assert.equal(outage.status, 1);
    assert.match(outage.out, /HTTP 503/);

    status = 200;
    jobs = [passedWin, unacquiredMac];
    const noToken = await gate({ GH_TOKEN: '' });
    assert.equal(noToken.status, 1);
    assert.match(noToken.out, /inputs missing/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
