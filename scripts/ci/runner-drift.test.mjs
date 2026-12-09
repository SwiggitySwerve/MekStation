import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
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
  CLEAN_TITLE,
  collectFacts,
  compareRunnerFacts,
  DRIFT_TITLE,
  findOpenIssue,
  issueTitle,
  loadExpected,
  planIssue,
  readDrift,
  resultFile,
  upkeepIssue,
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
  assert.deepEqual(compare('constructor', windowsFacts), [
    'no expectation for runner label constructor in config/ci/runner-drift.json',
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

const labels = Object.keys(expected);
const BOT_USER = { login: 'github-actions[bot]', type: 'Bot' };
const botIssue = (number, label, body = '- old') => ({
  number,
  title: issueTitle(label),
  body,
  user: BOT_USER,
});
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'runner-drift-'));
const writeResult = (dir, label, drift) =>
  fs.writeFileSync(
    resultFile(label, dir),
    JSON.stringify({ label, facts: {}, drift }),
  );

test('a leg reads its own check result; a missing or foreign one fails closed', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  writeResult(dir, 'macos-15', ['ImageOS macos16, expected macos15']);
  assert.deepEqual(readDrift('macos-15', dir), [
    'ImageOS macos16, expected macos15',
  ]);
  const unverified = [
    "the check step left no drift result for windows-latest, so this leg's runner is unverified",
  ];
  assert.deepEqual(readDrift('windows-latest', ''), unverified);
  assert.deepEqual(readDrift('windows-latest', dir), unverified);
  fs.writeFileSync(resultFile('windows-latest', dir), 'not json');
  assert.deepEqual(readDrift('windows-latest', dir), unverified);
  fs.writeFileSync(
    resultFile('windows-latest', dir),
    JSON.stringify({ label: 'macos-15', drift: [] }),
  );
  assert.deepEqual(readDrift('windows-latest', dir), unverified);
});

test('dedupe: the oldest open bot issue with the exact title, ignoring humans, PRs and other legs', () => {
  const issues = [
    {
      number: 1,
      title: issueTitle('windows-latest'),
      user: { login: 'external-user', type: 'User' },
    },
    {
      number: 2,
      title: issueTitle('windows-latest'),
      user: BOT_USER,
      pull_request: { url: 'https://api.github.com/repos/o/r/pulls/2' },
    },
    botIssue(9, 'windows-latest'),
    botIssue(4, 'windows-latest'),
    botIssue(11, 'windows-latest'),
    botIssue(3, 'macos-15'),
    {
      number: 5,
      title: `${issueTitle('windows-latest')} (old)`,
      user: BOT_USER,
    },
  ];
  assert.equal(findOpenIssue(issues, 'windows-latest').number, 4);
  assert.equal(findOpenIssue(issues, 'macos-15').number, 3);
  assert.equal(findOpenIssue(issues, 'ubuntu-latest'), undefined);
});

test('the issue opens once, notifies only on a changed set, and closes when clean', () => {
  const label = 'windows-latest';
  const create = planIssue({
    label,
    problems: ['x'],
    openIssue: undefined,
    evidenceUrl: 'u1',
  });
  assert.equal(create.action, 'create');
  assert.match(create.body, /^- x$/m);
  assert.match(create.body, /`windows-latest` leg/);
  assert.deepEqual(
    planIssue({
      label,
      problems: ['x'],
      openIssue: { number: 7, body: create.body },
      evidenceUrl: 'u2',
    }),
    { action: 'none', number: 7 },
  );
  // A body edited in the web UI comes back with CRLF; that is no change.
  assert.equal(
    planIssue({
      label,
      problems: ['x'],
      openIssue: { number: 7, body: create.body.replace(/\n/g, '\r\n') },
      evidenceUrl: 'u2',
    }).action,
    'none',
  );
  // Multi-line drift entries collapse to one line so they round-trip cleanly.
  const multi = planIssue({
    label,
    problems: ['sentinel could not compare:\nline two'],
    openIssue: undefined,
    evidenceUrl: 'u1',
  });
  assert.equal(multi.action, 'create');
  assert.equal(
    planIssue({
      label,
      problems: ['sentinel could not compare:\nline two'],
      openIssue: { number: 8, body: multi.body },
      evidenceUrl: 'u2',
    }).action,
    'none',
  );
  const update = planIssue({
    label,
    problems: ['x', 'y'],
    openIssue: { number: 7, body: create.body },
    evidenceUrl: 'u2',
  });
  assert.equal(update.action, 'update');
  assert.equal(update.number, 7);
  assert.deepEqual(
    planIssue({ label, problems: [], openIssue: { number: 7 } }),
    { action: 'close', number: 7 },
  );
  assert.deepEqual(planIssue({ label, problems: [], openIssue: undefined }), {
    action: 'none',
  });
});

