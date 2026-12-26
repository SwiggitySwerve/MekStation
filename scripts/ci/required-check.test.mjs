import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import http from 'node:http';
import { test } from 'node:test';
import { promisify } from 'node:util';

import * as aggregate from './required-check.mjs';
import { readWorkflow } from './workflow-graph.mjs';

const execFileAsync = promisify(execFile);
const root = process.cwd();

async function runCli(env) {
  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      ['scripts/ci/required-check.mjs'],
      { cwd: root, encoding: 'utf8', env },
    );
    return { status: 0, stdout, stderr };
  } catch (error) {
    return {
      status: error.code,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
    };
  }
}

const unacquiredMacJob = {
  id: 148475114789,
  name: 'Build Test / mac',
  status: 'completed',
  conclusion: 'cancelled',
  runner_id: 0,
  runner_name: '',
  labels: ['macos-15'],
  steps: [],
};

test('isUnacquiredMacJob detects cancelled macOS legs with no runner and no steps', () => {
  assert.equal(typeof aggregate.isUnacquiredMacJob, 'function');
  assert.equal(aggregate.isUnacquiredMacJob(unacquiredMacJob), true);
  assert.equal(
    aggregate.isUnacquiredMacJob({
      ...unacquiredMacJob,
      runner_id: null,
      runner_name: null,
    }),
    true,
  );
  // Real failure, acquired cancellation, non-mac, and concurrency placeholders are rejected.
  for (const negative of [
    {
      ...unacquiredMacJob,
      conclusion: 'failure',
    },
    {
      ...unacquiredMacJob,
      conclusion: 'success',
    },
    {
      ...unacquiredMacJob,
      runner_name: 'GitHub Actions 1000147604',
      runner_id: 1000147604,
      steps: [{ name: 'Set up job' }],
    },
    {
      ...unacquiredMacJob,
      runner_id: 1000147604,
    },
    {
      ...unacquiredMacJob,
      runner_name: 'GitHub Actions 1000147604',
    },
    {
      ...unacquiredMacJob,
      steps: [{ name: 'Checkout code' }],
    },
    {
      ...unacquiredMacJob,
      name: 'Build Test / win',
      labels: ['windows-latest'],
    },
    {
      ...unacquiredMacJob,
      name: 'Build Test / ${{ matrix.platform }}',
      labels: [],
    },
  ]) {
    assert.equal(
      aggregate.isUnacquiredMacJob(negative),
      false,
      JSON.stringify(negative),
    );
  }
});

test('diagnoseUnacquiredMacFailure looks up jobs for a cancelled or abandoned needed job', async () => {
  for (const result of ['cancelled', 'abandoned']) {
    let called = 0;
    const diagnosis = await aggregate.diagnoseUnacquiredMacFailure(
      { 'build-test': { result } },
      {
        env: {
          GITHUB_REPOSITORY: 'SwiggitySwerve/MekStation',
          GITHUB_RUN_ID: '48351185634',
          GITHUB_RUN_ATTEMPT: '1',
          GH_TOKEN: 'token',
        },
        fetchJobs: async () => {
          called += 1;
          return [unacquiredMacJob];
        },
      },
    );
    assert.equal(called, 1, result);
    assert.equal(diagnosis?.message, aggregate.MAC_UNACQUIRED_MESSAGE, result);
  }
});

test('diagnoseUnacquiredMacFailure skips API lookup when no needed job was cancelled', async () => {
  let called = 0;
  const result = await aggregate.diagnoseUnacquiredMacFailure(
    { 'build-test': { result: 'failure' } },
    {
      fetchJobs: async () => {
        called += 1;
        return [unacquiredMacJob];
      },
    },
  );
  assert.equal(result, null);
  assert.equal(called, 0);
});

test('diagnoseUnacquiredMacFailure reports the exact infra message and tolerates API errors', async () => {
  const result = await aggregate.diagnoseUnacquiredMacFailure(
    { 'build-test': { result: 'abandoned' } },
    {
      env: {
        GITHUB_REPOSITORY: 'SwiggitySwerve/MekStation',
        GITHUB_RUN_ID: '48351185634',
        GITHUB_RUN_ATTEMPT: '1',
        GH_TOKEN: 'token',
      },
      fetchJobs: async () => [
        {
          id: 1,
          name: 'Build Test / win',
          conclusion: 'success',
          runner_id: 10,
          runner_name: 'GitHub Actions 10',
          labels: ['windows-latest'],
          steps: [{ name: 'Checkout' }],
        },
        unacquiredMacJob,
      ],
    },
  );
  assert.deepEqual(result, {
    message:
      'macOS runner never acquired (GitHub arm64 capacity); re-run failed jobs',
    jobs: ['Build Test / mac'],
  });

  const failedLookup = await aggregate.diagnoseUnacquiredMacFailure(
    { 'build-test': { result: 'cancelled' } },
    {
      env: {
        GITHUB_REPOSITORY: 'SwiggitySwerve/MekStation',
        GITHUB_RUN_ID: '48351185634',
        GITHUB_RUN_ATTEMPT: '1',
        GH_TOKEN: 'token',
      },
      fetchJobs: async () => {
        throw new Error('GitHub 503');
      },
    },
  );
  assert.equal(failedLookup, null);
});

