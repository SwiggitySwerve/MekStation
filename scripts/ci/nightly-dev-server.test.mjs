// Pull requests and the other Nightly lanes play shared battles on the built
// server. This pins the lane that plays one under `npm run dev`, where the
// live connection is wired by the dev start instead of the build.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

const workflow = parse(
  fs.readFileSync('.github/workflows/nightly-validation.yml', 'utf8'),
);
const ID = 'e2e-dev-server';
const SPEC = 'e2e/coop-mission-launch.spec.ts';
const SERVER = 'MEKSTATION_E2E_SERVER_COMMAND';

/** Throws unless the job plays the spec on the dev server and is reported. */
function assertDevServerLane({ env, jobs }) {
  const job = jobs[ID];
  assert.ok(job, 'the dev server job exists');
  assert.equal(job.needs, 'install-deps');
  assert.equal(job.if, undefined);
  assert.equal(job['continue-on-error'], undefined);
  const run = job.steps.find((step) => step.run?.includes(SPEC));
  assert.ok(run, 'the job plays the shared battle');
  assert.equal(run.if, undefined);
  assert.equal(run['continue-on-error'], undefined);
  assert.ok(fs.existsSync(SPEC), SPEC);
  // Playwright's webServer is `npm run dev` unless this names another one.
  for (const scope of [env, job.env, ...job.steps.map((step) => step.env)])
    assert.equal(scope?.[SERVER], undefined, 'on the development server');
  const notify = jobs['notify-on-failure'];
  assert.ok(notify.needs.includes(ID), 'a failure is reported');
  assert.match(notify.steps[0].run, /Lanes:.*development server/);
}

test('Nightly plays a shared battle on the development server', () => {
  assertDevServerLane(workflow);
});

test('a lane on the built server, without the battle or unreported is caught', () => {
  const refuses = (change, pattern) => {
    const mutant = structuredClone(workflow);
    const run = mutant.jobs[ID].steps.find((s) => s.run?.includes(SPEC));
    change(mutant.jobs, run);
    assert.notDeepEqual(mutant, workflow, 'the mutant changed nothing');
    assert.throws(() => assertDevServerLane(mutant), pattern);
  };
  refuses((_, run) => {
    run.env = { [SERVER]: 'node .next/standalone/server.js' };
  }, /on the development server/);
  refuses((_, run) => {
    run.run = 'echo skipped';
  }, /plays the shared battle/);
  refuses((jobs) => {
    jobs['notify-on-failure'].needs = jobs['notify-on-failure'].needs.filter(
      (need) => need !== ID,
    );
  }, /a failure is reported/);
});
