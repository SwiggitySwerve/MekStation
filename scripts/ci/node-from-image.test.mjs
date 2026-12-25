import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.github/actions/node-from-image/find-node.sh',
);

/** Runs find-node.sh against a made-up tool cache; `versions` maps a version to whether it is complete. */
function findNode(t, { nvmrc, versions, runnerOs = 'Linux', arch = 'X64' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'node-from-image-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, '.nvmrc'), nvmrc);
  for (const [version, complete] of Object.entries(versions)) {
    const home = path.join(dir, 'tools/node', version, 'x64');
    fs.mkdirSync(path.join(home, 'bin'), { recursive: true });
    fs.writeFileSync(
      path.join(home, 'bin/node'),
      `#!/bin/sh\necho v${version}\n`,
      { mode: 0o755 },
    );
    if (complete) fs.writeFileSync(`${home}.complete`, '');
  }
  const file = (name) => path.join(dir, name);
  for (const name of ['path', 'output']) fs.writeFileSync(file(name), '');
  const result = spawnSync('bash', [script], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      RUNNER_OS: runnerOs,
      RUNNER_ARCH: arch,
      RUNNER_TOOL_CACHE: file('tools'),
      GITHUB_PATH: file('path'),
      GITHUB_OUTPUT: file('output'),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const added = fs.readFileSync(file('path'), 'utf8').trim();
  return {
    found: fs.readFileSync(file('output'), 'utf8').trim(),
    version: added && path.relative(file('tools/node'), added).split('/')[0],
    log: result.stdout,
  };
}

test('takes the newest version that .nvmrc accepts, compared as numbers', (t) => {
  const versions = {
    '24.99.0': true,
    '26.9.1': true,
    '26.15.0': true,
    '260.1.0': true,
  };
  const newest = findNode(t, { nvmrc: '26\n', versions });
  assert.equal(newest.version, '26.15.0');
  assert.equal(newest.found, 'found=true');
  assert.match(newest.log, /::add-matcher::.*tsc-matcher\.json/);
  assert.equal(findNode(t, { nvmrc: 'v26.9.1', versions }).version, '26.9.1');
});

test('leaves the setup to actions/setup-node when the image has no fitting Node', (t) => {
  const versions = { '26.15.0': true };
  for (const setup of [
    { nvmrc: '27', versions },
    { nvmrc: 'lts/*', versions },
    { nvmrc: '26', versions: { '26.15.0': false } },
    { nvmrc: '26.15.0', versions: { '26.15.0': false } },
    { nvmrc: '26', versions, arch: 'ARM64' },
    { nvmrc: '26', versions, runnerOs: 'Windows' },
    { nvmrc: '26', versions, runnerOs: 'macOS' },
  ]) {
    const { found, version } = findNode(t, setup);
    assert.deepEqual([found, version], ['found=false', '']);
  }
});