/** Runs the issue half against a fake gh holding the given open issues. */
function runIssue({ label, drift, open = [], event = 'push', ref, gh }) {
  const dir = tempDir();
  try {
    if (drift) writeResult(dir, label, drift);
    const calls = [];
    const logs = [];
    const plan = upkeepIssue(
      { label },
      {
        env: {
          GITHUB_EVENT_NAME: event,
          GITHUB_REF: ref ?? 'refs/heads/main',
          GITHUB_REPOSITORY: 'o/r',
          GITHUB_SERVER_URL: 'https://github.com',
          GITHUB_RUN_ID: '42',
          RUNNER_TEMP: dir,
        },
        gh:
          gh ??
          ((args) => {
            calls.push(args);
            return args[0] === 'api' ? JSON.stringify(open) : '';
          }),
        log: (line) => logs.push(line),
      },
    );
    return { plan, calls, logs, writes: calls.filter((a) => a[0] !== 'api') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('pull requests and non-main refs never touch issues', () => {
  for (const [event, ref] of [
    ['pull_request', 'refs/pull/1/merge'],
    ['pull_request_target', 'refs/heads/main'],
    ['push', 'refs/heads/feature'],
    ['workflow_dispatch', 'refs/heads/feature'],
  ]) {
    const { plan, calls } = runIssue({
      label: 'windows-latest',
      drift: ['x'],
      event,
      ref,
    });
    assert.deepEqual(plan, { action: 'skip' }, `${event} ${ref}`);
    assert.deepEqual(calls, [], `${event} ${ref}`);
  }
});

test('drift on a trusted event opens this leg’s issue, or updates it only when the set changes', () => {
  for (const event of ['push', 'schedule', 'workflow_dispatch']) {
    const { plan, writes } = runIssue({
      label: 'windows-latest',
      drift: ['Git 2.57.0.windows.1 is not in CAMP01_GIT_VERSIONS'],
      open: [[botIssue(3, 'macos-15', '- other')]],
      event,
    });
    assert.equal(plan.action, 'create', event);
    assert.equal(writes.length, 1);
    const [create] = writes;
    assert.deepEqual(create.slice(0, 6), [
      'issue',
      'create',
      '--repo',
      'o/r',
      '--title',
      'Runner image drift: windows-latest',
    ]);
    assert.match(
      create.at(-1),
      /^- Git 2\.57\.0\.windows\.1 is not in CAMP01_GIT_VERSIONS$/m,
    );
    assert.match(
      create.at(-1),
      /Latest evidence: https:\/\/github\.com\/o\/r\/actions\/runs\/42/,
    );
  }
  const same = runIssue({
    label: 'macos-15',
    drift: ['a'],
    open: [[botIssue(5, 'macos-15', '- a')]],
  });
  assert.equal(same.plan.action, 'none');
  assert.deepEqual(same.writes, []);
  const changed = runIssue({
    label: 'macos-15',
    drift: ['a', 'b'],
    open: [[botIssue(5, 'macos-15', '- a')]],
  });
  assert.equal(changed.plan.action, 'update');
  assert.deepEqual(
    changed.writes.map((args) => args.slice(0, 3)),
    [
      ['issue', 'edit', '5'],
      ['issue', 'comment', '5'],
    ],
  );
});

test('a duplicate title is never opened twice: the oldest open bot issue across pages is updated', () => {
  const { plan, writes } = runIssue({
    label: 'ubuntu-latest',
    drift: ['new'],
    open: [
      [
        {
          number: 2,
          title: issueTitle('ubuntu-latest'),
          body: '- new',
          user: { login: 'attacker', type: 'User' },
        },
        botIssue(12, 'ubuntu-latest', '- old'),
      ],
      [
        botIssue(8, 'ubuntu-latest', '- old'),
        botIssue(15, 'ubuntu-latest', '- old'),
      ],
    ],
  });
  assert.equal(plan.action, 'update');
  assert.ok(writes.every((args) => args[1] !== 'create'));
  assert.equal(writes[0][2], '8');
});

test('a clean leg closes its own open issue and leaves other legs alone', () => {
  const { plan, writes } = runIssue({
    label: 'windows-latest',
    drift: [],
    open: [
      [botIssue(2, 'macos-15', '- x'), botIssue(6, 'windows-latest', '- x')],
    ],
  });
  assert.deepEqual(plan, { action: 'close', number: 6 });
  assert.deepEqual(writes.length, 1);
  assert.deepEqual(writes[0].slice(0, 3), ['issue', 'close', '6']);
  assert.match(writes[0].at(-1), /windows-latest leg reports clean/);
  const quiet = runIssue({ label: 'windows-latest', drift: [] });
  assert.equal(quiet.plan.action, 'none');
  assert.deepEqual(quiet.writes, []);
});

test('fail closed: a leg with no check result opens its issue', () => {
  const { plan, writes } = runIssue({ label: 'macos-15' });
  assert.equal(plan.action, 'create');
  assert.match(writes[0].at(-1), /left no drift result for macos-15/);
});

test('the issue step never throws: gh errors become one warning', () => {
  const { plan, logs } = runIssue({
    label: 'windows-latest',
    drift: ['x'],
    gh: () => {
      throw new Error('HTTP 502');
    },
  });
  assert.equal(plan.action, 'error');
  assert.deepEqual(logs, [
    '::warning title=Runner drift issue::[windows-latest] could not keep the drift issue: HTTP 502',
  ]);
});

const packs = workflow('desktop-packs.yml');
const TRUSTED_IF =
  '${{ contains(fromJSON(\'["push","schedule","workflow_dispatch"]\'), github.event_name) && github.ref == \'refs/heads/main\' }}';

test('each Desktop Packs leg checks, then keeps its own issue on trusted main events only', () => {
  const seen = [];
  for (const [id, job] of Object.entries(packs.jobs)) {
    const checkout = job.steps.find((s) =>
      String(s.uses ?? '').startsWith('actions/checkout@'),
    );
    assert.ok(checkout, `${id} checks out the repo`);
    assert.equal(
      checkout.with?.['persist-credentials'],
      false,
      `${id} checkout must not persist issues:write credentials`,
    );
    const names = job.steps.map((s) => s.name);
    const at = names.indexOf('Check runner toolchain drift');
    assert.ok(at >= 0, `${id} has the drift check`);
    assert.equal(names[at + 1], 'Track runner drift issue', id);
    const [check, issue] = [job.steps[at], job.steps[at + 1]];
    assert.equal(check['continue-on-error'], true, id);
    assert.equal(issue.if, TRUSTED_IF, id);
    assert.equal(issue['continue-on-error'], true, id);
    assert.equal(issue.env.GH_TOKEN, '${{ github.token }}', id);
    // issues: write is granted per job, on top of the workflow's contents: read.
    assert.deepEqual(
      job.permissions,
      { contents: 'read', issues: 'write' },
      id,
    );
    for (const row of expandJob(id, job)) {
      const label = row.matrix.os ?? job['runs-on'];
      for (const [mode, step] of [
        ['check', check],
        ['issue', issue],
      ])
        assert.match(
          step.run.replace('${{ matrix.os }}', row.matrix.os ?? ''),
          new RegExp(`${mode} --label "?${label}"?$`),
          `${id}/${label} ${mode}`,
        );
      seen.push(label);
    }
  }
  assert.deepEqual(seen.sort(), [...labels].sort());
  assert.deepEqual(packs.permissions, { contents: 'read' });
  // Desktop Packs has no PR trigger today; the step gate holds if one is added.
  assert.ok(
    !('pull_request' in packs.on) && !('pull_request_target' in packs.on),
  );
});

test('the required Lint and Test Guard carries no drift reporting', () => {
  const guard = fs.readFileSync(
    path.join(root, '.github/workflows/lint-and-test-guard.yml'),
    'utf8',
  );
  assert.doesNotMatch(guard, /runner-drift|Runner image drift/i);
});
