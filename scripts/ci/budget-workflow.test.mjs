import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parse, parseDocument } from 'yaml';

import { assertJobResults } from './budget-aggregate.mjs';
import {
  checkRepositoryMetrics,
  exitCodeFor,
  run as runBudgetCheck,
} from './budget-check.mjs';
import { loadBudgets } from './budget-config.mjs';
import {
  observedBudgetValues,
  packageContributors,
} from './budget-metrics.mjs';
import {
  AGGREGATOR,
  AGGREGATOR_NAME,
  expandJob,
  expandedJobGraph,
  inducedWorkflowCensus,
  readWorkflow,
  workflowMetrics,
  workflowGraphContract,
  projectTimingLimits,
  workflowGraphFromSource,
} from './budget-workflow.mjs';
import {
  AGGREGATOR as GUARDED,
  DRAFT_AGGREGATOR,
} from './lint-and-test-guard.mjs';
import { STATIC_CHECKS } from './static-checks.mjs';

const root = process.cwd(),
  config = loadBudgets(),
  workflow = readWorkflow(root);

test('typical event census retains omitted, synchronize, ready and mixed types; labels stay visible elsewhere', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-event-types-'));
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
        assert.equal(census.jobs.length, labelOnly ? 0 : 1, label);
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

test('event-aware census preserves the deployed main profile counts and included files', () => {
  // Each count includes Actions Cache Prune, induced by PR Checks: an
  // induced workflow_run job counts whenever its source does, though its
  // `branches: [main]` filter keeps it from starting on a typical PR.
  const expected = {
    docs: 17,
    source: 24,
    data: 24,
    browser: 17,
    // desktop/ci/bootstrap/dependency include Web Build and the mac retry
    // leg, the retry counted as running (its worst case; it runs only after
    // an unacquired mac leg).
    desktop: 22,
    ci: 28,
    budgets: 23,
    bootstrap: 28,
    dependency: 28,
  };
  const { profiles } = workflowMetrics(root, config, workflow, { tests: true });
  for (const profile of profiles) {
    assert.equal(profile.active, expected[profile.id], profile.id);
    assert.deepEqual(
      profile.workflowFiles,
      ['actions-cache-prune.yml', 'lint-and-test-guard.yml', 'pr-checks.yml'],
      profile.id,
    );
  }
});

test('the PR Checks budget command rejects a re-added byte cap before collecting metrics', () => {
  const fixture = fs.mkdtempSync(
    path.join(os.tmpdir(), 'budget-tree-command-'),
  );
  try {
    const directory = path.join(fixture, 'config', 'ci');
    fs.mkdirSync(directory, { recursive: true });
    for (const id of [
      'standaloneStaticBytes',
      'webZipBytes',
      'installerBytes',
      'fooBytes',
    ]) {
      const next = structuredClone(config);
      next.limits[id] = 1;
      fs.writeFileSync(
        path.join(directory, 'budgets.json'),
        JSON.stringify(next),
      );
      assert.throws(
        () => runBudgetCheck([], fixture),
        /Byte limits are forbidden|limits: missing or unknown fields/,
      );
    }
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('PR and release workflows retain complete advisory web and installer census contracts', () => {
  for (const file of ['pr-checks.yml', 'release.yml']) {
    const source = fs.readFileSync(
      path.join(root, '.github/workflows', file),
      'utf8',
    );
    const document = parseDocument(source, { uniqueKeys: true });
    assert.deepEqual(document.errors, []);
    const parsed = document.toJS();
    assert.ok(Object.keys(parsed.jobs).length > 0);
    for (const [id, job] of Object.entries(parsed.jobs))
      assert.ok(expandJob(id, job).length > 0);
    const steps = Object.values(parsed.jobs).flatMap((job) => job.steps ?? []);
    for (const kind of ['web', 'installers']) {
      const census = steps.find((step) =>
        step.run?.includes(`budget-artifacts.mjs --kind ${kind}`),
      );
      assert.ok(census, `${file}: ${kind}`);
      assert.match(census.name, /Census/);
      assert.match(census.name, /advisory/);
      assert.equal(census['continue-on-error'], undefined);
      assert.ok(
        steps.some((step) =>
          step.with?.path?.includes(
            `budget-output/${kind === 'web' ? 'web' : 'installers'}.json`,
          ),
        ) ||
          (file === 'release.yml' && kind === 'web'),
      );
    }
  }
});

test('oversized advisory garden input is diagnosed without running the publisher', async () => {
  const source = parse(
    fs.readFileSync(path.join(root, '.github/workflows/ci-garden.yml'), 'utf8'),
  );
  const step = Object.values(source.jobs)
    .flatMap((job) => job.steps ?? [])
    .find((entry) => entry.name?.startsWith('Publish one garden issue'));
  const messages = [];
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const run = new AsyncFunction('require', 'process', 'core', step.with.script);
  await run(
    () => ({
      lstatSync: () => ({
        isFile: () => true,
        isSymbolicLink: () => false,
        size: 9 * 1024 * 1024,
      }),
      readFileSync: () => assert.fail('Oversized input must not be read'),
    }),
    { env: { RUNNER_TEMP: '/temp' } },
    { info: (value) => messages.push(value) },
  );
  assert.match(messages.join(), /Advisory garden publication unavailable/);
});
const repository = () => ({
  schema: 'mekstation/ci-budget-metrics/v1',
  budgetConfigHash: 'a'.repeat(64),
  workflow: workflowMetrics(root, config, workflow, { tests: true }),
  dependencies: structuredClone(config.dependencies),
  cache: { files: ['one.test.ts'], unkeyable: [], repoWide: [] },
});

// Draft PRs run Detect Changes, Static Checks, the package tests and the
// aggregator; E2E, Simulation/Linux Pack, Web Build, win/mac Build Test and
// its mac retry wait for ready. Detect Changes publishes the draft fact as the `ready` gate, so the
// aggregator proves those skips the same way it proves path-gated ones.
const DRAFT_HELD = {
  e2e: "needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.tests == 'true'",
  'simulation-checks':
    "needs.detect-changes.outputs.code == 'true' && needs.detect-changes.outputs.ready == 'true' && needs.detect-changes.outputs.tests == 'true'",
  'web-build':
    "needs.detect-changes.outputs.pr-desktop == 'true' && needs.detect-changes.outputs.ready == 'true'",
  'build-test':
    "needs.detect-changes.outputs.pr-desktop == 'true' && needs.detect-changes.outputs.ready == 'true'",
  'build-test-mac-retry':
    "!cancelled() && needs.detect-changes.outputs.pr-desktop == 'true' && needs.detect-changes.outputs.ready == 'true' && (needs.build-test.result == 'cancelled' || needs.build-test.result == 'abandoned')",
};

test('drafts hold E2E, Sim/Pack and Build Test until ready; the ready transition runs the full set', () => {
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
    else
      assert.doesNotMatch(
        job.if ?? '',
        /draft|ready|pull_request/,
        `${id} must run on drafts`,
      );
    for (const step of job.steps ?? [])
      assert.doesNotMatch(
        step.if ?? '',
        /draft|ready_for_review|outputs\.ready\b/,
        `${id}/${step.name}`,
      );
  }
  for (const id of ['detect-changes', 'static-checks'])
    assert.equal(workflow.jobs[id].if, undefined, id);
  const gates = JSON.parse(
    workflow.jobs['lint-and-test'].steps.find(
      (step) => step.run === 'node scripts/ci/budget-aggregate.mjs',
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
    workflow.jobs['lint-and-test'].steps.at(-1).env.CHECK_NAME,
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

test('a draft-held job without its ready condition fails the contract', () => {
  for (const id of Object.keys(DRAFT_HELD)) {
    const next = structuredClone(workflow);
    next.jobs[id].if = DRAFT_HELD[id].replace(
      /needs\.detect-changes\.outputs\.ready == 'true' && | && needs\.detect-changes\.outputs\.ready == 'true'/,
      '',
    );
    assert.throws(() => workflowMetrics(root, config, next), id);
  }
});

test('the package tests may run 20 minutes on every event, whatever their median', () => {
  const { minutes, medianSeconds } = config.timeouts['web-tests'];
  assert.equal(minutes, 20);
  assert.ok(2 * medianSeconds < 20 * 60, 'the floor decides, not the median');
  assert.equal(workflow.jobs['web-tests']['timeout-minutes'], 20);
  for (const other of [12, 21]) {
    const next = structuredClone(workflow);
    next.jobs['web-tests']['timeout-minutes'] = other;
    const { violations } = checkRepositoryMetrics(
      config,
      {
        ...repository(),
        workflow: workflowMetrics(root, config, next, { tests: true }),
      },
      [],
    );
    assert.deepEqual(
      violations.map(({ code }) => code),
      ['timeout'],
    );
  }
});

test('the Guard only reports a missing aggregator, from one trusted script, on completed runs', () => {
  const guard = parse(
    fs.readFileSync(
      path.join(root, '.github/workflows/lint-and-test-guard.yml'),
      'utf8',
    ),
  );
  assert.deepEqual(guard.on, {
    workflow_run: { workflows: ['PR Checks'], types: ['completed'] },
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
  assert.equal(job.if, undefined);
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
    assert.doesNotMatch(
      text,
      /budget-approval|budget-reconcile|checkBudgetPolicy/,
      file,
    );
  }
  assert.deepEqual(statusWriters, ['lint-and-test-guard.yml']);
  // The job reads its own run's results and nothing else.
  const steps = workflow.jobs['lint-and-test'].steps;
  assert.deepEqual(
    steps.map((step) => step.uses ?? step.run),
    ['actions/checkout@v6', 'node scripts/ci/budget-aggregate.mjs'],
  );
  assert.deepEqual(workflow.jobs['lint-and-test'].permissions, {
    contents: 'read',
    actions: 'read',
  });
});

test('PR Checks is the only ready listener', () => {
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
  assert.deepEqual(listeners, ['pr-checks.yml']);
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
      /ok \d+ - a run without the aggregator job is reported as failed/,
    );
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('source graph reuses the unique-key parser and canonical expansion', () => {
  const source = fs.readFileSync(
    path.join(root, '.github/workflows/pr-checks.yml'),
    'utf8',
  );
  assert.deepEqual(
    workflowGraphFromSource(source),
    workflowGraphContract(workflow),
  );
  for (const invalid of [
    null,
    undefined,
    Buffer.from(source),
    '',
    'jobs: [',
    'jobs:\n  same: {}\n  same: {}\n',
    'jobs:\n  a:\n    needs: absent\n    steps: []\n',
  ]) {
    assert.throws(() => workflowGraphFromSource(invalid));
  }
});

test('short-form unknown triggers cannot hide additional workflow jobs', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-workflow-'));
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

test('matrix template metadata and soft timing projection share expanded names', () => {
  const graph = workflowGraphContract(workflow);
  assert.deepEqual(graph.matrixGroups['Build Test / ${{ matrix.platform }}'], [
    'Build Test / win',
    'Build Test / mac',
  ]);
  const names = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `E2E (${i}/8)`);
  assert.deepEqual(graph.matrixGroups[workflow.jobs.e2e.name], names);
  assert.deepEqual(
    graph.jobGraph[AGGREGATOR].filter((name) => name.startsWith('E2E (')),
    names,
  );
  const { jobsMs } = projectTimingLimits(config, workflow);
  for (const name of names)
    assert.equal(jobsMs[name], config.timeouts.e2e.minutes * 60000, name);
});

test('expanded count includes matrix legs, detector, aggregator and induced trusted guard', () => {
  const metrics = workflowMetrics(root, config, workflow, { tests: true });
  const source = metrics.profiles.find((p) => p.id === 'source');
  assert.equal(source.active, 24); // 22 PR Checks + the induced guard and cache prune
  assert.equal(source.expanded, 28); // also exposes Web Build, the 2 gated packaging legs and the mac retry
  assert.equal(
    source.census.filter((j) => j.file === 'lint-and-test-guard.yml').length,
    1,
  );
  // PARITY-PLAN §193.2: the typical job count is reported, never blocking.
  const overJobs = checkRepositoryMetrics(
    { ...config, limits: { ...config.limits, typicalPrJobs: 9 } },
    repository(),
    [],
  );
  assert.deepEqual(overJobs.violations, []);
  const jobs = overJobs.overBudget.filter((v) => v.code === 'typicalPrJobs');
  assert.ok(jobs.length);
  assert.ok(
    jobs.every(
      (v) =>
        v.key === 'limits.typicalPrJobs' &&
        v.limit === 9 &&
        v.delta === v.value - 9,
    ),
  );
  const graph = expandedJobGraph(workflow);
  assert.ok(graph['Lint and Test'].includes('Build Test / win'));
  assert.ok(
    inducedWorkflowCensus(root, [
      'packages/engine/src/utils/uuid.ts',
    ]).files.includes('lint-and-test-guard.yml'),
  );
});

test('new reporting job is counted and every job must reach aggregator', () => {
  const next = structuredClone(workflow);
  next.jobs.report = {
    name: 'Report',
    'runs-on': 'ubuntu-latest',
    steps: [{ run: 'true' }],
  };
  assert.throws(() => workflowMetrics(root, config, next), /accounted/);
  next.jobs['lint-and-test'].needs.push('report');
  assert.throws(() => workflowMetrics(root, config, next), /static timeout/);
});

test('dynamic/unknown matrices, conditions and aggregator bypasses fail closed', () => {
  assert.throws(() =>
    expandJob('x', { strategy: { matrix: '${{ fromJSON(inputs.matrix) }}' } }),
  );
  for (const mutate of [
    (w) => {
      w.jobs.e2e.if = 'false';
    },
    (w) => {
      w.jobs['lint-and-test'].if = 'success()';
    },
    (w) => {
      w.jobs['lint-and-test'].steps.find((s) =>
        s.run?.includes('budget-aggregate.mjs'),
      ).run = 'echo pass';
    },
    (w) => {
      w.jobs['lint-and-test'].steps.find((s) =>
        s.run?.includes('budget-aggregate.mjs'),
      )['continue-on-error'] = true;
    },
    (w) => {
      w.jobs['lint-and-test'].steps.find((s) =>
        s.run?.includes('budget-aggregate.mjs'),
      ).env.GATES_JSON = '{}';
    },
    (w) => {
      w.jobs['lint-and-test'].steps.find((s) =>
        s.run?.includes('budget-aggregate.mjs'),
      ).env.RETRIES_JSON = '{}';
    },
    (w) => {
      w.jobs['lint-and-test'].steps.find((s) =>
        s.run?.includes('budget-aggregate.mjs'),
      ).env.RETRIES_JSON = '{"build-test-mac-retry":"e2e"}';
    },
    (w) => {
      w.jobs['build-test-mac-retry']['continue-on-error'] = true;
    },
    // The aggregator under its required name on a draft, or judged by another.
    (w) => {
      w.jobs['lint-and-test'].name = AGGREGATOR;
    },
    (w) => {
      delete w.jobs['lint-and-test'].steps.at(-1).env.CHECK_NAME;
    },
    ...[
      (step) => (step['continue-on-error'] = true),
      (step) => (step.if = "steps.changes.outputs.code == 'true'"),
      (step) => (step.run += ' --only Lint'),
      (step) => delete step.env.PR_LABELS_JSON,
    ].map(
      (change) => (w) =>
        change(
          w.jobs['static-checks'].steps.find((s) =>
            s.run?.includes('static-checks.mjs'),
          ),
        ),
    ),
    (w) => {
      w.jobs['simulation-checks'].steps.find((s) =>
        s.run?.includes('budget-artifacts.mjs'),
      ).run += ' || true';
    },
    (w) => {
      w.jobs['simulation-checks']['continue-on-error'] = true;
    },
    (w) => {
      w.jobs['simulation-checks'].steps.find((s) =>
        s.run?.includes('--kind installers'),
      )['continue-on-error'] = true;
    },
    (w) => {
      w.jobs['simulation-checks'].steps.find((s) =>
        s.run?.includes('--kind installers'),
      ).run += ' || true';
    },
    (w) => {
      w.jobs['simulation-checks'].steps.find((s) =>
        s.run?.includes('--kind installers'),
      ).if =
        "${{ !cancelled() && needs.detect-changes.outputs.packaging == 'false' }}";
    },
    (w) => {
      w.jobs['simulation-checks'].steps.find((s) =>
        s.run?.includes('--kind installers'),
      ).if = '${{ !cancelled() }}';
    },
  ]) {
    const next = structuredClone(workflow);
    mutate(next);
    assert.throws(() => workflowMetrics(root, config, next));
  }
});

/**
 * Fails unless the advisory reporter (tolerated) and the compiler comparison
 * (blocking, gated on `compilers`) run in Sim + Pack after its build, and
 * Static has neither.
 */
function assertLateReports(jobs) {
  const sim = jobs['simulation-checks'],
    staticJob = jobs['static-checks'];
  const mainOnly = "${{ !cancelled() && github.event_name != 'pull_request' }}";
  const compilers =
    "${{ !cancelled() && needs.detect-changes.outputs.compilers == 'true' }}";
  const late = [
    [
      'Prepare source-head graphs and prove advisory reporting read-only',
      'node scripts/ci/budget-github.mjs',
      true,
      mainOnly,
    ],
    [
      'Compare Microsoft TypeScript and tsrs diagnostics',
      'node scripts/qc/tsrs-side-check.mjs',
      undefined,
      compilers,
    ],
  ];
  const at = (name) => sim.steps.findIndex((s) => s.name === name);
  const build = at('Build Next.js application');
  assert.ok(build >= 0);
  // After every step that feeds a timing budget, census or installer artifact.
  const lastCensus = at('Upload complete installer census');
  assert.ok(lastCensus > build);
  for (const [name, command, tolerated, condition] of late) {
    const step = sim.steps[at(name)];
    assert.ok(step?.run.includes(command), name);
    assert.ok(at(name) > lastCensus, `${name} runs after the last census`);
    assert.equal(step['continue-on-error'], tolerated, name);
    assert.equal(step.if, condition, name);
  }
  // The side-check's compilers read the generated route types.
  assert.ok(
    at('Generate Next.js route types') <
      at('Compare Microsoft TypeScript and tsrs diagnostics'),
  );
  assert.equal(sim.steps[at('Generate Next.js route types')].if, compilers);
  for (const [name, artifact] of [
    ['Upload canonical reporter inputs', 'ci-budget-inputs'],
    ['Upload in-Actions reporter dry-run proof', 'ci-budget-report-proof'],
  ]) {
    const step = sim.steps[at(name)];
    assert.equal(step?.with.name, artifact, name);
    assert.equal(
      step.if,
      "${{ always() && github.event_name != 'pull_request' }}",
      name,
    );
    assert.equal(step.with['if-no-files-found'], 'warn', name);
  }
  // Static Checks no longer carries them.
  for (const step of staticJob.steps) {
    assert.ok(!late.some(([name]) => name === step.name), step.name);
    assert.ok(!/budget-github|tsrs/.test(step.run ?? ''), step.name);
    assert.ok(!/ci-budget-(inputs|report-proof)/.test(step.with?.name ?? ''));
  }
  for (const { name, run } of STATIC_CHECKS)
    assert.ok(!/budget-github|tsrs-side-check/.test(run.join('\n')), name);
}

test('the reporter and compiler comparison run late in Simulation Checks and Linux Pack, only the reporter tolerated, none in Static', () => {
  assertLateReports(workflow.jobs);
  // No new job: the aggregator still needs every job.
  assert.deepEqual(
    [...workflow.jobs['lint-and-test'].needs].sort(),
    Object.keys(workflow.jobs)
      .filter((id) => id !== 'lint-and-test')
      .sort(),
  );
  // Mutants: a reporter that can fail its job, a comparison that cannot, one
  // back in Static Checks, and one moved before the build are refused.
  const strict = structuredClone(workflow.jobs);
  delete strict['simulation-checks'].steps.find(
    (s) => s.run === 'node scripts/ci/budget-github.mjs',
  )['continue-on-error'];
  assert.throws(() => assertLateReports(strict));
  const tolerated = structuredClone(workflow.jobs);
  tolerated['simulation-checks'].steps.find(
    (s) => s.run === 'node scripts/qc/tsrs-side-check.mjs',
  )['continue-on-error'] = true;
  assert.throws(() => assertLateReports(tolerated));
  const back = structuredClone(workflow.jobs);
  back['static-checks'].steps.push(
    back['simulation-checks'].steps.find(
      (s) => s.run === 'node scripts/ci/budget-github.mjs',
    ),
  );
  assert.throws(() => assertLateReports(back));
  const early = structuredClone(workflow.jobs);
  const steps = early['simulation-checks'].steps;
  const reporter = steps.findIndex(
    (s) => s.run === 'node scripts/ci/budget-github.mjs',
  );
  steps.unshift(...steps.splice(reporter, 1));
  assert.throws(() => assertLateReports(early), /after the last census/);
  // After the build but before the web census and Linux pack is refused too.
  const midway = structuredClone(workflow.jobs);
  const midSteps = midway['simulation-checks'].steps;
  const moved = midSteps.splice(
    midSteps.findIndex((s) => s.run === 'node scripts/ci/budget-github.mjs'),
    1,
  );
  midSteps.splice(
    midSteps.findIndex((s) => s.name === 'Build Next.js application') + 1,
    0,
    ...moved,
  );
  assert.throws(() => assertLateReports(midway), /after the last census/);
});

test('actual aggregator boundary rejects failures, unexpected skips, unknown/missing results and forged gates', () => {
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
  assert.doesNotThrow(() => assertJobResults(expected, gates, needs));
  for (const bad of [
    {},
    { ...needs, ghost: { result: 'success' } },
    { ...needs, e2e: { result: 'skipped' } },
    { ...needs, e2e: { result: 'failure' } },
    { ...needs, e2e: { result: 'cancelled' } },
    {
      ...needs,
      'detect-changes': { result: 'success', outputs: { code: 'unknown' } },
    },
  ])
    assert.throws(() => assertJobResults(expected, gates, bad));
  // A gate map entry must name its gates; an empty conjunction proves nothing.
  assert.throws(() =>
    assertJobResults(
      expected,
      { ...gates, e2e: [] },
      {
        ...needs,
        e2e: { result: 'skipped' },
      },
    ),
  );
  const run = spawnSync(process.execPath, ['scripts/ci/budget-aggregate.mjs'], {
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
  assert.match(run.stderr, /Missing or unknown/);
});

test('a draft never passes under the required name; a ready run needs the held jobs', () => {
  const expected = Object.keys(workflow.jobs).filter(
    (id) => id !== 'lint-and-test',
  );
  const gates = JSON.parse(
    workflow.jobs['lint-and-test'].steps.find(
      (step) => step.run === 'node scripts/ci/budget-aggregate.mjs',
    ).env.GATES_JSON,
  );
  const retries = JSON.parse(
    workflow.jobs['lint-and-test'].steps.find(
      (step) => step.run === 'node scripts/ci/budget-aggregate.mjs',
    ).env.RETRIES_JSON,
  );
  // A retry job skips whenever the job it retries was not cancelled.
  const run = (outputs, skipped, checkName) =>
    assertJobResults(
      expected,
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
  const held = ['e2e', 'simulation-checks', 'web-build', 'build-test'];
  const draft = {
    code: 'true',
    'pr-desktop': 'true',
    ready: 'false',
    tests: 'true',
    web: 'true',
  };
  const readyPr = { ...draft, ready: 'true' };
  const push = { ...readyPr, 'pr-desktop': 'false' };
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
  for (const id of ['detect-changes', 'static-checks', 'web-tests'])
    assert.throws(
      () => run(draft, [...held, id], DRAFT_AGGREGATOR),
      new RegExp(id),
    );
  // Ready PR: each held job must run when its other gates are on.
  for (const id of held)
    assert.throws(() => run(readyPr, [id]), new RegExp(`${id}=skipped`));
  // Push to main: only Web Build and the win/mac packs skip (Desktop Packs).
  assert.doesNotThrow(() => run(push, ['web-build', 'build-test']));
  for (const id of ['e2e', 'simulation-checks'])
    assert.throws(() => run(push, [id]), new RegExp(`${id}=skipped`));
  // A missing or malformed draft fact never excuses a skipped E2E.
  for (const ready of [undefined, '', 'False', 'unknown'])
    assert.throws(() => run({ ...draft, ready }, ['e2e']), /e2e=skipped/);
});

// The live workflow's typical job counts are over their limit too (nine package
// and eight E2E shards); the expanded-count test pins those rows, these pin the others.
const notJobCount = ({ code }) => code !== 'typicalPrJobs';

test('cache and dependency counts are report-only; timeout drift is red', () => {
  const metrics = repository();
  metrics.cache.files = Array.from(
    { length: config.limits.repoWideKeys + 1 },
    (_, i) => `${i}.test.ts`,
  );
  metrics.cache.unkeyable = metrics.cache.files
    .slice(0, config.limits.unkeyableTests + 1)
    .map((file) => ({ file, reason: 'whole env' }));
  metrics.cache.repoWide = metrics.cache.files.map((file) => ({
    file,
    reasons: ['child process'],
  }));
  metrics.dependencies.root.lockEntries++;
  metrics.dependencies.desktop.directDependencies += 2;
  // PARITY-PLAN §193.2: counts over their limits pass with a report line.
  const counts = checkRepositoryMetrics(config, metrics, []);
  assert.deepEqual(counts.violations, []);
  assert.deepEqual(
    counts.overBudget
      .filter(notJobCount)
      .map(({ key, value, limit, delta }) => [key, value, limit, delta]),
    [
      [
        'limits.unkeyableTests',
        config.limits.unkeyableTests + 1,
        config.limits.unkeyableTests,
        1,
      ],
      [
        'limits.repoWideKeys',
        config.limits.repoWideKeys + 1,
        config.limits.repoWideKeys,
        1,
      ],
      [
        'dependencies.root.lockEntries',
        config.dependencies.root.lockEntries + 1,
        config.dependencies.root.lockEntries,
        1,
      ],
      [
        'dependencies.desktop.directDependencies',
        config.dependencies.desktop.directDependencies + 2,
        config.dependencies.desktop.directDependencies,
        2,
      ],
    ],
  );
  // No label silences or changes the report.
  assert.deepEqual(
    checkRepositoryMetrics(config, metrics, ['ci-dependency-growth']),
    counts,
  );
  // A timeout is not a count: drift still blocks.
  metrics.workflow.timeouts.e2e++;
  const drifted = checkRepositoryMetrics(config, metrics, []);
  assert.deepEqual(
    drifted.violations.map((v) => v.code),
    ['timeout'],
  );
  assert.equal(drifted.overBudget.length, counts.overBudget.length);
  metrics.cache.files = [];
  assert.throws(() => checkRepositoryMetrics(config, metrics, []));
  assert.throws(() => checkRepositoryMetrics(config, repository(), null));
});

test('the CLI exits 0 when only counts are over and 1 on any violation', () => {
  const metrics = repository();
  metrics.dependencies.root.lockEntries++;
  const counts = checkRepositoryMetrics(config, metrics, []);
  assert.equal(counts.overBudget.filter(notJobCount).length, 1);
  assert.equal(exitCodeFor(counts), 0);
  metrics.workflow.timeouts.e2e++;
  const drifted = checkRepositoryMetrics(config, metrics, []);
  assert.equal(drifted.overBudget.filter(notJobCount).length, 1);
  assert.equal(exitCodeFor(drifted), 1);
});

test('the CLI fails closed on a malformed budgets.json before any census', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-cli-'));
  try {
    fs.mkdirSync(path.join(dir, 'config/ci'), { recursive: true });
    for (const content of ['{', '{}']) {
      fs.writeFileSync(path.join(dir, 'config/ci/budgets.json'), content);
      const run = spawnSync(
        process.execPath,
        [path.join(root, 'scripts/ci/budget-check.mjs')],
        { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      assert.equal(run.status, 1, content);
      assert.match(run.stderr, /^Budget inputs rejected: /, content);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('repository gate rejects omitted/unknown timeouts and omitted/reclassified profiles', () => {
  for (const mutate of [
    (metrics) => {
      delete metrics.workflow.timeouts.e2e;
    },
    (metrics) => {
      metrics.workflow.timeouts.unknown = 1;
    },
    (metrics) => {
      metrics.workflow.profiles.pop();
    },
    (metrics) => {
      metrics.workflow.profiles.push(metrics.workflow.profiles[0]);
    },
    (metrics) => {
      metrics.workflow.profiles.find((p) => p.typical).typical = false;
    },
  ]) {
    const metrics = repository();
    mutate(metrics);
    assert.throws(() => checkRepositoryMetrics(config, metrics, []));
  }
});

test('observation projections never turn absent package evidence into zero/cap values', () => {
  const metrics = repository(),
    projection = observedBudgetValues(config, metrics);
  assert.equal(projection.complete, true);
  assert.equal(projection.missing.length, 0);
  const reporting = observedBudgetValues(
    { ...config, reporting: { jobMinutes: 60.125, criticalPathMs: 650000.5 } },
    metrics,
  );
  assert.deepEqual(reporting.missing, projection.missing);
  assert.deepEqual(reporting.values, projection.values);
  assert.equal(projection.values['limits.installerBytes'], undefined);
  assert.equal(packageContributors(null).availability, 'unavailable');
  assert.throws(() => packageContributors({ schema: 'unknown', files: [] }));
});
