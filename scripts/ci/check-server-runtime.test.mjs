import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

import {
  SERVER_RUNTIME_BUNDLE_DIR,
  SERVER_RUNTIME_BUNDLES,
} from '../../packages/server/src/lib/server/serverRuntimeBundles.js';

const script = path.resolve('scripts/ci/check-server-runtime.mjs');
const outputs = Object.values(SERVER_RUNTIME_BUNDLES).flatMap(
  ({ output, map }) => (map ? [output, map] : [output]),
);

function writeRuntime(image) {
  const dir = path.join(image, SERVER_RUNTIME_BUNDLE_DIR);
  fs.mkdirSync(dir, { recursive: true });
  for (const output of outputs)
    fs.writeFileSync(path.join(dir, output), `module.exports = '${output}';\n`);
}

/** A hydrated standalone dir plus an electron-builder output dir packing it for linux, win and mac. */
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'server-runtime-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const standalone = path.join(root, 'standalone');
  const release = path.join(root, 'release');
  writeRuntime(standalone);
  const images = [
    path.join(release, 'linux-unpacked', 'resources', 'next-standalone'),
    path.join(release, 'win-unpacked', 'resources', 'next-standalone'),
    path.join(
      release,
      'mac-arm64',
      'MekStation.app',
      'Contents',
      'Resources',
      'next-standalone',
    ),
  ];
  for (const image of images)
    fs.cpSync(
      path.join(standalone, SERVER_RUNTIME_BUNDLE_DIR),
      path.join(image, SERVER_RUNTIME_BUNDLE_DIR),
      { recursive: true },
    );
  const bundle = (image, index = 0) =>
    path.join(image, SERVER_RUNTIME_BUNDLE_DIR, outputs[index]);
  return { root, standalone, release, images, bundle };
}

function run(...args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
  });
  return { status: result.status, out: result.stdout + result.stderr };
}

test('the server runtime has three bundles and one source map, so each check below covers all four', () => {
  assert.deepEqual(outputs.sort(), [
    'multiplayer-runtime.cjs',
    'multiplayer-runtime.cjs.map',
    'same-host-guard.cjs',
    'solo-start.cjs',
  ]);
});

test('passes when every packed app carries every bundle matching hydration', (t) => {
  const { release, standalone, images } = fixture(t);
  const result = run('--pack', release, '--expect', standalone);
  assert.equal(result.status, 0, result.out);
  for (const image of images)
    assert.ok(result.out.includes(`server-runtime OK: ${image}`), result.out);
  assert.match(result.out, /matches /);
});

test('fails naming the file when one packed app lacks a bundle', (t) => {
  const { release, standalone, images, bundle } = fixture(t);
  for (const index of outputs.keys()) {
    const missing = bundle(images[2], index);
    const kept = fs.readFileSync(missing);
    fs.rmSync(missing);
    const result = run('--pack', release, '--expect', standalone);
    assert.equal(result.status, 1, result.out);
    assert.match(result.out, /server-runtime check failed/);
    assert.ok(result.out.includes(`missing ${missing}`), result.out);
    fs.writeFileSync(missing, kept);
  }
});

test('fails on an empty bundle and on one that differs from hydration', (t) => {
  const { release, standalone, images, bundle } = fixture(t);
  fs.writeFileSync(bundle(images[0]), '');
  fs.appendFileSync(bundle(images[1], 1), '// changed after hydration\n');
  const result = run('--pack', release, '--expect', standalone);
  assert.equal(result.status, 1, result.out);
  assert.ok(result.out.includes(`empty ${bundle(images[0])}`), result.out);
  assert.ok(
    result.out.includes(
      `${bundle(images[1], 1)} differs from the hydrated copy`,
    ),
    result.out,
  );
});

test('requires regular files in both the shipped and hydrated runtime before hashing', (t) => {
  const { standalone, images, bundle } = fixture(t);
  const shipped = bundle(images[0]);
  const hydrated = bundle(standalone, 1);
  for (const file of [shipped, hydrated]) {
    fs.unlinkSync(file);
    fs.mkdirSync(file);
    fs.writeFileSync(path.join(file, 'unexpected'), 'content');
  }
  const result = run('--image', images[0], '--expect', standalone);
  assert.equal(result.status, 1, result.out);
  assert.match(result.out, /server-runtime check failed/);
  for (const file of [shipped, hydrated])
    assert.ok(result.out.includes(`not a regular file ${file}`), result.out);
});

