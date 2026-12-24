/**
 * The steps of `npm run build`. On a local machine the finished build is kept
 * when nothing it was made from has changed (build-reuse.mjs).
 * `npm run build -- --force` always builds, and so does every hosted job.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { isHosted } from '../jest/local-run.mjs';
import {
  buildEnvironment,
  buildInputs,
  reuseBuild,
  startBuild,
} from './build-reuse.mjs';

const STEPS = [
  ['scripts/next/set-aside-previous-build.mjs'],
  ['scripts/next/run-next.mjs', 'build', '--turbopack'],
  ['scripts/next/hydrate-next-standalone-multiplayer-server.mjs'],
];

const root = process.cwd();
const args = process.argv.slice(2);
const unknown = args.filter((arg) => arg !== '--force');
if (unknown.length > 0) {
  console.error(
    `Unknown option: ${unknown.join(' ')}. The only one is --force.`,
  );
  process.exit(2);
}

const hosted = isHosted();
const inputs = hosted ? undefined : buildInputs(root);
if (inputs) {
  const reason = args.includes('--force')
    ? '--force was given'
    : reuseBuild(root, inputs);
  if (reason === null) {
    console.log(
      '[build] Nothing changed since the last build, so it is kept. To build anyway: npm run build -- --force',
    );
    process.exit(0);
  }
  console.log(`[build] Building: ${reason}.`);
}
const finishBuild = inputs && startBuild(root, inputs);

for (const step of STEPS) {
  const { status, signal, error } = spawnSync(process.execPath, step, {
    cwd: root,
    env: hosted ? process.env : buildEnvironment(),
    stdio: 'inherit',
  });
  if (error) console.error(error);
  if (signal) process.kill(process.pid, signal);
  if (status !== 0) process.exit(status ?? 1);
}

if (finishBuild && !finishBuild())
  console.log(
    '[build] A file changed during this build, so the next one builds again.',
  );
