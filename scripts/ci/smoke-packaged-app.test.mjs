// The packaged-app start check (desktop/scripts/smoke-packaged-app.js) against a
// fake app: a Node program that does, or fails to do, what the real one does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

const { findExecutable, smokeTest } = createRequire(import.meta.url)(
  '../../desktop/scripts/smoke-packaged-app.js',
);

/**
 * Behaves like the packaged app: keeps its data under --user-data-dir, answers
 * /api/health, writes DevToolsActivePort and lists one window, then quits on
 * SIGTERM. FAULT removes or breaks one of those.
 */
const FAKE_APP = `
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const fault = process.env.FAULT;
const port = Number(process.env.FAKE_PORT);
const userData = process.argv
  .find((arg) => arg.startsWith('--user-data-dir='))
  .split('=')[1];
console.log('fake app starting');
if (fault === 'crash') {
  console.error('fake crash: no sandbox');
  process.exit(3);
}
if (fault !== 'other-profile') fs.mkdirSync(path.join(userData, 'data'));
const serve = (body) =>
  http.createServer((request, response) => response.end(body));
if (fault === 'orphan') {
  spawn(
    process.execPath,
    ['-e', "require('http').createServer((q, r) => r.end('ok')).listen(" + port + ", '127.0.0.1'); setTimeout(() => process.exit(), 8000)"],
    { detached: true, stdio: 'ignore' },
  ).unref();
} else if (fault !== 'no-server') {
  serve('ok').listen(port, '127.0.0.1');
}
const devtools = serve(
  JSON.stringify([
    fault === 'no-window'
      ? { type: 'page', url: 'data:text/html,loading', title: 'MekStation' }
      : { type: 'page', url: 'http://127.0.0.1:' + port + '/', title: 'Home | MekStation' },
  ]),
);
devtools.listen(0, '127.0.0.1', () => {
  fs.writeFileSync(
    path.join(userData, 'DevToolsActivePort'),
    devtools.address().port + '\\n/devtools/browser/x\\n',
  );
});
process.on('SIGTERM', () => {
  if (fault !== 'hang') process.exit(0);
});
`;

const freePort = () =>
  new Promise((resolve) => {
    const server = http.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

/** Runs the check against the fake app; `log` collects what it printed. */
async function run(t, fault, port) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-fake-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'app.js');
  fs.writeFileSync(app, FAKE_APP);
  const appPort = port ?? (await freePort());
  const log = [];
  const result = smokeTest({
    executable: process.execPath,
    args: [app],
    env: { ...process.env, FAULT: fault, FAKE_PORT: String(appPort) },
    port: appPort,
    timeoutMs: 4000,
    stopTimeoutMs: 1500,
    print: (line) => log.push(line),
  });
  return { result, log: () => log.join('\n') };
}

const posix = { skip: process.platform === 'win32' };

test(
  'passes when the app serves, loads its page and quits',
  posix,
  async (t) => {
    const { result } = await run(t, '');
    await result;
  },
);

for (const [fault, expected] of [
  ['crash', /exited before the check passed \(code 3/],
  ['no-server', /timed out after 4 s waiting for \/api\/health/],
  ['no-window', /timed out after 4 s waiting for the window/],
  ['other-profile', /did not use the temporary user-data folder/],
  ['hang', /did not quit within 1\.5 s/],
  ['orphan', /still answers after the app quit/],
]) {
  test(`fails and prints the app's log: ${fault}`, posix, async (t) => {
    const { result, log } = await run(t, fault);
    await assert.rejects(result, expected);
    assert.match(log(), /fake app starting/);
  });
}

test('refuses to start while something else holds the port', async (t) => {
  const other = http.createServer((request, response) => response.end('ok'));
  await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve));
  t.after(() => other.close());
  const { result, log } = await run(t, '', other.address().port);
  await assert.rejects(result, /already in use/);
  assert.doesNotMatch(log(), /fake app starting/);
});

test('finds the unpacked executable of each platform', (t) => {
  const release = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-release-'));
  t.after(() => fs.rmSync(release, { recursive: true, force: true }));
  for (const [platform, arch, file] of [
    ['linux', 'x64', 'linux-unpacked/mekstation-desktop'],
    ['win32', 'x64', 'win-unpacked/MekStation.exe'],
    ['darwin', 'arm64', 'mac-arm64/MekStation.app/Contents/MacOS/MekStation'],
    ['darwin', 'x64', 'mac/MekStation.app/Contents/MacOS/MekStation'],
  ]) {
    assert.throws(
      () => findExecutable(release, platform, arch),
      /No packaged app/,
    );
    const executable = path.join(release, file);
    fs.mkdirSync(path.dirname(executable), { recursive: true });
    fs.writeFileSync(executable, '');
    assert.equal(findExecutable(release, platform, arch), executable);
    fs.rmSync(release, { recursive: true, force: true });
  }
});

test('the packaging jobs start the app after they check what they packed', () => {
  for (const [workflow, job, after] of [
    ['desktop-packs.yml', 'pack', "Check the packaged app's security settings"],
    ['release.yml', 'build', 'Check every installer is complete'],
  ]) {
    const { steps } = parse(
      fs.readFileSync(`.github/workflows/${workflow}`, 'utf8'),
    ).jobs[job];
    const at = steps.findIndex(
      (step) => step.name === 'Start the packaged app',
    );
    assert.ok(at >= 0, `${workflow} ${job} starts the app`);
    assert.ok(at > steps.findIndex((step) => step.name === after));
    assert.equal(steps[at]['working-directory'], 'desktop');
    assert.equal(steps[at]['continue-on-error'], undefined);
    assert.match(steps[at].run, /node scripts\/smoke-packaged-app\.js/);
    assert.doesNotMatch(steps[at].run, /no-sandbox/);
  }
});
