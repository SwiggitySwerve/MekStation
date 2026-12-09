import assert from 'node:assert/strict';
import { test } from 'node:test';

import { budgetRaises, loadBudgets } from './budget-config.mjs';
import {
  evaluateBudgetRaiseApproval,
  validateApprovalRecord,
} from './garden-approval.mjs';

const owner = { id: 42, login: 'live-owner', type: 'User' };
const head = 'a'.repeat(40);
const review = {
  id: 100,
  user: owner,
  state: 'APPROVED',
  commit_id: head,
  submitted_at: '2026-11-05T12:00:00Z',
};
const context = () => ({
  raises: [{ id: 'from-g1' }],
  repositoryOwner: owner,
  pullRequest: {
    user: { id: 7, login: 'contributor', type: 'User' },
    head: { sha: head },
    labels: [{ name: 'ci-budget-raise' }],
  },
  reviews: [review],
});

test('a raise requires both label and explicit current-head human owner approval', () => {
  assert.equal(evaluateBudgetRaiseApproval(context()).allowed, true);
  const input = context();
  input.pullRequest.labels = [];
  assert.equal(evaluateBudgetRaiseApproval(input).code, 'missing-label');
  input.pullRequest.labels = [{ name: 'ci-budget-raise' }];
  input.reviews = [];
  assert.equal(
    evaluateBudgetRaiseApproval(input).code,
    'owner-approval-required',
  );
});

test('G1 no-raise delta passes and a missing delta fails closed', () => {
  assert.equal(evaluateBudgetRaiseApproval({ raises: [] }).code, 'no-raise');
  assert.equal(evaluateBudgetRaiseApproval({}).allowed, false);
});

test('nonowner, bot, self, stale and malformed approvals cannot authorize a raise', () => {
  const cases = [
    { reviews: [{ ...review, user: { ...owner, id: 9 } }] },
    { reviews: [{ ...review, user: { ...owner, type: 'Bot' } }] },
    { repositoryOwner: { ...owner, type: 'Organization' } },
    { repositoryOwner: null },
    { reviews: [{ ...review, commit_id: 'b'.repeat(40) }] },
    { reviews: [{ ...review, submitted_at: null }] },
    { reviews: [{ ...review, id: null }] },
    { reviews: null },
  ];
  for (const change of cases) {
    assert.equal(
      evaluateBudgetRaiseApproval({ ...context(), ...change }).allowed,
      false,
      JSON.stringify(change),
    );
  }
  const self = context();
  self.pullRequest.user = owner;
  assert.equal(evaluateBudgetRaiseApproval(self).code, 'self-approval');
});

test('latest owner review wins even when API pages arrive in reverse order', () => {
  for (const state of [
    'CHANGES_REQUESTED',
    'DISMISSED',
    'COMMENTED',
    'PENDING',
  ]) {
    const input = context();
    input.reviews = [{ ...review, id: 101, state }, review];
    assert.equal(evaluateBudgetRaiseApproval(input).allowed, false, state);
  }
  const input = context();
  input.reviews = [{ ...review, id: 101, commit_id: 'b'.repeat(40) }, review];
  assert.equal(evaluateBudgetRaiseApproval(input).code, 'stale-approval');
});

test('a newer owner approval can authorize the current head after an older rejection', () => {
  const input = context();
  input.reviews = [{ ...review, id: 99, state: 'CHANGES_REQUESTED' }, review];
  assert.equal(evaluateBudgetRaiseApproval(input).allowed, true);
});

// Owner-authored raises: a committed record of owner rulings (PARITY-PLAN §186.2).
const ruling = {
  section: 'PARITY-PLAN §185',
  quote: 'Raise the E2E timeout to 16 minutes for PR-O.',
};
const entry = (change = {}) => ({
  pr: 3418,
  key: 'timeouts.e2e.minutes',
  from: 15,
  to: 16,
  ruling,
  ...change,
});
const recordOf = (...approvals) => ({
  schema: 'mekstation/ci-budget-raise-approvals/v1',
  approvals,
});
const ownerContext = () => ({
  raises: [{ id: 'timeouts.e2e.minutes', before: 15, after: 16 }],
  repositoryOwner: owner,
  pullRequest: {
    number: 3418,
    user: { id: 42, login: 'live-owner', type: 'User' },
    head: { sha: head },
    labels: [{ name: 'ci-budget-raise' }],
  },
  reviews: [],
  approvalRecord: recordOf(entry()),
});

