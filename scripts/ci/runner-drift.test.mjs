import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import {
  CAMP01_GIT_VERSIONS,
  resolveVerifiedGit,
} from '../qc/camp01-git-trust.mjs';
import { expandJob } from './budget-workflow.mjs';
import {
  annotationLines,
  assessReports,
  CLEAN_TITLE,
  collectFacts,
  compareRunnerFacts,
  DRIFT_TITLE,
  loadExpected,
  planIssue,
  report,
} from './runner-drift.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const workflow = (file) =>
  parse(fs.readFileSync(path.join(root, '.github/workflows', file), 'utf8'));
const expected = loadExpected();
const windowsFacts = {
  imageOS: 'win25-vs2026',
  imageVersion: '20261129.326.1',
  git: CAMP01_GIT_VERSIONS.at(-1),
};
const compare = (label, facts) =>
  compareRunnerFacts({
    label,
    expected,
    facts,
    gitAllowList: CAMP01_GIT_VERSIONS,
  });

test('a runner that matches its expectation has no drift', () => {
  assert.deepEqual(compare('windows-latest', windowsFacts), []);
  assert.deepEqual(
    compare('macos-15', { imageOS: 'macos15', git: '2.56.1' }),
    [],
  );
});

test('a Git build outside the CAMP-01 allow-list is drift, and CAMP-01 still refuses it', async () => {
  const unknown = '2.57.0.windows.1';
  assert.deepEqual(
    compare('windows-latest', { ...windowsFacts, git: unknown }),
    [
      `Git ${unknown} is not in CAMP01_GIT_VERSIONS (scripts/qc/camp01-git-trust.mjs); CAMP-01 fails closed on it`,
    ],
  );
  // The sentinel only names the drift: CAMP-01's own check must keep failing.
  await assert.rejects(
    resolveVerifiedGit(
      { cwd: root },
      {
        resolveExecutable: () => process.execPath,
        spawn: () => ({
          status: 0,
          stdout: `git version ${unknown}\n`,
          stderr: '',
        }),
      },
    ),
    /CAMP01_GIT_INVALID: Git version drift; got 2\.57\.0\.windows\.1/,
  );
});

test('an image change is drift', () => {
  assert.deepEqual(compare('ubuntu-latest', { imageOS: 'ubuntu28' }), [
    'ImageOS ubuntu28, expected ubuntu26',
  ]);
});

test('missing facts and unknown labels fail closed as drift', () => {
  assert.deepEqual(compare('windows-latest', { imageOS: null, git: null }), [
    'ImageOS missing, expected win25-vs2026',
    'Git missing is not in CAMP01_GIT_VERSIONS (scripts/qc/camp01-git-trust.mjs); CAMP-01 fails closed on it',
  ]);
  assert.deepEqual(compare('windows-2022', windowsFacts), [
    'no expectation for runner label windows-2022 in config/ci/runner-drift.json',
  ]);
  const facts = collectFacts({}, () => {
    throw new Error('git not found');
  });
  assert.equal(facts.git, null);
  assert.equal(facts.imageOS, null);
});

test('one leg leaves a clean notice or one warning per drift line, escaped', () => {
  assert.deepEqual(
    annotationLines(
      'macos-15',
      { imageOS: 'macos15', imageVersion: '1', git: '2.56.1' },
      [],
    ),
    [`::notice title=${CLEAN_TITLE}::[macos-15] macos15 1, Git 2.56.1`],
  );
  assert.deepEqual(
    annotationLines('windows-latest', windowsFacts, ['a', '50%\nb']),
    [
      `::warning title=${DRIFT_TITLE}::[windows-latest] a`,
      `::warning title=${DRIFT_TITLE}::[windows-latest] 50%25%0Ab`,
    ],
  );
});

const note = (label, text = 'ok') => ({
  title: CLEAN_TITLE,
  message: `[${label}] ${text}`,
});
const warn = (label, text) => ({
  title: DRIFT_TITLE,
  message: `[${label}] ${text}`,
});
const labels = ['ubuntu-latest', 'windows-latest', 'macos-15'];

test('each label is judged by its newest report; a silent label is a problem', () => {
  const runs = [
    {
      url: 'r2',
      annotations: [note('ubuntu-latest'), warn('windows-latest', 'Git x')],
    },
    {
      url: 'r1',
      annotations: [note('windows-latest'), warn('macos-15', 'ImageOS y')],
    },
  ];
  assert.deepEqual(assessReports(labels, runs), [
    '[windows-latest] Git x',
    '[macos-15] ImageOS y',
  ]);
  assert.deepEqual(
    assessReports(labels, [
      {
        url: 'r',
        annotations: [note('ubuntu-latest'), note('windows-latest')],
      },
    ]),
    [
      '[macos-15] no drift report in the last 1 completed Desktop Packs runs on main',
    ],
  );
  // Other annotations never count as a report.
  assert.equal(
    assessReports(
      ['macos-15'],
      [
        {
          url: 'r',
          annotations: [{ title: 'other', message: '[macos-15] x' }],
        },
      ],
    ).length,
    1,
  );
});

