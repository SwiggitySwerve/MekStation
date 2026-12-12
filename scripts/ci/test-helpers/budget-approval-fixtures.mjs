import { checkBudgetPolicy } from '../budget-approval.mjs';
import { loadBudgets } from '../budget-config.mjs';
import { BUDGET_RAISE_LABEL } from '../garden-approval.mjs';

// Fixtures shared by budget-approval.test.mjs and
// budget-approval-interleavings.test.mjs (the long seeded sweep runs in its
// own file so node --test runs it alongside the other files).

// A label with no budget meaning: a PR carrying only it has no raise label.
export const OTHER_LABEL = 'other-label';

// Every caller binds the run to a head. These rows run for the fixture's head
// unless they name another; the binding rows call checkBudgetPolicy directly.
export const RUN_HEAD = 'a'.repeat(40);
export const policy = (args) =>
  checkBudgetPolicy({ expectedHead: RUN_HEAD, eventPath: undefined, ...args });
export const NEW_HEAD = 'c'.repeat(40);

// Parsed once per process; every fixture deep-copies it.
const BUDGETS = loadBudgets();

export function fixture() {
  const statuses = [],
    config = structuredClone(BUDGETS);
  config.dependencies = {
    root: { lockEntries: 1, directDependencies: 1 },
    desktop: { lockEntries: 1, directDependencies: 1 },
  };
  // By default the PR raises a non-count budget (the E2E timeout) with the
  // raise label and the owner's approval of its live head, so removing the
  // label or the approval is a refusal. Counts are report-only (§193.2).
  const budgets = { base: structuredClone(config), head: config };
  raiseE2eTimeout(budgets.head);
  const pull = {
    number: 1,
    state: 'open',
    user: { id: 2, login: 'author' },
    head: { sha: 'a'.repeat(40) },
    base: { sha: 'b'.repeat(40), ref: 'main', repo: { full_name: 'o/r' } },
    labels: [{ name: BUDGET_RAISE_LABEL }],
  };
  const reviews = [
    {
      id: 5,
      submitted_at: '2026-11-01T00:00:00Z',
      user: { id: 1, type: 'User', login: 'owner' },
      state: 'APPROVED',
    },
  ];
  const manifest = { dependencies: { x: '1' } },
    lock = {
      lockfileVersion: 3,
      packages: { '': manifest, 'node_modules/x': {}, 'node_modules/y': {} },
    };
  const github = {
    rest: {
      repos: {
        listPullRequestsAssociatedWithCommit: () => {},
        get: async () => ({
          data: { owner: { login: 'owner', type: 'User', id: 1 } },
        }),
        getContent: async ({ path, ref }) => {
          if (
            path === 'config/ci/budgets.json' &&
            ref === pull.base.sha &&
            budgets.base === null
          )
            throw Object.assign(new Error('Missing initial baseline'), {
              status: 404,
            });
          const data =
            path === 'config/ci/budgets.json'
              ? ref === pull.base.sha
                ? budgets.base
                : budgets.head
              : path.endsWith('package-lock.json')
                ? lock
                : manifest;
          return {
            data: {
              encoding: 'base64',
              content: Buffer.from(JSON.stringify(data)).toString('base64'),
            },
          };
        },
        createCommitStatus: async (status) => {
          statuses.push(status);
          return { data: status };
        },
      },
      pulls: {
        get: async () => ({ data: structuredClone(pull) }),
        listReviews: () => {},
      },
      actions: {
        listWorkflowRuns: async () => ({
          data: {
            workflow_runs: [
              {
                id: 7,
                head_sha: 'a'.repeat(40),
                event: 'pull_request',
                run_attempt: 1,
                check_suite_id: 8,
                status: 'completed',
                conclusion: 'success',
                run_started_at: '2026-11-01T00:00:00Z',
              },
            ],
          },
        }),
        // A full-scope (ready) run: E2E ran. fullRunJobs/draftRunJobs below.
        listJobsForWorkflowRunAttempt: async () => ({ data: fullRunJobs() }),
      },
      checks: {
        listForRef: async () => ({
          data: {
            check_runs: [
              {
                id: 1,
                check_suite: { id: 8 },
                started_at: '2026-11-01T00:00:01Z',
                name: 'Lint and Test',
                app: { slug: 'github-actions' },
                status: 'completed',
                conclusion: 'success',
              },
            ],
          },
        }),
      },
    },
    paginate: async (method) =>
      method === github.rest.repos.listPullRequestsAssociatedWithCommit
        ? [structuredClone(pull)]
        : method === github.rest.pulls.listReviews
          ? reviews.map((review) => ({ ...review, commit_id: pull.head.sha }))
          : [],
  };
  return { github, pull, statuses, budgets, reviews };
}