test('an owner-authored raise passes with the label and a matching base record entry', () => {
  const result = evaluateBudgetRaiseApproval(ownerContext());
  assert.equal(result.allowed, true, result.message);
  assert.equal(result.code, 'owner-ruling-record');
  assert.match(result.message, /PARITY-PLAN §185/);
  assert.match(result.message, /timeouts\.e2e\.minutes/);
});

test('an owner-authored raise with no record at the base keeps the self-approval refusal', () => {
  const input = ownerContext();
  input.approvalRecord = null;
  assert.equal(evaluateBudgetRaiseApproval(input).code, 'self-approval');
  delete input.approvalRecord;
  assert.equal(evaluateBudgetRaiseApproval(input).code, 'self-approval');
  input.approvalRecord = recordOf();
  assert.equal(
    evaluateBudgetRaiseApproval(input).code,
    'missing-approval-record',
  );
});

test('every raise needs its own entry with the same pr, key, from and to', () => {
  const cases = [
    [entry({ to: 17 }), 'approval-record-mismatch'],
    [entry({ from: 14 }), 'approval-record-mismatch'],
    [entry({ pr: 3399 }), 'missing-approval-record'],
    [
      entry({ key: 'timeouts.static-checks.minutes' }),
      'missing-approval-record',
    ],
  ];
  for (const [changed, code] of cases) {
    const input = ownerContext();
    input.approvalRecord = recordOf(changed);
    const result = evaluateBudgetRaiseApproval(input);
    assert.equal(result.allowed, false, JSON.stringify(changed));
    assert.equal(result.code, code, JSON.stringify(changed));
    assert.match(result.message, /timeouts\.e2e\.minutes/);
  }
  const two = ownerContext();
  two.raises.push({
    id: 'timeouts.static-checks.minutes',
    before: 13,
    after: 14,
  });
  const result = evaluateBudgetRaiseApproval(two);
  assert.equal(result.code, 'missing-approval-record');
  assert.match(result.message, /timeouts\.static-checks\.minutes/);
  two.approvalRecord.approvals.push(
    entry({ key: 'timeouts.static-checks.minutes', from: 13, to: 14 }),
  );
  assert.equal(evaluateBudgetRaiseApproval(two).allowed, true);
});

test('a malformed record fails closed', () => {
  const malformed = [
    { ...recordOf(entry()), schema: 'mekstation/ci-budget-raise-approvals/v0' },
    recordOf(entry({ ruling: { ...ruling, section: '§185' } })),
    recordOf(entry({ ruling: { ...ruling, section: 'PARITY-PLAN §185 ' } })),
    recordOf(entry({ ruling: { ...ruling, quote: '' } })),
    recordOf(entry({ ruling: { ...ruling, quote: '   ' } })),
    recordOf(entry({ ruling: { section: ruling.section } })),
    recordOf(entry({ pr: '3418' })),
    recordOf(entry({ pr: 0 })),
    recordOf(entry({ key: '' })),
    recordOf(entry({ to: '94' })),
    recordOf(entry({ extra: true })),
    recordOf(entry(), entry()),
    { ...recordOf(entry()), extra: true },
    { schema: 'mekstation/ci-budget-raise-approvals/v1' },
    [],
    'not-a-record',
  ];
  for (const approvalRecord of malformed) {
    const result = evaluateBudgetRaiseApproval({
      ...ownerContext(),
      approvalRecord,
    });
    assert.equal(
      result.code,
      'invalid-approval-record',
      JSON.stringify(approvalRecord),
    );
  }
});

test('the record path still requires the ci-budget-raise label', () => {
  const input = ownerContext();
  input.pullRequest.labels = [];
  assert.equal(evaluateBudgetRaiseApproval(input).code, 'missing-label');
});

test('a record never replaces owner review for a non-owner author', () => {
  const input = context();
  input.approvalRecord = recordOf(entry());
  input.raises = [{ id: 'timeouts.e2e.minutes', before: 15, after: 16 }];
  input.pullRequest.number = 3418;
  input.reviews = [];
  assert.equal(
    evaluateBudgetRaiseApproval(input).code,
    'owner-approval-required',
  );
});