test('fails when the hydrated copy it compares against is missing', (t) => {
  const { release, standalone } = fixture(t);
  fs.rmSync(path.join(standalone, SERVER_RUNTIME_BUNDLE_DIR), {
    recursive: true,
  });
  const result = run('--pack', release, '--expect', standalone);
  assert.equal(result.status, 1, result.out);
  assert.match(result.out, /hydrated copy missing /);
});

test('fails when the output dir holds no packed app, and on bad usage', (t) => {
  const { root } = fixture(t);
  const empty = path.join(root, 'empty');
  fs.mkdirSync(empty);
  const none = run('--pack', empty);
  assert.equal(none.status, 1, none.out);
  assert.match(none.out, /no packed app with resources\/next-standalone/);
  assert.equal(run().status, 1);
  assert.equal(run('--pack', empty, '--image', empty).status, 1);
});

test('a flag without a value is an error, never a skipped comparison', (t) => {
  const { release } = fixture(t);
  for (const args of [
    ['--pack', release, '--expect'],
    ['--pack', release, '--expect', '--image'],
    ['--pack'],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 1, `${args.join(' ')}: ${result.out}`);
    assert.match(result.out, /usage: check-server-runtime\.mjs/);
  }
});

test('a packed app without next-standalone fails even when another app passes', (t) => {
  const { release, standalone, images } = fixture(t);
  fs.rmSync(images[0], { recursive: true });
  const result = run('--pack', release, '--expect', standalone);
  assert.equal(result.status, 1, result.out);
  assert.ok(
    result.out.includes(
      `missing ${path.join(images[0], SERVER_RUNTIME_BUNDLE_DIR, outputs[0])}`,
    ),
    result.out,
  );
});

test('--image checks one standalone image, such as the one copied out of the Docker container', (t) => {
  const { standalone, bundle } = fixture(t);
  assert.equal(run('--image', standalone).status, 0);
  fs.rmSync(bundle(standalone, 1));
  const result = run('--image', standalone);
  assert.equal(result.status, 1, result.out);
  assert.ok(result.out.includes(`missing ${bundle(standalone, 1)}`));
});

const PACK_CHECK =
  'node ../scripts/ci/check-server-runtime.mjs --pack release --expect ../.next/standalone';

/** The run text of the named step of a workflow job. */
function stepRun(workflow, job, name) {
  const wf = parse(fs.readFileSync(`.github/workflows/${workflow}`, 'utf8'));
  const step = wf.jobs[job].steps.find((candidate) => candidate.name === name);
  assert.ok(step, `${workflow} ${job}: step "${name}"`);
  assert.equal(step['working-directory'], 'desktop', `${workflow} ${job}`);
  return step.run;
}

test('every CI job that packs the desktop app checks the packed server runtime', () => {
  for (const [workflow, job, name] of [
    ['pr-checks.yml', 'simulation-checks', 'Verify linux build output'],
    ['pr-checks.yml', 'build-test', 'Verify build output'],
    ['pr-checks.yml', 'build-test-mac', 'Verify build output'],
    ['desktop-packs.yml', 'pack', 'Verify build output'],
    ['release.yml', 'build', 'Validate installer inventory'],
  ])
    assert.ok(
      stepRun(workflow, job, name).includes(PACK_CHECK),
      `${workflow} ${job} "${name}" runs the server-runtime check`,
    );
});

test("Desktop Packs checks the packed app's security settings on every platform it packs", () => {
  const { steps } = parse(
    fs.readFileSync('.github/workflows/desktop-packs.yml', 'utf8'),
  ).jobs.pack;
  const at = (name) => steps.findIndex((step) => step.name === name);
  const check = steps[at("Check the packaged app's security settings")];
  assert.ok(check, 'the security check step exists');
  assert.equal(check['working-directory'], 'desktop');
  assert.equal(
    check.run,
    'npm run test:packaged-security -- --output-dir=release',
  );
  // It runs on every matrix platform and its failure fails the job.
  assert.equal(check.if, undefined);
  assert.equal(check['continue-on-error'], undefined);
  assert.ok(at(check.name) > at('Test Electron build (pack mode)'));
});
