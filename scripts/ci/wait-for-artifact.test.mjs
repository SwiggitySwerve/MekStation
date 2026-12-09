import assert from 'node:assert/strict';
import { test } from 'node:test';

import { waitForArtifact } from './wait-for-artifact.mjs';

const JOB = 'Simulation Checks and Linux Pack';
const STARTED = '2026-12-09T08:48:44Z';

/** Fake run API: each poll reads the next state; the last one repeats. */
function run(states) {
  const calls = [];
  let poll = -1;
  const api = async (path) => {
    calls.push(path);
    if (path.startsWith('jobs')) poll = Math.min(poll + 1, states.length - 1);
    const state = states[poll];
    if (state.error) throw new Error(state.error);
    if (path.startsWith('jobs'))
      return {
        jobs: [
          { name: 'Detect Changes', status: 'completed' },
          { name: JOB, started_at: STARTED, ...state.job },
        ],
      };
    return { artifacts: state.artifacts ?? [] };
  };
  return { api, calls, polls: () => poll + 1 };
}

const options = (api) => ({
  api,
  artifact: 'web-build',
  job: JOB,
  sleep: async () => {},
  log: () => {},
});

const upload = (createdAt, extra = {}) => ({
  id: 7,
  name: 'web-build',
  expired: false,
  created_at: createdAt,
  ...extra,
});

test('returns once the producer uploads, while it is still running', async () => {
  const fake = run([
    { job: { status: 'in_progress' } },
    { job: { status: 'in_progress' } },
    {
      job: { status: 'in_progress' },
      artifacts: [upload('2026-12-09T08:51:27Z')],
    },
  ]);
  const found = await waitForArtifact(options(fake.api));
  assert.equal(found.id, 7);
  assert.equal(fake.polls(), 3);
  assert.ok(
    fake.calls.some((path) => path === 'artifacts?name=web-build&per_page=100'),
  );
});

test('fails once the producer completes without the artifact', async () => {
  const fake = run([
    { job: { status: 'in_progress' } },
    { job: { status: 'completed', conclusion: 'failure' } },
  ]);
  await assert.rejects(
    waitForArtifact(options(fake.api)),
    /Simulation Checks and Linux Pack completed \(failure\) without uploading web-build/,
  );
});

test('an upload that lands as the producer completes is still found', async () => {
  // Job read first (completed), then the artifact list: the upload is in it.
  const fake = run([
    {
      job: { status: 'completed', conclusion: 'success' },
      artifacts: [upload('2026-12-09T08:51:27Z')],
    },
  ]);
  assert.equal((await waitForArtifact(options(fake.api))).id, 7);
});

test("an earlier attempt's upload or an expired one does not count", async () => {
  const fake = run([
    {
      job: { status: 'in_progress' },
      artifacts: [
        upload('2026-12-09T08:40:00Z'),
        upload('2026-12-09T08:51:27Z', { expired: true }),
      ],
    },
    {
      job: { status: 'completed', conclusion: 'success' },
      artifacts: [upload('2026-12-09T08:40:00Z')],
    },
  ]);
  await assert.rejects(waitForArtifact(options(fake.api)), /without uploading/);
});

test('a failed API call is retried, not reported as a missing artifact', async () => {
  const fake = run([
    { error: 'jobs?filter=latest&per_page=100: HTTP 502' },
    {
      job: { status: 'in_progress' },
      artifacts: [upload('2026-12-09T08:51:27Z')],
    },
  ]);
  assert.equal((await waitForArtifact(options(fake.api))).id, 7);
});