test('validateApprovalRecord accepts the committed record', async () => {
  const { readFileSync } = await import('node:fs');
  const { validateApprovalRecord, BUDGET_RAISE_RECORD_PATH } =
    await import('./garden-approval.mjs');
  assert.equal(
    BUDGET_RAISE_RECORD_PATH,
    'config/ci/approved-budget-raises.json',
  );
  const record = JSON.parse(
    readFileSync(new URL(`../../${BUDGET_RAISE_RECORD_PATH}`, import.meta.url)),
  );
  assert.equal(validateApprovalRecord(record), null);
  assert.deepEqual(
    record.approvals.map(({ pr, key, from, to, ruling: { section } }) => [
      pr,
      key,
      from,
      to,
      section,
    ]),
    [
      [3418, 'limits.repoWideKeys', 93, 94, 'PARITY-PLAN §185'],
      [3496, 'timeouts.web-build.minutes', null, 4, 'D-prb-producer'],
      [3502, 'timeouts.build-test-mac-retry.minutes', null, 4, 'D-macretry'],
    ],
  );
});

// PARITY-PLAN §193.2: count budgets are report-only; raising one needs no approval.
const countRaises = () => [
  { id: 'limits.repoWideKeys', before: 93, after: 96 },
  { id: 'limits.unkeyableTests', before: 57, after: 58 },
  { id: 'limits.typicalPrJobs', before: 10, after: 11 },
  { id: 'targets.repoWideKeys', before: 80, after: 81 },
  { id: 'dependencies.root.lockEntries', before: 1194, after: 1200 },
  { id: 'dependencies.desktop.directDependencies', before: 15, after: 16 },
  { id: 'reporting.jobMinutes', before: 53, after: 60 },
];

test('a count-only raise passes as count-report-only and reports each delta', () => {
  for (const author of ['contributor', 'owner']) {
    const input = author === 'owner' ? ownerContext() : context();
    input.raises = countRaises();
    // No label, no review and no record are needed for counts.
    input.pullRequest.labels = [];
    input.reviews = [];
    input.approvalRecord = null;
    const result = evaluateBudgetRaiseApproval(input);
    assert.equal(result.allowed, true, author);
    assert.equal(result.code, 'count-report-only', author);
    for (const fragment of [
      'limits.repoWideKeys 93->96 (+3)',
      'limits.unkeyableTests 57->58 (+1)',
      'limits.typicalPrJobs 10->11 (+1)',
      'targets.repoWideKeys 80->81 (+1)',
      'dependencies.root.lockEntries 1194->1200 (+6)',
      'dependencies.desktop.directDependencies 15->16 (+1)',
      'reporting.jobMinutes 53->60 (+7)',
    ])
      assert.ok(result.message.includes(fragment), `${author}: ${fragment}`);
  }
});

test('a timeout raise keeps the label and owner-approval rules', () => {
  const input = context();
  input.raises = [{ id: 'timeouts.e2e.minutes', before: 15, after: 16 }];
  input.pullRequest.labels = [];
  assert.equal(evaluateBudgetRaiseApproval(input).code, 'missing-label');
  input.pullRequest.labels = [{ name: 'ci-budget-raise' }];
  input.reviews = [];
  assert.equal(
    evaluateBudgetRaiseApproval(input).code,
    'owner-approval-required',
  );
  const self = ownerContext();
  self.approvalRecord = null;
  assert.equal(evaluateBudgetRaiseApproval(self).code, 'self-approval');
});