test('diagnoseUnacquiredMacFailure stays silent when other jobs were cancelled too (superseded run)', async () => {
  const env = {
    GITHUB_REPOSITORY: 'SwiggitySwerve/MekStation',
    GITHUB_RUN_ID: '48351185634',
    GITHUB_RUN_ATTEMPT: '1',
    GH_TOKEN: 'token',
  };
  const superseded = await aggregate.diagnoseUnacquiredMacFailure(
    { 'build-test': { result: 'cancelled' } },
    {
      env,
      fetchJobs: async () => [
        unacquiredMacJob,
        {
          id: 2,
          name: 'E2E (1/4)',
          conclusion: 'cancelled',
          runner_id: 11,
          runner_name: 'GitHub Actions 11',
          labels: ['ubuntu-latest'],
          steps: [{ name: 'Checkout' }],
        },
      ],
    },
  );
  assert.equal(superseded, null);
});

test('fetchAttemptJobs follows full pages and stops on a short one', async () => {
  const urls = [];
  const job = (id) => ({ ...unacquiredMacJob, id });
  const jobs = await aggregate.fetchAttemptJobs({
    repo: 'SwiggitySwerve/MekStation',
    runId: '48351185634',
    attempt: '2',
    token: 'token',
    apiBase: 'http://api.test/',
    fetchImpl: async (url) => {
      urls.push(url);
      const page = Number(new URL(url).searchParams.get('page'));
      const count = page === 1 ? 100 : 3;
      return {
        ok: true,
        json: async () => ({
          jobs: Array.from({ length: count }, (_, i) => job(page * 1000 + i)),
        }),
      };
    },
  });
  assert.equal(jobs.length, 103);
  assert.deepEqual(urls, [
    'http://api.test/repos/SwiggitySwerve/MekStation/actions/runs/48351185634/attempts/2/jobs?per_page=100&page=1',
    'http://api.test/repos/SwiggitySwerve/MekStation/actions/runs/48351185634/attempts/2/jobs?per_page=100&page=2',
  ]);
});

test('fetchAttemptJobs refuses incomplete inputs without calling the API', async () => {
  const good = {
    repo: 'SwiggitySwerve/MekStation',
    runId: '48351185634',
    attempt: '1',
    token: 'token',
  };
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: true, json: async () => ({ jobs: [] }) };
  };
  for (const bad of [
    { repo: 'no-slash' },
    { runId: '0' },
    { attempt: 'x' },
    { token: '' },
  ])
    assert.equal(
      await aggregate.fetchAttemptJobs({ ...good, ...bad, fetchImpl }),
      null,
      JSON.stringify(bad),
    );
  assert.equal(calls, 0);
  assert.deepEqual(
    await aggregate.fetchAttemptJobs({ ...good, fetchImpl }),
    [],
  );
  assert.equal(calls, 1);
});

test('formatDiagnosis adds the annotation only inside GitHub Actions', () => {
  const diagnosis = {
    message: aggregate.MAC_UNACQUIRED_MESSAGE,
    jobs: ['Build Test / mac'],
  };
  assert.deepEqual(aggregate.formatDiagnosis(null, {}), []);
  assert.deepEqual(aggregate.formatDiagnosis(diagnosis, {}), [
    `${aggregate.MAC_UNACQUIRED_MESSAGE} (Build Test / mac)`,
  ]);
  assert.deepEqual(
    aggregate.formatDiagnosis(diagnosis, { GITHUB_ACTIONS: 'true' })[1],
    `::error title=macOS runner acquisition::${aggregate.MAC_UNACQUIRED_MESSAGE}`,
  );
});

