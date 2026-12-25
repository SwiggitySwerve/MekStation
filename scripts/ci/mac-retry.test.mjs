import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { parse } from 'yaml';

import { macRetryVerdict } from './mac-retry-gate.mjs';
import { assertJobResults } from './required-check.mjs';
import { jobGate, jobRetryOf, readWorkflow } from './workflow-graph.mjs';

// D-macretry option 1: one in-run retry of the macOS Build Test leg when
// GitHub never acquired a runner for it.
const root = process.cwd();
const workflow = readWorkflow(root);
const step = workflow.jobs['lint-and-test'].steps.find(
  (entry) => entry.run === 'node scripts/ci/required-check.mjs',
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

function needsWith(buildTestMac, retry, outputs = {}) {
  return Object.fromEntries(
    expected.map((id) => [
      id,
      {
        result:
          id === 'build-test-mac'
            ? buildTestMac
            : id === 'build-test-mac-retry'
              ? retry
              : 'success',
        ...(id === 'detect-changes'
          ? {
              outputs: {
                code: 'true',
                'pr-desktop': 'true',
                'pr-mac': 'true',
                ready: 'true',
                ...outputs,
              },
            }
          : {}),
      },
    ]),
  );
}
const judge = (buildTestMac, retry, outputs) =>
  assertJobResults(gates, needsWith(buildTestMac, retry, outputs), retries);

test('the workflow retries only the mac build, on macos-15, with the same steps and no ignored failure', () => {
  assert.deepEqual(retries, { 'build-test-mac-retry': 'build-test-mac' });
  const retry = workflow.jobs['build-test-mac-retry'];
  const original = workflow.jobs['build-test-mac'];
  assert.equal(jobRetryOf(retry), 'build-test-mac');
  assert.equal(jobRetryOf(original), null);
  assert.deepEqual(jobGate(retry), jobGate(original));
  // Its gate also reads how the win build ended, so it waits for both.
  assert.deepEqual(retry.needs, [
    'detect-changes',
    'build-test',
    'build-test-mac',
  ]);
  for (const job of [retry, original])
    assert.deepEqual(job.strategy.matrix.include, [
      { os: 'macos-15', platform: 'mac' },
    ]);
  assert.deepEqual(workflow.jobs['build-test'].strategy.matrix.include, [
    { os: 'windows-latest', platform: 'win' },
  ]);
  assert.deepEqual(original.steps, workflow.jobs['build-test'].steps);
  assert.deepEqual(original.needs, workflow.jobs['build-test'].needs);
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
  // Gated off (no desktop/ change): both skip, while the win build ran.
  assert.doesNotThrow(() => judge('skipped', 'skipped', { 'pr-mac': 'false' }));
  // The wider desktop gate is no reason to skip a mac build that was asked for.
  assert.throws(
    () => judge('skipped', 'skipped', { 'pr-desktop': 'false' }),
    /build-test-mac=skipped/,
  );
});

test('Lint and Test fails when both legs fail, neither ran, or the pair is inconsistent', () => {
  for (const [buildTestMac, retry] of [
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
      () => judge(buildTestMac, retry),
      /build-test-mac=/,
      `${buildTestMac}/${retry}`,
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
    { 'build-test-mac-retry': 'build-test-mac', e2e: 'build-test-mac' },
  ])
    assert.throws(
      () => assertJobResults(gates, needsWith('cancelled', 'success'), bad),
      /Unknown retry job/,
      JSON.stringify(bad),
    );
});

// Desktop Packs has the same retry, and its last job says how the packs ended.
const daily = parse(
  fs.readFileSync('.github/workflows/desktop-packs.yml', 'utf8'),
);

test('Desktop Packs retries the mac pack once, by the same gate and with the same steps', () => {
  const { pack } = daily.jobs;
  const retry = daily.jobs['pack-mac-retry'];
  assert.deepEqual(retry.needs, ['pack']);
  assert.equal(
    retry.if,
    "!cancelled() && (needs.pack.result == 'cancelled' || needs.pack.result == 'abandoned')",
  );
  assert.deepEqual(retry.strategy.matrix.include, [
    { os: 'macos-15', platform: 'mac' },
  ]);
  assert.ok(pack.strategy.matrix.include.some(({ os }) => os === 'macos-15'));
  assert.equal(retry['runs-on'], pack['runs-on']);
  assert.equal(retry['timeout-minutes'], pack['timeout-minutes']);
  assert.deepEqual(retry.steps, pack.steps);
  for (const job of [pack, retry]) {
    assert.equal(job['continue-on-error'], undefined);
    for (const entry of job.steps)
      assert.equal(entry['continue-on-error'], undefined, entry.name);
  }
  assert.equal(retry.permissions.actions, 'read');
  const [checkout, gate] = retry.steps;
  assert.match(checkout.uses, /^actions\/checkout@/);
  assert.equal(gate.if, "github.job == 'pack-mac-retry'");
  assert.equal(gate.run, "node scripts/ci/mac-retry-gate.mjs 'Desktop Pack'");
  // The names the gate looks for are the names the jobs report.
  assert.equal(pack.name, 'Desktop Pack / ${{ matrix.platform }}');
});

test('the gate finds the legs under the name it is given', () => {
  const named = (job) => ({
    ...job,
    name: job.name.replace('Build Test', 'Desktop Pack'),
  });
  const jobs = [passedWin, unacquiredMac].map(named);
  assert.equal(macRetryVerdict(jobs, 'Desktop Pack').retry, true);
  assert.equal(macRetryVerdict(jobs).retry, false);
  assert.equal(
    macRetryVerdict(
      [jobs[0], { ...jobs[1], conclusion: 'failure' }],
      'Desktop Pack',
    ).retry,
    false,
  );
});

test('a daily run without a finished Windows and Mac pack ends red', async () => {
  const verdict = daily.jobs['packs-finished'];
  assert.equal(verdict.if, 'always()');
  assert.deepEqual(verdict.needs, ['web-build', 'pack', 'pack-mac-retry']);
  assert.equal(verdict['continue-on-error'], undefined);
  assert.equal(verdict.steps.length, 1);
  const [step] = verdict.steps;
  assert.deepEqual(step.env, {
    PACK: '${{ needs.pack.result }}',
    RETRY: '${{ needs.pack-mac-retry.result }}',
  });
  for (const [PACK, RETRY, passes] of [
    ['success', 'skipped', true],
    ['cancelled', 'success', true],
    ['abandoned', 'success', true],
    ['cancelled', 'cancelled', false], // no Mac machine twice
    ['abandoned', 'abandoned', false],
    ['abandoned', 'skipped', false],
    ['abandoned', 'failure', false],
    ['failure', 'skipped', false],
    ['failure', 'success', false],
    ['skipped', 'skipped', false], // the web build failed
    ['', '', false],
  ]) {
    const { status, stdout } = spawnSync('bash', ['-e', '-c', step.run], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, PACK, RETRY },
    });
    assert.equal(status === 0, passes, `${PACK}/${RETRY}`);
    if (!passes) assert.match(stdout, /^::error title=/, `${PACK}/${RETRY}`);
  }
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