test('the issue opens once, notifies only on a changed set, and closes when clean', () => {
  const create = planIssue({
    problems: ['[a] x'],
    openIssue: undefined,
    evidenceUrl: 'u1',
  });
  assert.equal(create.action, 'create');
  assert.match(create.body, /^- \[a\] x$/m);
  assert.deepEqual(
    planIssue({
      problems: ['[a] x'],
      openIssue: { number: 7, body: create.body },
      evidenceUrl: 'u2',
    }),
    { action: 'none' },
  );
  const update = planIssue({
    problems: ['[a] x', '[b] y'],
    openIssue: { number: 7, body: create.body },
    evidenceUrl: 'u2',
  });
  assert.equal(update.action, 'update');
  assert.equal(update.number, 7);
  assert.deepEqual(
    planIssue({ problems: [], openIssue: { number: 7, body: create.body } }),
    { action: 'close', number: 7 },
  );
  assert.deepEqual(planIssue({ problems: [], openIssue: undefined }), {
    action: 'none',
  });
});

test('report reads newest runs until every label has reported, then files the issue', async () => {
  const calls = [];
  const responses = {
    'repos/o/r/actions/workflows/desktop-packs.yml/runs?branch=main&status=completed&per_page=5':
      {
        workflow_runs: [
          { id: 2, html_url: 'run2' },
          { id: 1, html_url: 'run1' },
          { id: 0, html_url: 'run0' },
        ],
      },
    'repos/o/r/actions/runs/2/jobs?per_page=100': { jobs: [{ id: 21 }] },
    'repos/o/r/actions/runs/1/jobs?per_page=100': {
      jobs: [{ id: 11 }, { id: 12 }],
    },
    'repos/o/r/check-runs/21/annotations?per_page=100': [
      warn('windows-latest', 'Git 2.57.0.windows.1 drift'),
    ],
    'repos/o/r/check-runs/11/annotations?per_page=100': [note('ubuntu-latest')],
    'repos/o/r/check-runs/12/annotations?per_page=100': [
      note('macos-15'),
      note('windows-latest'),
    ],
  };
  const gh = (args) => {
    calls.push(args);
    if (args[0] === 'api') {
      assert.ok(args[1] in responses, `unexpected ${args[1]}`);
      return JSON.stringify(responses[args[1]]);
    }
    if (args[0] === 'issue' && args[1] === 'list') return '[]';
    return '';
  };
  const plan = await report({ repo: 'o/r' }, { gh, log: () => {} });
  assert.equal(plan.action, 'create');
  assert.ok(
    !calls.some((args) => args[1]?.includes('runs/0/')),
    'stops once every label reported',
  );
  const created = calls.find(
    (args) => args[0] === 'issue' && args[1] === 'create',
  );
  assert.ok(created.includes('Runner image drift'));
  assert.match(
    created.at(-1),
    /^- \[windows-latest\] Git 2\.57\.0\.windows\.1 drift$/m,
  );
  assert.match(created.at(-1), /Latest evidence: run2/);
});

test('the expectation file names exactly the Desktop Packs labels, and each step passes its own runs-on', () => {
  const packs = workflow('desktop-packs.yml');
  const seen = [];
  for (const [id, job] of Object.entries(packs.jobs)) {
    const step = job.steps.find(
      (s) => s.name === 'Check runner toolchain drift',
    );
    assert.ok(step, `${id} has the drift step`);
    for (const row of expandJob(id, job)) {
      const label = row.matrix.os ?? job['runs-on'];
      const command = step.run.replace('${{ matrix.os }}', row.matrix.os ?? '');
      assert.match(
        command,
        new RegExp(`check --label "?${label}"?$`),
        `${id}/${label}`,
      );
      seen.push(label);
    }
  }
  assert.deepEqual(seen.sort(), Object.keys(expected).sort());
});

test('the guard runs the report only off pull requests and never fails on it', () => {
  const steps = workflow('lint-and-test-guard.yml').jobs.guard.steps;
  const step = steps.find((s) => s.run?.includes('runner-drift.mjs report'));
  assert.equal(
    step.if,
    "${{ !cancelled() && github.event.workflow_run.event != 'pull_request' }}",
  );
  assert.equal(step['continue-on-error'], true);
  assert.equal(steps.at(-1), step);
});
