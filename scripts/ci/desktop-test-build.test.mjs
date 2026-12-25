// desktop/scripts/test-build.js with its build and pack commands stubbed out:
// it must find the app electron-builder packed and hand it to the socket smoke.
// Nothing is built or started.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const desktop = fileURLToPath(new URL('../../desktop/', import.meta.url));

test(
  'the local build test runs the Linux app under the name it is packed as',
  { skip: process.platform !== 'linux' },
  (t) => {
    const release = fs.mkdtempSync(path.join(os.tmpdir(), 'test-build-'));
    t.after(() => fs.rmSync(release, { recursive: true, force: true }));
    const unpacked = path.join(release, 'linux-unpacked');
    fs.mkdirSync(path.join(unpacked, 'resources', 'next-standalone'), {
      recursive: true,
    });
    const runtime = path.join(unpacked, 'mekstation-desktop');
    fs.writeFileSync(runtime, '');
    const calls = path.join(release, 'calls.log');
    const stub = path.join(release, 'stub.cjs');
    fs.writeFileSync(
      stub,
      `const childProcess = require('node:child_process');
const fs = require('node:fs');
childProcess.execSync = () => '';
childProcess.execFileSync = (file, args) =>
  fs.appendFileSync(${JSON.stringify(calls)}, args.join('\\n') + '\\n');
const exists = fs.existsSync;
fs.existsSync = (file) =>
  String(file).endsWith('dist/electron/main.js') || exists(file);
`,
    );

    const run = spawnSync(
      process.execPath,
      ['--require', stub, path.join(desktop, 'scripts', 'test-build.js')],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          MEKSTATION_TEST_BUILD_OUTPUT_DIR: path.relative(desktop, release),
        },
      },
    );

    assert.equal(run.status, 0, run.stderr);
    assert.ok(
      fs
        .readFileSync(calls, 'utf8')
        .split('\n')
        .includes(`--electron-node-exe=${runtime}`),
    );
  },
);