test('a mixed raise needs approval for its non-count keys only, and still reports count deltas', () => {
  const unapproved = context();
  unapproved.raises = [
    ...countRaises(),
    { id: 'timeouts.e2e.minutes', before: 15, after: 16 },
  ];
  unapproved.reviews = [];
  assert.equal(
    evaluateBudgetRaiseApproval(unapproved).code,
    'owner-approval-required',
  );
  // The record needs an entry for the timeout only, not for the counts.
  const owned = ownerContext();
  owned.raises = [
    ...countRaises(),
    { id: 'timeouts.e2e.minutes', before: 15, after: 16 },
  ];
  const result = evaluateBudgetRaiseApproval(owned);
  assert.equal(result.allowed, true, result.message);
  assert.equal(result.code, 'owner-ruling-record');
  assert.match(result.message, /timeouts\.e2e\.minutes 15->16/);
  assert.match(
    result.message,
    /Report-only counts: limits\.repoWideKeys 93->96 \(\+3\)/,
  );
  // A profile drop or an unknown key is never a count.
  for (const id of ['profiles.docs', 'limits.somethingElse', 'from-g1']) {
    const input = context();
    input.raises = [{ id, before: 1, after: 2 }];
    input.pullRequest.labels = [];
    assert.equal(evaluateBudgetRaiseApproval(input).code, 'missing-label', id);
  }
});

// New budget keys (before: null, after: positive number) can be approved with
// from: null in the base record; real raises and removals stay fail-closed.
const newBudgetEntry = (change = {}) => ({
  pr: 3490,
  key: 'timeouts.web-build.minutes',
  from: null,
  to: 4,
  ruling: {
    section: 'D-prb-producer',
    quote: 'Add desktop-gated web-build producer with a 4-minute timeout.',
  },
  ...change,
});
const newBudgetContext = () => ({
  raises: [{ id: 'timeouts.web-build.minutes', before: null, after: 4 }],
  repositoryOwner: owner,
  pullRequest: {
    number: 3490,
    user: { id: 42, login: 'live-owner', type: 'User' },
    head: { sha: head },
    labels: [{ name: 'ci-budget-raise' }],
  },
  reviews: [],
  approvalRecord: recordOf(newBudgetEntry()),
});

test('a new budget key (before: null) passes with a matching from: null base record and D- decision ruling', () => {
  const result = evaluateBudgetRaiseApproval(newBudgetContext());
  assert.equal(result.allowed, true, result.message);
  assert.equal(result.code, 'owner-ruling-record');
  assert.match(result.message, /D-prb-producer/);
  assert.match(
    result.message,
    /timeouts\.web-build\.minutes null->4 \(new budget\)/,
  );

  // Also passes with a PARITY-PLAN §N ruling section and real budgetRaises output.
  // The base must not have the key yet, even once the producer job lands.
  const base = loadBudgets();
  delete base.timeouts['web-build'];
  const next = structuredClone(base);
  next.timeouts['web-build'] = {
    minutes: 4,
    medianSeconds: 96,
    samples: [{ runId: 1, job: 'Web Build', seconds: 96 }],
  };
  const raises = budgetRaises(base, next);
  assert.deepEqual(raises, [
    { id: 'timeouts.web-build.minutes', before: null, after: 4 },
  ]);
  const fromG1 = evaluateBudgetRaiseApproval({
    ...newBudgetContext(),
    raises,
    approvalRecord: recordOf(newBudgetEntry({ ruling })),
  });
  assert.equal(fromG1.allowed, true, fromG1.message);
  assert.equal(fromG1.code, 'owner-ruling-record');
});

test('from: null never approves a real raise, and a numeric from never approves a new budget', () => {
  // Real raise cannot match a from: null entry (even if before is 0 or matches to).
  for (const before of [0, 3, 15]) {
    const input = newBudgetContext();
    input.raises = [{ id: 'timeouts.web-build.minutes', before, after: 4 }];
    const result = evaluateBudgetRaiseApproval(input);
    assert.equal(result.allowed, false, `before=${before}`);
    assert.equal(result.code, 'approval-record-mismatch', `before=${before}`);
  }
  // Numeric from (including 0) cannot match a before: null new budget.
  for (const from of [0, 1, 4]) {
    const input = newBudgetContext();
    input.approvalRecord = recordOf(newBudgetEntry({ from }));
    const result = evaluateBudgetRaiseApproval(input);
    assert.equal(result.allowed, false, `from=${from}`);
    assert.equal(result.code, 'approval-record-mismatch', `from=${from}`);
  }
  // Mismatched `to` on a new budget still fails closed.
  const higher = newBudgetContext();
  higher.raises = [
    { id: 'timeouts.web-build.minutes', before: null, after: 5 },
  ];
  assert.equal(
    evaluateBudgetRaiseApproval(higher).code,
    'approval-record-mismatch',
  );
  // Malformed raise with missing `before` (undefined) cannot match `from: null`.
  const undefBefore = newBudgetContext();
  undefBefore.raises = [{ id: 'timeouts.web-build.minutes', after: 4 }];
  assert.equal(
    evaluateBudgetRaiseApproval(undefBefore).code,
    'approval-record-mismatch',
  );
});

