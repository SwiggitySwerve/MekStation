import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

import {
  AGGREGATOR as GUARDED,
  DRAFT_AGGREGATOR,
} from './lint-and-test-guard.mjs';
import { assertJobResults } from './required-check.mjs';
import { STATIC_CHECKS } from './static-checks.mjs';
import {
  AGGREGATOR,
  AGGREGATOR_NAME,
  inducedWorkflowCensus,
  readWorkflow,
} from './workflow-graph.mjs';

const root = process.cwd(),
  workflow = readWorkflow(root);

test('typical event census retains omitted, synchronize, ready and mixed types; labels stay visible elsewhere', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'event-types-'));
  const directory = path.join(fixture, '.github/workflows');
  fs.mkdirSync(directory, { recursive: true });
  try {
    for (const event of ['pull_request', 'pull_request_target']) {
      for (const types of [
        undefined,
        ['opened'],
        ['synchronize'],
        ['reopened'],
        ['ready_for_review'],
        ['labeled', 'synchronize'],
        ['labeled', 'unlabeled'],
      ]) {
        const labelOnly = types?.join(',') === 'labeled,unlabeled';
        fs.writeFileSync(
          path.join(directory, 'events.yml'),
          `name: Event census\non:\n  ${event}:\n    branches: [main]\n${types ? `    types: [${types.join(', ')}]\n` : ''}jobs:\n  publisher:\n    runs-on: ubuntu-latest\n    steps: [{run: true}]\n`,
        );
        const census = inducedWorkflowCensus(fixture, ['src/a.ts']);
        const label = `${event}: ${JSON.stringify(types)}`;
        assert.deepEqual(census.files, labelOnly ? [] : ['events.yml'], label);
        assert.deepEqual(
          census.otherEvents,
          labelOnly
            ? [
                {
                  file: 'events.yml',
                  name: 'Event census',
                  events: [event],
                  types: { [event]: types },
                },
              ]
            : [],
          label,
        );
      }
    }
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

const DRAFT_HELD = {
  'engine-tests':
    "needs.detect-changes.outputs.engine == 'true' && needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.tests == 'true'",
  'server-tests':
    "needs.detect-changes.outputs.server == 'true' && needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.tests == 'true'",
  'web-tests':
    "needs.detect-changes.outputs.web == 'true' && needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.tests == 'true'",
  'catalog-and-model-tests':
    "needs.detect-changes.outputs.suites == 'true' && needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.tests == 'true'",
  e2e: "needs.detect-changes.outputs.browser == 'true' && needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.tests == 'true'",
  'simulation-checks':
    "needs.detect-changes.outputs.simulation == 'true' && needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.pack-tests == 'true'",
  'web-build':
    "needs.detect-changes.outputs.pr-desktop == 'true' && needs.detect-changes.outputs.ready == 'true'",
  'build-test':
    "needs.detect-changes.outputs.pr-desktop == 'true' && needs.detect-changes.outputs.ready == 'true'",
  'build-test-mac':
    "needs.detect-changes.outputs.pr-mac == 'true' && needs.detect-changes.outputs.ready == 'true'",
  'build-test-mac-retry':
    "!cancelled() && needs.detect-changes.outputs.pr-mac == 'true' && needs.detect-changes.outputs.ready == 'true' && (needs.build-test-mac.result == 'cancelled' || needs.build-test-mac.result == 'abandoned')",
};

test('drafts hold every test and build job until ready; the ready transition runs the full set', () => {
  const workflow = readWorkflow(root);
  assert.deepEqual(workflow.on.pull_request.types, [
    'opened',
    'synchronize',
    'reopened',
    'ready_for_review',
  ]);
  assert.deepEqual(workflow.on.pull_request.branches, ['main']);
  // Only pull_request runs can be drafts; push, schedule and dispatch are ready.
  assert.equal(
    workflow.jobs['detect-changes'].outputs.ready,
    "${{ github.event_name != 'pull_request' || !github.event.pull_request.draft }}",
  );
  for (const [id, job] of Object.entries(workflow.jobs)) {
    if (id in DRAFT_HELD) assert.equal(job.if, DRAFT_HELD[id], id);
    for (const step of job.steps ?? [])
      if (step.name !== 'Record the tested code')
        assert.doesNotMatch(
          step.if ?? '',
          /draft|ready_for_review|outputs\.ready\b/,
          `${id}/${step.name}`,
        );
  }
  assert.deepEqual(
    Object.keys(workflow.jobs).filter((id) => !(id in DRAFT_HELD)),
    ['detect-changes', 'static-checks', 'lint-and-test'],
  );
  for (const id of ['detect-changes', 'static-checks'])
    assert.equal(workflow.jobs[id].if, undefined, id);
  const gates = JSON.parse(
    workflow.jobs['lint-and-test'].steps.find(
      (step) => step.run === 'node scripts/ci/required-check.mjs',
    ).env.GATES_JSON,
  );
  for (const id of Object.keys(DRAFT_HELD))
    assert.ok(gates[id].includes('ready'), id);
  // A draft's partial run never carries the required name, in GitHub's list or
  // in the script that judges it, and the guard knows its other name.
  assert.equal(
    workflow.jobs['lint-and-test'].name,
    "${{ github.event_name == 'pull_request' && github.event.pull_request.draft && 'Draft checks (mark ready to run the rest)' || 'Lint and Test' }}",
  );
  assert.equal(
    workflow.jobs['lint-and-test'].steps.find(
      (step) => step.run === 'node scripts/ci/required-check.mjs',
    ).env.CHECK_NAME,
    workflow.jobs['lint-and-test'].name,
  );
  assert.equal(GUARDED, AGGREGATOR);
  assert.ok(AGGREGATOR_NAME.includes(`'${DRAFT_AGGREGATOR}'`));
  assert.equal(workflow.jobs['lint-and-test'].if, 'always()');
  // A ready_for_review run shares the PR's group, so it replaces the draft's
  // in-flight run; nothing that triggers later on a ready PR is a draft run.
  assert.equal(
    workflow.concurrency.group,
    "pr-checks-${{ github.event_name == 'pull_request' && github.ref || github.event_name }}",
  );
  assert.equal(
    workflow.concurrency['cancel-in-progress'],
    "${{ github.event_name == 'pull_request' }}",
  );
  assert.ok(!workflow.on.pull_request.types.includes('converted_to_draft'));
});

test('every job has a time limit and none may fail unseen', () => {
  for (const [id, job] of Object.entries(workflow.jobs)) {
    assert.ok(Number.isSafeInteger(job['timeout-minutes']), id);
    assert.equal(job['continue-on-error'], undefined, id);
    for (const step of job.steps)
      // These only spare later runs their tests; they check nothing.
      if (
        step.name !== 'Record the tested code' &&
        step.name !== "Fetch that run's Jest reports" &&
        step.uses !== './.github/actions/keep-jest-results'
      )
        assert.equal(
          step['continue-on-error'],
          undefined,
          `${id}/${step.name}`,
        );
  }
});

// The conclusions the script acts on, for pull request runs only.
const GUARD_IF =
  "github.event.workflow_run.event == 'pull_request' && (github.event.workflow_run.conclusion == 'success' || github.event.workflow_run.conclusion == 'failure')";

test('the Guard only reports a missing aggregator, from one trusted script, on completed pull request runs', () => {
  const guard = parse(
    fs.readFileSync(
      path.join(root, '.github/workflows/lint-and-test-guard.yml'),
      'utf8',
    ),
  );
  assert.deepEqual(guard.on, {
    workflow_run: {
      workflows: ['PR Checks'],
      types: ['completed'],
      'branches-ignore': ['main'],
    },
  });
  assert.deepEqual(guard.permissions, {
    actions: 'read',
    checks: 'read',
    contents: 'read',
    statuses: 'write',
  });
  // Serialized per branch, so a re-run's guard follows the earlier attempt's.
  assert.deepEqual(guard.concurrency, {
    group:
      'lint-and-test-guard-${{ github.repository }}-${{ github.event.workflow_run.head_branch }}',
    'cancel-in-progress': false,
  });
  assert.deepEqual(Object.keys(guard.jobs), ['guard']);
  const job = guard.jobs.guard;
  // The conclusions the script acts on (runGuard). Any other run gets no runner.
  assert.equal(job.if, GUARD_IF);
  const [checkout, report, ...rest] = job.steps;
  assert.deepEqual(rest, []);
  // main's script, never the pull request's, runs with the write token.
  assert.equal(checkout.uses, 'actions/checkout@v6');
  assert.deepEqual(checkout.with, {
    ref: '${{ github.sha }}',
    'sparse-checkout': 'scripts/ci/lint-and-test-guard.mjs',
    'sparse-checkout-cone-mode': false,
    'persist-credentials': false,
  });
  assert.equal(report.if, undefined);
  assert.equal(report['continue-on-error'], undefined);
  assert.equal(
    report.run,
    'node scripts/ci/lint-and-test-guard.mjs --repo "$REPO" --run "$RUN_ID" --attempt "$RUN_ATTEMPT" --sha "$HEAD_SHA" --conclusion "$CONCLUSION" --event "$RUN_EVENT"',
  );
  assert.deepEqual(report.env, {
    GH_TOKEN: '${{ github.token }}',
    REPO: '${{ github.repository }}',
    RUN_ID: '${{ github.event.workflow_run.id }}',
    RUN_ATTEMPT: '${{ github.event.workflow_run.run_attempt }}',
    RUN_EVENT: '${{ github.event.workflow_run.event }}',
    HEAD_SHA: '${{ github.event.workflow_run.head_sha }}',
    CONCLUSION: '${{ github.event.workflow_run.conclusion }}',
  });
});

test('Lint and Test is decided by its own job: nothing but the Guard writes a commit status', () => {
  const directory = path.join(root, '.github/workflows');
  const statusWriters = [];
  for (const file of fs
    .readdirSync(directory)
    .filter((name) => /\.ya?ml$/.test(name))) {
    const text = fs.readFileSync(path.join(directory, file), 'utf8');
    if (/statuses: write|write-all/.test(text)) statusWriters.push(file);
  }
  assert.deepEqual(statusWriters, ['lint-and-test-guard.yml']);
  // The job reads its own run's results and nothing else.
  const steps = workflow.jobs['lint-and-test'].steps;
  assert.deepEqual(
    steps.map((step) => step.uses ?? step.run),
    [
      'actions/checkout@v6',
      'node scripts/ci/required-check.mjs',
      'actions/upload-artifact@v7',
    ],
  );
  // Only a complete, passed pull request run records what it tested: the step
  // has no always(), so it follows the decision, and a draft never records.
  assert.equal(
    steps[2].if,
    "github.event_name == 'pull_request' && !github.event.pull_request.draft",
  );
  assert.equal(
    steps[2].with.name,
    '${{ needs.detect-changes.outputs.tested-name }}',
  );
  assert.deepEqual(workflow.jobs['lint-and-test'].permissions, {
    contents: 'read',
    actions: 'read',
  });
});

test('only PR Checks and the Windows update test start when a draft is marked ready', () => {
  const listeners = fs
    .readdirSync(path.join(root, '.github/workflows'))
    .filter((file) => /\.ya?ml$/.test(file))
    .filter((file) => {
      const workflow = parse(
        fs.readFileSync(path.join(root, '.github/workflows', file), 'utf8'),
      );
      return Object.values(workflow.on ?? {}).some((trigger) =>
        trigger?.types?.includes('ready_for_review'),
      );
    });
  assert.deepEqual(listeners, ['desktop-update-windows.yml', 'pr-checks.yml']);
});

test('the Windows update cases skip only a draft, or files that already passed', () => {
  const { on, jobs } = parse(
    fs.readFileSync(
      path.join(root, '.github/workflows/desktop-update-windows.yml'),
      'utf8',
    ),
  );
  assert.deepEqual(Object.keys(on), ['pull_request', 'workflow_dispatch']);
  const { inputs, build, update, record } = jobs;
  assert.equal(
    inputs.if,
    "github.event_name != 'pull_request' || !github.event.pull_request.draft",
  );
  // A run by hand never skips.
  assert.equal(
    inputs.outputs.passed,
    "${{ github.event_name == 'pull_request' && steps.passed.outputs.cache-hit || 'false' }}",
  );
  assert.equal(build.if, "needs.inputs.outputs.passed != 'true'");
  assert.equal(update.if, undefined);
  assert.equal(update.needs, 'build');
  assert.equal(update.strategy.matrix.case.length, 14);
  // The marker's key hashes exactly the files that start the workflow, and no
  // partial key can match.
  const look = inputs.steps.find((step) => step.id === 'passed').with;
  const hashed = [...look.key.matchAll(/'([^']+)'/g)].map(([, file]) => file);
  assert.deepEqual(hashed, on.pull_request.paths);
  assert.equal(look['restore-keys'], undefined);
  // Only a run whose every case passed leaves a marker: no always() here.
  assert.deepEqual(record.needs, ['inputs', 'update']);
  assert.equal(record.if, "github.event_name == 'pull_request'");
  const save = record.steps.at(-1).with;
  assert.equal(save.key, '${{ needs.inputs.outputs.key }}');
  assert.equal(save.path, look.path);
});

test('pre-install Guard tests run without the repository dependency installation', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-preinstall-'));
  try {
    for (const file of [
      'lint-and-test-guard.mjs',
      'lint-and-test-guard.test.mjs',
    ]) {
      fs.copyFileSync(
        path.join(root, 'scripts/ci', file),
        path.join(fixture, file),
      );
    }
    const env = { ...process.env, NODE_PATH: '' };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(
      process.execPath,
      ['--test', '--test-reporter=tap', 'lint-and-test-guard.test.mjs'],
      {
        cwd: fixture,
        encoding: 'utf8',
        timeout: 30000,
        env,
      },
    );
    assert.equal(
      result.status,
      0,
      `${result.error ?? ''}\n${result.stdout}\n${result.stderr}`,
    );
    assert.match(
      result.stdout,
      /ok \d+ - only the exact required check name counts/,
    );
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('short-form unknown triggers cannot hide additional workflow jobs', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'hidden-workflow-'));
  try {
    fs.mkdirSync(path.join(fixture, '.github/workflows'), { recursive: true });
    fs.writeFileSync(
      path.join(fixture, '.github/workflows/hidden.yml'),
      'name: Hidden\non: [pull_request]\njobs:\n  hidden:\n    runs-on: ubuntu-latest\n    steps: [{run: true}]\n',
    );
    assert.throws(
      () => inducedWorkflowCensus(fixture, ['src/a.ts']),
      /Unknown workflow shape/,
    );
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('actual aggregator boundary rejects failures, unexpected skips, missing results and forged gates', () => {
  const expected = Object.keys(workflow.jobs).filter(
    (id) => id !== 'lint-and-test',
  );
  const gates = {
    'simulation-checks': ['code', 'ready'],
    'build-test': ['pr-desktop', 'ready'],
    e2e: ['ready'],
  };
  const needs = Object.fromEntries(
    expected.map((id) => [id, { result: 'success' }]),
  );
  needs['detect-changes'].outputs = {
    code: 'false',
    'pr-desktop': 'false',
    ready: 'true',
  };
  needs['simulation-checks'].result = 'skipped';
  needs['build-test'].result = 'skipped';
  assert.doesNotThrow(() => assertJobResults(gates, needs));
  for (const bad of [
    {},
    { ...needs, ghost: { result: 'failure' } },
    { ...needs, e2e: { result: 'skipped' } },
    { ...needs, e2e: { result: 'failure' } },
    { ...needs, e2e: { result: 'cancelled' } },
    {
      ...needs,
      'detect-changes': { result: 'success', outputs: { code: 'unknown' } },
    },
  ])
    assert.throws(() => assertJobResults(gates, bad));
  // A gate map entry must name its gates; an empty conjunction proves nothing.
  assert.throws(() =>
    assertJobResults(
      { ...gates, e2e: [] },
      {
        ...needs,
        e2e: { result: 'skipped' },
      },
    ),
  );
  const run = spawnSync(process.execPath, ['scripts/ci/required-check.mjs'], {
    cwd: root,
    env: {
      ...process.env,
      NEEDS_JSON: '{}',
      GATES_JSON: JSON.stringify(gates),
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Missing job results/);
});

test('a draft never passes under the required name; a ready run needs the held jobs', () => {
  const expected = Object.keys(workflow.jobs).filter(
    (id) => id !== 'lint-and-test',
  );
  const gates = JSON.parse(
    workflow.jobs['lint-and-test'].steps.find(
      (step) => step.run === 'node scripts/ci/required-check.mjs',
    ).env.GATES_JSON,
  );
  const retries = JSON.parse(
    workflow.jobs['lint-and-test'].steps.find(
      (step) => step.run === 'node scripts/ci/required-check.mjs',
    ).env.RETRIES_JSON,
  );
  // A retry job skips whenever the job it retries was not cancelled.
  const run = (outputs, skipped, checkName) =>
    assertJobResults(
      gates,
      Object.fromEntries(
        expected.map((id) => [
          id,
          {
            result:
              skipped.includes(id) || id in retries ? 'skipped' : 'success',
            ...(id === 'detect-changes' ? { outputs } : {}),
          },
        ]),
      ),
      retries,
      checkName,
    );
  const tested = [
    'engine-tests',
    'server-tests',
    'web-tests',
    'catalog-and-model-tests',
    'e2e',
    'simulation-checks',
  ];
  const packs = ['web-build', 'build-test', 'build-test-mac'];
  const held = [...tested, ...packs];
  const draft = {
    engine: 'true',
    server: 'true',
    web: 'true',
    suites: 'true',
    browser: 'true',
    simulation: 'true',
    'pr-desktop': 'true',
    'pr-mac': 'true',
    ready: 'false',
    tests: 'true',
    'pack-tests': 'true',
  };
  const readyPr = { ...draft, ready: 'true' };
  const push = { ...readyPr, 'pr-desktop': 'false', 'pr-mac': 'false' };
  // Draft: red under the required name, or under no name, whether its held
  // jobs skipped or everything passed. Its own name is green: it says what the
  // draft proved, and branch protection does not know it.
  for (const skipped of [held, []]) {
    for (const name of [undefined, AGGREGATOR])
      assert.throws(
        () => run(draft, skipped, name),
        /must not report as Lint and Test.*mark it ready for review/i,
      );
    assert.equal(run(draft, skipped, DRAFT_AGGREGATOR), true);
  }
  // The same results on a ready run pass.
  assert.equal(run(readyPr, []), false);
  // A draft's real failure is named instead of the draft.
  for (const id of ['detect-changes', 'static-checks'])
    assert.throws(
      () => run(draft, [...held, id], DRAFT_AGGREGATOR),
      new RegExp(id),
    );
  // Ready PR: each held job must run when its other gates are on.
  for (const id of held)
    assert.throws(() => run(readyPr, [id]), new RegExp(`${id}=skipped`));
  // Push to main: only Web Build and the win/mac packs skip (Desktop Packs).
  assert.doesNotThrow(() => run(push, packs));
  for (const id of tested)
    assert.throws(() => run(push, [id]), new RegExp(`${id}=skipped`));
  // A push that repeats a finished pull request run turns `tests` off: the test
  // jobs may skip, Static Checks and Detect Changes may not.
  const repeat = { ...push, tests: 'false', 'pack-tests': 'false' };
  assert.equal(run(repeat, [...tested, ...packs]), false);
  // The pack job may not, once the finished run left it to this push.
  assert.throws(
    () => run({ ...repeat, 'pack-tests': 'true' }, [...tested, ...packs]),
    /simulation-checks=skipped/,
  );
  for (const id of ['detect-changes', 'static-checks'])
    assert.throws(
      () => run(repeat, [...tested, ...packs, id]),
      new RegExp(`${id}=skipped`),
    );
  // Anything but the word 'false' is no reason to skip a test.
  for (const tests of [undefined, '', 'False', 'unknown'])
    for (const id of tested)
      assert.throws(
        () => run({ ...push, tests, 'pack-tests': tests }, [...packs, id]),
        new RegExp(`${id}=skipped`),
      );
  // A missing or malformed draft fact never excuses a skipped E2E.
  for (const ready of [undefined, '', 'False', 'unknown'])
    assert.throws(() => run({ ...draft, ready }, ['e2e']), /e2e=skipped/);
});

// The branch-protection promise, for every job the workflow has today: with
// every gate on, no job may be skipped, failed, cancelled or missing; and a gate
// that is off excuses a skip, never a failure or a cancellation.
test('no job can be skipped, failed, cancelled or missing unseen', () => {
  const { env } = workflow.jobs['lint-and-test'].steps.find(
    (step) => step.run === 'node scripts/ci/required-check.mjs',
  );
  const gates = JSON.parse(env.GATES_JSON);
  const retries = JSON.parse(env.RETRIES_JSON);
  const ids = Object.keys(workflow.jobs).filter((id) => id !== 'lint-and-test');
  assert.deepEqual(
    [...workflow.jobs['lint-and-test'].needs].sort(),
    ids.sort(),
  );
  const judge = (value, results) =>
    assertJobResults(
      gates,
      Object.fromEntries(
        ids.flatMap((id) => {
          const result =
            id in results ? results[id] : id in retries ? 'skipped' : 'success';
          if (result === undefined) return [];
          const outputs = Object.fromEntries(
            Object.keys(workflow.jobs['detect-changes'].outputs).map((name) => [
              name,
              name === 'ready' ? 'true' : value,
            ]),
          );
          return [
            [id, { result, ...(id === 'detect-changes' && { outputs }) }],
          ];
        }),
      ),
      retries,
      AGGREGATOR,
    );
  assert.equal(judge('true', {}), false);
  for (const id of ids.filter((id) => !(id in retries))) {
    for (const result of ['skipped', 'failure', 'cancelled', 'abandoned', ''])
      assert.throws(() => judge('true', { [id]: result }), undefined, id);
    for (const result of ['failure', 'cancelled'])
      assert.throws(() => judge('false', { [id]: result }), undefined, id);
    // GitHub lists every job of `needs`; a job that is not there was dropped
    // from it, which the comparison above and the gate list both catch.
    assert.throws(() => judge('true', { [id]: undefined }), undefined, id);
  }
});