test('CLI prints the macOS infra message while staying red on an unacquired mac leg', async () => {
  let mode = 'unacquired';
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    assert.equal(
      req.url,
      '/repos/SwiggitySwerve/MekStation/actions/runs/48351185634/attempts/1/jobs?per_page=100&page=1',
    );
    assert.equal(req.headers.authorization, 'Bearer test-token');
    if (mode === 'error') {
      res.writeHead(503);
      res.end('unavailable');
      return;
    }
    const jobs =
      mode === 'unacquired'
        ? [unacquiredMacJob]
        : [
            {
              ...unacquiredMacJob,
              runner_id: 99,
              runner_name: 'GitHub Actions 99',
              steps: [{ name: 'Checkout' }],
            },
          ];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ total_count: jobs.length, jobs }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseEnv = {
    ...process.env,
    GATES_JSON: readWorkflow(root).jobs['lint-and-test'].steps.find(
      (entry) => entry.run === 'node scripts/ci/required-check.mjs',
    ).env.GATES_JSON,
    RETRIES_JSON: readWorkflow(root).jobs['lint-and-test'].steps.find(
      (entry) => entry.run === 'node scripts/ci/required-check.mjs',
    ).env.RETRIES_JSON,
    GITHUB_REPOSITORY: 'SwiggitySwerve/MekStation',
    GITHUB_RUN_ID: '48351185634',
    GITHUB_RUN_ATTEMPT: '1',
    GH_TOKEN: 'test-token',
    GITHUB_API_URL: `http://127.0.0.1:${port}`,
    GITHUB_ACTIONS: 'true',
  };
  const baseNeeds = {
    'detect-changes': {
      result: 'success',
      outputs: {
        code: 'true',
        'pr-desktop': 'true',
        'pr-mac': 'true',
        ready: 'true',
      },
    },
    'static-checks': { result: 'success' },
    'engine-tests': { result: 'success' },
    'server-tests': { result: 'success' },
    'web-tests': { result: 'success' },
    'catalog-and-model-tests': { result: 'success' },
    'simulation-checks': { result: 'success' },
    'web-build': { result: 'success' },
    'build-test': { result: 'success' },
    // As logged by run 48351185634 attempt 1 for the unacquired mac leg.
    'build-test-mac': { result: 'abandoned' },
    'build-test-mac-retry': { result: 'skipped' },
    e2e: { result: 'success' },
  };
  try {
    // Passing run makes zero API calls.
    const pass = await runCli({
      ...baseEnv,
      NEEDS_JSON: JSON.stringify({
        ...baseNeeds,
        'build-test-mac': { result: 'success' },
      }),
    });
    assert.equal(pass.status, 0, pass.stderr);
    assert.equal(hits, 0);

    // Unacquired mac leg stays red and prints exact infra diagnosis.
    const unacquired = await runCli({
      ...baseEnv,
      NEEDS_JSON: JSON.stringify(baseNeeds),
    });
    assert.equal(unacquired.status, 1);
    assert.match(unacquired.stderr, /build-test-mac=abandoned/);
    assert.match(
      unacquired.stderr,
      /macOS runner never acquired \(GitHub arm64 capacity\); re-run failed jobs/,
    );
    // The real failure prints before the diagnosis.
    assert.ok(
      unacquired.stderr.indexOf('build-test-mac=abandoned') <
        unacquired.stderr.indexOf('macOS runner never acquired'),
    );
    assert.match(
      unacquired.stderr,
      /::error title=macOS runner acquisition::macOS runner never acquired \(GitHub arm64 capacity\); re-run failed jobs/,
    );
    assert.equal(hits, 1);

    // Acquired cancelled leg does not claim runner acquisition failure.
    mode = 'acquired';
    const acquired = await runCli({
      ...baseEnv,
      NEEDS_JSON: JSON.stringify(baseNeeds),
    });
    assert.equal(acquired.status, 1);
    assert.match(acquired.stderr, /build-test-mac=abandoned/);
    assert.doesNotMatch(acquired.stderr, /macOS runner never acquired/);

    // API failure never masks the underlying check failure.
    mode = 'error';
    const outage = await runCli({
      ...baseEnv,
      NEEDS_JSON: JSON.stringify(baseNeeds),
    });
    assert.equal(outage.status, 1);
    assert.match(outage.stderr, /build-test-mac=abandoned/);
    assert.doesNotMatch(outage.stderr, /macOS runner never acquired/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Lint and Test grants actions: read and supplies GH_TOKEN for unacquired-leg diagnosis', () => {
  const workflow = readWorkflow(root);
  const aggregator = workflow.jobs['lint-and-test'];
  assert.equal(aggregator.permissions?.actions, 'read');
  const step = aggregator.steps.find(
    (entry) => entry.run === 'node scripts/ci/required-check.mjs',
  );
  assert.equal(step?.env?.GH_TOKEN, '${{ github.token }}');
});