test('removed keys (to: null), non-positive new budgets, and malformed from/ruling fields fail closed', () => {
  const malformed = [
    recordOf(newBudgetEntry({ to: null })),
    recordOf(entry({ to: null })),
    recordOf(newBudgetEntry({ to: 0 })),
    recordOf(newBudgetEntry({ to: -1 })),
    recordOf(newBudgetEntry({ from: undefined })),
    recordOf(newBudgetEntry({ from: 'null' })),
    recordOf(newBudgetEntry({ from: NaN })),
    recordOf(newBudgetEntry({ from: Infinity })),
    recordOf(newBudgetEntry({ from: false })),
    recordOf(newBudgetEntry({ from: {} })),
    recordOf(newBudgetEntry({ ruling: { ...ruling, section: 'D-' } })),
    recordOf(newBudgetEntry({ ruling: { ...ruling, section: 'D-foo-' } })),
    recordOf(newBudgetEntry({ ruling: { ...ruling, section: 'D-FOO' } })),
    recordOf(newBudgetEntry({ ruling: { ...ruling, section: 'D-foo bar' } })),
    recordOf(newBudgetEntry({ ruling: { ...ruling, section: 'D-foo_bar' } })),
    recordOf(
      newBudgetEntry({ ruling: { ...ruling, section: 'prb-producer' } }),
    ),
  ];
  for (const approvalRecord of malformed) {
    assert.notEqual(
      validateApprovalRecord(approvalRecord),
      null,
      JSON.stringify(approvalRecord),
    );
    const result = evaluateBudgetRaiseApproval({
      ...newBudgetContext(),
      approvalRecord,
    });
    assert.equal(result.allowed, false, JSON.stringify(approvalRecord));
    assert.equal(
      result.code,
      'invalid-approval-record',
      JSON.stringify(approvalRecord),
    );
  }
  // A dropped typical profile (after: null) cannot match a numeric `to`.
  const dropped = newBudgetContext();
  dropped.raises = [{ id: 'profiles.docs', before: 1, after: null }];
  dropped.approvalRecord = recordOf(
    newBudgetEntry({ key: 'profiles.docs', from: 1, to: 1 }),
  );
  assert.equal(
    evaluateBudgetRaiseApproval(dropped).code,
    'approval-record-mismatch',
  );
});

test('a new budget key still requires ci-budget-raise, exact mixed entries, and owner review for non-owners', () => {
  const unlabelled = newBudgetContext();
  unlabelled.pullRequest.labels = [];
  assert.equal(evaluateBudgetRaiseApproval(unlabelled).code, 'missing-label');

  // Mixed PR: new budget + real raise. Both exact entries are required.
  const mixed = newBudgetContext();
  mixed.raises.push({ id: 'timeouts.e2e.minutes', before: 15, after: 16 });
  assert.equal(
    evaluateBudgetRaiseApproval(mixed).code,
    'missing-approval-record',
  );
  mixed.approvalRecord.approvals.push(
    newBudgetEntry({ key: 'timeouts.e2e.minutes', from: null, to: 16 }),
  );
  assert.equal(
    evaluateBudgetRaiseApproval(mixed).code,
    'approval-record-mismatch',
  );
  mixed.approvalRecord.approvals[1] = entry({ pr: 3490 });
  const mixedOk = evaluateBudgetRaiseApproval(mixed);
  assert.equal(mixedOk.allowed, true, mixedOk.message);
  assert.equal(mixedOk.code, 'owner-ruling-record');

  // Non-owner author cannot use the record path for a new budget.
  const contrib = context();
  contrib.pullRequest.number = 3490;
  contrib.raises = [
    { id: 'timeouts.web-build.minutes', before: null, after: 4 },
  ];
  contrib.approvalRecord = recordOf(newBudgetEntry());
  contrib.reviews = [];
  assert.equal(
    evaluateBudgetRaiseApproval(contrib).code,
    'owner-approval-required',
  );
});
