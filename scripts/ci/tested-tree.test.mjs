import assert from 'node:assert/strict';
import { test } from 'node:test';

import { repeatsTestedRun, testedName } from './tested-tree.mjs';

const tree = 'a'.repeat(40);
const parent = 'b'.repeat(40);
const repo = 'owner/repo';
const push = {
  event: 'push',
  ref: 'refs/heads/main',
  before: parent,
  tree,
  parent,
  repo,
  changed: ['src/pages/settings.tsx', 'config/jest/no-jest-dom-tests.json'],
};
const passedRun = (id, event) => ({
  id,
  path: '.github/workflows/pr-checks.yml',
  event,
  status: 'completed',
  conclusion: 'success',
  html_url: `https://github.com/${repo}/actions/runs/${id}`,
});
const artifact = {
  name: testedName({ tree, parent }),
  workflow_run: { id: 1, repository_id: 7, head_repository_id: 7 },
};
const pullRun = passedRun(1, 'pull_request');
const parentRun = { ...passedRun(2, 'push'), head_sha: parent };

const packJob = (conclusion) => ({
  name: 'Simulation Checks and Linux Pack',
  conclusion,
});

/** GitHub with one recorded pull request run and a passed parent, or changes. */
const github =
  ({
    artifacts = [artifact],
    run = pullRun,
    earlier = [parentRun],
    jobs = [packJob('success')],
  } = {}) =>
  async (path) => {
    if (path.startsWith(`repos/${repo}/actions/artifacts?`)) {
      assert.ok(path.endsWith(`&name=${artifact.name}`), path);
      return { artifacts };
    }
    if (path === `repos/${repo}/actions/runs/1`) return run;
    if (path.startsWith(`repos/${repo}/actions/runs/1/jobs?`)) return { jobs };
    if (path.startsWith(`repos/${repo}/actions/workflows/pr-checks.yml/runs?`))
      return { workflow_runs: earlier };
    throw new Error(`unexpected ${path}`);
  };
const never = async () => assert.fail('asked GitHub');

test('a push repeats a complete pull request run of the same tree on the same, passed parent', async () => {
  assert.deepEqual(await repeatsTestedRun(push, github()), {
    repeat: true,
    reason: pullRun.html_url,
    run: pullRun.id,
    pack: false,
  });
  // An earlier failed main run of the parent does not matter once one passed.
  assert.equal(
    (
      await repeatsTestedRun(
        push,
        github({
          earlier: [{ ...parentRun, conclusion: 'failure' }, parentRun],
        }),
      )
    ).repeat,
    true,
  );
});

test('a repeat still packs the app when the finished run did not and the push may change it', async () => {
  const pack = async (jobs, changed = push.changed) =>
    (await repeatsTestedRun({ ...push, changed }, github({ jobs }))).pack;
  // Left out, under its own name, or not there at all.
  for (const jobs of [[packJob('skipped')], [packJob('failure')], []])
    assert.equal(await pack(jobs), true);
  assert.equal(await pack([packJob('success')]), false);
  // The file that broke main run 51877433023, and the two real repeats before.
  const authority = 'packages/server/src/lib/campaign/authority';
  const left = [packJob('skipped')];
  assert.equal(await pack(left, [`${authority}/campaignBackupFiles.ts`]), true);
  assert.equal(await pack(left, ['Dockerfile']), false);
  assert.equal(
    await pack(left, [
      'config/jest/no-jest-dom-tests.json',
      'scripts/miniatures/bodies/vindicator/index.ts',
      'src/components/__tests__/Nav.test.tsx',
      '',
    ]),
    false,
  );
});

test('only a push to main is asked about', async () => {
  for (const change of [
    { event: 'schedule' },
    { event: 'workflow_dispatch' },
    { event: 'pull_request' },
    { event: undefined },
    { ref: 'refs/heads/feature' },
  ])
    assert.equal(
      (await repeatsTestedRun({ ...push, ...change }, never)).repeat,
      false,
    );
});

test('any doubt checks everything', async () => {
  const other = 'c'.repeat(40);
  const cases = {
    'several commits': [{ ...push, before: other }, github()],
    'no record': [push, github({ artifacts: [] })],
    'record of another tree': [
      push,
      github({
        artifacts: [{ ...artifact, name: testedName({ tree: other, parent }) }],
      }),
    ],
    'record of another parent': [
      push,
      github({
        artifacts: [{ ...artifact, name: testedName({ tree, parent: other }) }],
      }),
    ],
    "a fork's record": [
      push,
      github({
        artifacts: [
          {
            ...artifact,
            workflow_run: { ...artifact.workflow_run, head_repository_id: 8 },
          },
        ],
      }),
    ],
    'failed run': [
      push,
      github({ run: { ...pullRun, conclusion: 'failure' } }),
    ],
    'cancelled run': [
      push,
      github({ run: { ...pullRun, conclusion: 'cancelled' } }),
    ],
    'run started again': [
      push,
      github({ run: { ...pullRun, status: 'in_progress', conclusion: null } }),
    ],
    'run by hand': [
      push,
      github({ run: { ...pullRun, event: 'workflow_dispatch' } }),
    ],
    'another workflow': [
      push,
      github({ run: { ...pullRun, path: '.github/workflows/other.yml' } }),
    ],
    'parent never checked': [push, github({ earlier: [] })],
    'parent failed': [
      push,
      github({ earlier: [{ ...parentRun, conclusion: 'failure' }] }),
    ],
    'parent replaced by a later push': [
      push,
      github({ earlier: [{ ...parentRun, conclusion: 'cancelled' }] }),
    ],
    'parent still running': [
      push,
      github({
        earlier: [{ ...parentRun, status: 'in_progress', conclusion: null }],
      }),
    ],
    'answer about another commit': [
      push,
      github({ earlier: [{ ...parentRun, head_sha: other }] }),
    ],
    'GitHub error': [
      push,
      async () => {
        throw new Error('GitHub HTTP 503');
      },
    ],
    'no job list': [push, github({ jobs: null })],
    'malformed answer': [push, async () => ({})],
    'a new lockfile empties the saved results': [
      { ...push, changed: ['src/a.ts', 'package-lock.json'] },
      never,
    ],
    'a new Jest config empties the saved results': [
      { ...push, changed: ['config/jest/perf-sensitive.js'] },
      never,
    ],
    'unknown changes': [{ ...push, changed: undefined }, never],
    'unknown tree': [{ ...push, tree: '' }, never],
  };
  for (const [name, [input, api]] of Object.entries(cases)) {
    const answer = await repeatsTestedRun(input, api);
    assert.equal(answer.repeat, false, name);
    assert.ok(answer.reason, name);
  }
});
