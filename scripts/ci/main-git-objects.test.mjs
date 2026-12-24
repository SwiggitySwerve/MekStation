// Pull request jobs start their checkout from main's saved git objects.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { readWorkflow } from './workflow-graph.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const { jobs } = readWorkflow(root);
const RESTORE = "Restore main's git objects";
const PULL_REQUEST = "${{ github.event_name == 'pull_request' }}";
const named = (job, name) => job.steps.find((step) => step.name === name);

test('every Linux job restores the objects straight before it checks out the whole tree', () => {
  const users = [];
  for (const [id, job] of Object.entries(jobs)) {
    const at = job.steps.findIndex((step) =>
      step.uses?.startsWith('actions/checkout@'),
    );
    // The closing job fetches one file; Windows and macOS have their own caches.
    if (at === -1 || job.steps[at].with?.['sparse-checkout']) continue;
    if (!String(job['runs-on']).startsWith('ubuntu-')) continue;
    assert.equal(at, 1, `${id} does something before its checkout`);
    assert.deepEqual(job.steps[0], jobs['detect-changes'].steps[0], id);
    users.push(id);
  }
  assert.ok(users.length > 5, users.join(', '));
});

test('only pushes to main save the objects, from a fresh checkout without the token', () => {
  const job = jobs['detect-changes'];
  const restore = named(job, RESTORE);
  const save = named(job, "Save main's git objects");
  assert.equal(restore.if, PULL_REQUEST);
  assert.equal(save.if, "${{ github.event_name == 'push' }}");
  assert.equal(named(job, 'Checkout code').with['persist-credentials'], false);
  assert.equal(save.with.path, restore.with.path);
  assert.equal(save.with.key, restore.with.key);
  assert.ok(save.with.key.startsWith(restore.with['restore-keys'].trim()));
  const savers = Object.values(jobs)
    .flatMap(({ steps }) => steps)
    .filter(
      (step) =>
        /^actions\/cache(\/save)?@/.test(step.uses ?? '') &&
        step.with.path === '.git',
    );
  assert.equal(savers.length, 1);
});

test('the boundary check gets its base commit: the first parent, or all of history', () => {
  const job = jobs['static-checks'];
  assert.equal(
    named(job, 'Checkout code').with['fetch-depth'],
    "${{ github.event_name == 'pull_request' && 2 || 0 }}",
  );
  const base = named(job, 'Name the base commit origin/main');
  assert.equal(base.if, PULL_REQUEST);
  assert.equal(base.run, 'git update-ref refs/remotes/origin/main HEAD^1');
});
