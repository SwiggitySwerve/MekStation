import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

const read = (file) =>
  parse(fs.readFileSync(`.github/workflows/${file}`, 'utf8'));

// Pull-request runs, requested and completed, share the per-branch group, so
// a requested hold cannot overtake that branch's completed guard. A requested
// non-PR run starts no job and gets a run-unique group, so it cannot replace a
// pending completed guard for main.
const GUARD_NOOP =
  "github.event.action == 'requested' && github.event.workflow_run.event != 'pull_request' && format('ci-report-noop-{0}', github.run_id)";
const GUARD_BRANCH =
  "format('ci-report-{0}-{1}', github.repository, github.event.workflow_run.head_branch)";
const GUARD_GROUP = `\${{ ${GUARD_NOOP} || ${GUARD_BRANCH} }}`;

test('no event budget publisher queues evaluations; only the Guard and serialized reconciliation have concurrency', () => {
  const publishers = [];
  for (const file of fs
    .readdirSync('.github/workflows')
    .filter((file) => /\.ya?ml$/.test(file))) {
    const workflow = read(file);
    for (const [id, job] of Object.entries(workflow.jobs)) {
      let publishes = false;
      for (const step of job.steps ?? []) {
        const code = step.with?.script ?? step.run ?? '';
        if (/budget-reconcile\.mjs|reconcileBudgetStatuses/.test(code)) {
          publishes = true;
          continue;
        }
        if (!/budget-approval\.mjs|checkBudgetPolicy/.test(code)) continue;
        const calls = [
          ...code.matchAll(/checkBudgetPolicy\(\{([\s\S]*?)\}\)/g),
        ];
        assert.ok(
          calls.length,
          `${file}/${id}: unclassified budget policy consumer`,
        );
        if (calls.some((call) => !/\bpublish:\s*false\b/.test(call[1])))
          publishes = true;
      }
      if (!publishes) continue;
      publishers.push(`${file}/${id}`);
      assert.equal(
        job.concurrency,
        undefined,
        `${file}/${id}: publisher job must not queue evaluations`,
      );
      if (file === 'lint-and-test-guard.yml')
        assert.deepEqual(workflow.concurrency, {
          group: GUARD_GROUP,
          'cancel-in-progress': false,
        });
      else if (file === 'ci-budget-reconcile.yml')
        assert.deepEqual(workflow.concurrency, {
          group: 'ci-budget-reconcile',
          'cancel-in-progress': false,
        });
      else
        assert.equal(
          workflow.concurrency,
          undefined,
          `${file}: publisher workflow must not queue evaluations`,
        );
    }
  }
  assert.deepEqual(publishers.sort(), [
    'ci-budget-approval.yml/approval',
    'ci-budget-label-approval.yml/approval',
    'ci-budget-reconcile.yml/reconcile',
    'lint-and-test-guard.yml/guard',
  ]);
  assert.equal(read('ci-budget-approval.yml').concurrency, undefined);
  assert.equal(read('lint-and-test-guard.yml').concurrency.group, GUARD_GROUP);
  // The noop group is exactly the runs whose guard job starts nothing.
  assert.equal(
    read('lint-and-test-guard.yml').jobs.guard.if,
    "github.event.action == 'completed' || github.event.workflow_run.event == 'pull_request'",
  );
});

test('hourly reconciliation is default-branch only, trusted, bounded and grants no new permissions', () => {
  const workflow = read('ci-budget-reconcile.yml');
  assert.equal(workflow.name, 'CI Budget Reconciliation');
  assert.deepEqual(workflow.on, {
    schedule: [{ cron: '17 * * * *' }],
    workflow_dispatch: null,
  });
  assert.deepEqual(workflow.permissions, {});
  // Serialized so overlapping runs cannot overwrite each other's writes.
  assert.deepEqual(workflow.concurrency, {
    group: 'ci-budget-reconcile',
    'cancel-in-progress': false,
  });
  assert.deepEqual(Object.keys(workflow.jobs), ['reconcile']);
  const job = workflow.jobs.reconcile;
  assert.equal(
    job.if,
    "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)",
  );
  assert.equal(job['runs-on'], 'ubuntu-latest');
  assert.equal(job['timeout-minutes'], 10);
  assert.deepEqual(
    job.permissions,
    read('ci-budget-approval.yml').jobs.approval.permissions,
  );
  assert.equal(job.steps.length, 2, 'No PR install or code execution');
  assert.equal(job.steps[0].uses, 'actions/checkout@v6');
  assert.equal(
    job.steps[0].with.ref,
    '${{ github.event.repository.default_branch }}',
  );
  assert.equal(job.steps[0].with['persist-credentials'], false);
  assert.equal(job.steps[1].uses, 'actions/github-script@v8');
  const code = job.steps[1].with.script;
  assert.match(
    code,
    /import\(`\$\{process.env.GITHUB_WORKSPACE\}\/scripts\/ci\/budget-reconcile.mjs`\)/,
  );
  assert.match(
    code,
    /reconcileBudgetStatuses\(\{ github, \.\.\.context.repo, runNumber: context.runNumber, core \}\)/,
  );
  const source = fs.readFileSync('scripts/ci/budget-reconcile.mjs', 'utf8');
  assert.match(source, /expectedHead:\s*head,\s*reconcile:\s*true/);
  assert.match(source, /core.info\(policyOutcomeLine\(number, result\)\)/);
  assert.doesNotMatch(
    source,
    /if \(outcome.fail\) core.setFailed\(outcome.line\)/,
  );
  assert.match(source, /unverified or uncorrected write/);
});

test('label and base reevaluation is unfiltered, trusted, head-bound and uses the shared outcome', () => {
  const label = read('ci-budget-label-approval.yml');
  assert.deepEqual(label.on, {
    pull_request_target: {
      branches: ['main'],
      types: ['labeled', 'unlabeled', 'edited'],
    },
  });
  assert.equal(label.name, 'CI Budget Label and Base Approval');
  assert.deepEqual(label.permissions, {});
  assert.deepEqual(
    label.jobs.approval.permissions,
    read('ci-budget-approval.yml').jobs.approval.permissions,
  );
  assert.equal(label.jobs.approval['timeout-minutes'], 3);
  const steps = label.jobs.approval.steps;
  const checkouts = steps.filter((step) =>
    step.uses?.startsWith('actions/checkout@'),
  );
  assert.equal(checkouts.length, 1);
  assert.equal(
    checkouts[0].with.ref,
    '${{ github.event.repository.default_branch }}',
  );
  assert.equal(checkouts[0].with['persist-credentials'], false);
  assert.equal(steps.length, 2);
  const script = steps[1].with.script;
  assert.match(
    script,
    /import\(`\$\{process.env.GITHUB_WORKSPACE\}\/scripts\/ci\/budget-approval.mjs`\)/,
  );
  assert.match(
    script,
    /checkBudgetPolicy\(\{ github, owner, repo, number, expectedHead: context.payload.pull_request.head.sha \}\)/,
  );
  assert.match(script, /const outcome = guardOutcome\(number, result\)/);
  assert.match(script, /if \(outcome.fail\) core.setFailed\(outcome.line\)/);
  for (const type of ['labeled', 'unlabeled'])
    assert.ok(
      !read('ci-budget-approval.yml').on.pull_request_target.types.includes(
        type,
      ),
    );
});

test('body-only edits skip the publisher job before runner allocation', () => {
  const job = read('ci-budget-label-approval.yml').jobs.approval;
  assert.equal(
    job.if,
    "github.event.action != 'edited' || github.event.changes.base",
  );
});