// Job listings adapted from run 48427305015 (ready) and 48426318500 (draft),
// the two PR Checks runs of #3502's head 775b2e4b8.
const job = (name, conclusion) => ({ name, status: 'completed', conclusion });
const jobsOf = (jobs) => ({ total_count: jobs.length, jobs });
export const fullRunJobs = (count = 6) =>
  jobsOf([
    job('Detect Changes', 'success'),
    ...Array.from({ length: count }, (_, i) =>
      job(`E2E (${i + 1}/${count})`, 'success'),
    ),
    job('Simulation Checks and Linux Pack', 'success'),
    job('Lint and Test', 'success'),
  ]);
export const draftRunJobs = () =>
  jobsOf([
    job('Detect Changes', 'success'),
    job('Simulation Checks and Linux Pack', 'skipped'),
    job('E2E (${{ matrix.shard }}/6)', 'skipped'),
    job('Build Test / ${{ matrix.platform }}', 'skipped'),
    job('Lint and Test', 'success'),
  ]);

/** Set the E2E timeout with samples whose recorded median yields it. */
export function setE2eTimeout(config, minutes) {
  const timeout = config.timeouts.e2e;
  timeout.minutes = minutes;
  timeout.medianSeconds = minutes * 30 - 10;
  timeout.samples = [
    { runId: 1, job: 'E2E (1/2)', seconds: timeout.medianSeconds },
  ];
}

/** A non-count raise: the E2E timeout from its configured minutes to one more. */
export const raiseE2eTimeout = (config) =>
  setE2eTimeout(config, config.timeouts.e2e.minutes + 1);

// The last status per (sha, context): what GitHub shows for that context.
export const finalState = (statuses, sha, context) =>
  statuses.filter((s) => s.sha === sha && s.context === context).at(-1)?.state;

// A budget raise the owner approved on the exact head, with the raise label
// (the fixture's E2E timeout raise) and an unrelated label.
export function approvedRaise() {
  const f = fixture();
  f.pull.labels = [{ name: OTHER_LABEL }, { name: BUDGET_RAISE_LABEL }];
  return f;
}

// A small deterministic generator, so the sweep below is reproducible.
export function lcg(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function sharedHeadApprovals(count = 2) {
  const fixtures = Array.from({ length: count }, () => approvedRaise());
  fixtures.forEach((f, index) => {
    f.pull.number = index + 1;
  });
  const statuses = [];
  const github = fixtures[0].github;
  github.rest.pulls.get = async ({ pull_number }) => ({
    data: structuredClone(fixtures[pull_number - 1].pull),
  });
  github.paginate = async (method, args) =>
    method === github.rest.repos.listPullRequestsAssociatedWithCommit
      ? fixtures.map((f) => structuredClone(f.pull))
      : [
          {
            id: 5,
            submitted_at: '2026-11-01T00:00:00Z',
            user: { id: 1, type: 'User', login: 'owner' },
            commit_id: fixtures[args.pull_number - 1].pull.head.sha,
            state: 'APPROVED',
          },
        ];
  github.rest.repos.createCommitStatus = async (status) => {
    statuses.push(status);
    return { data: status };
  };
  return { fixtures, github, statuses };
}
