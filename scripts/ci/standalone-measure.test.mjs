import assert from 'node:assert/strict';
import { ChildProcess, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Transform } from 'node:stream';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { gzipSync } from 'node:zlib';

import { nativeModules } from '../../desktop/scripts/electron-native-modules.js';
import {
  SERVER_RUNTIME_BUNDLE_DIR,
  SERVER_RUNTIME_BUNDLES,
} from '../../packages/server/src/lib/server/serverRuntimeBundles.js';
import { imageSourceFiles } from '../next/deployment-files.mjs';
import { measureStandaloneImage } from '../perf/standalone-measure.mjs';

const cli = path.resolve('scripts/perf/standalone-measure.mjs');
const binding = path.join(
  'node_modules',
  nativeModules[0].name,
  nativeModules[0].runtimeBinding,
);
const serverEnv = imageSourceFiles.find((file) => file.endsWith('/server.env'));
const config = (env) =>
  JSON.stringify({ output: 'standalone', distDir: './.next', env });
const routes = [
  '/_app',
  '/',
  '/multiplayer',
  '/gameplay/games/[id]',
  '/gameplay/miniatures',
  '/gameplay/campaigns',
  '/audit/timeline',
  '/gameplay/campaigns/[id]',
];

function fixture(t, fault = '') {
  const root = fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), 'standalone-test-')),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const imageDir = path.join(root, 'image');
  const tmpRoot = path.join(root, 'temp');
  fs.mkdirSync(tmpRoot);
  const write = (file, data) => {
    const target = path.join(imageDir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  };
  for (const { output, map } of Object.values(SERVER_RUNTIME_BUNDLES)) {
    write(path.join(SERVER_RUNTIME_BUNDLE_DIR, output), 'module.exports = {};');
    if (map) write(path.join(SERVER_RUNTIME_BUNDLE_DIR, map), '{}');
  }
  for (const file of [...imageSourceFiles, binding])
    write(file, fs.readFileSync(file));
  write('server.next-config.json', config({}));
  write('.next/BUILD_ID', 'test-123');
  write('.next/static/chunks/app.js', 'shared');
  write('.next/static/chunks/home.js', 'home');
  const pages = Object.fromEntries(
    routes.map((route) => [route, ['static/chunks/app.js']]),
  );
  pages['/'].push('static/chunks/home.js', 'static/style.css');
  write('.next/build-manifest.json', JSON.stringify({ pages }));
  write('public/data/test.json', '{}');
  const trace = path.join(root, 'trace');
  write(
    'server.js',
    `
    const fs = require('node:fs');
    const http = require('node:http');
    const path = require('node:path');
    const fault = ${JSON.stringify(fault)};
    const trace = ${JSON.stringify(trace)};
    const {HOSTNAME: host, PORT, HOME, DATABASE_PATH, MULTIPLAYER_DB_PATH, REPLAY_LIBRARY_ROOT} = process.env;
    const port = Number(PORT);
    if (host !== '127.0.0.1' || !port || [3600, 3773].includes(port)) process.exit(7);
    if (process.env.NODE_OPTIONS !== ${JSON.stringify(parseEnv(fs.readFileSync(serverEnv, 'utf8')).NODE_OPTIONS)}) process.exit(6);
    if (process.env.TEST_SECRET || process.env.NEXT_PUBLIC_E2E_MODE || process.env.NEXT_TELEMETRY_DISABLED !== '1'
        || fs.existsSync('data') || fs.existsSync('simulation-reports')
        || path.dirname(DATABASE_PATH) !== HOME || path.dirname(MULTIPLAYER_DB_PATH) !== HOME
        || REPLAY_LIBRARY_ROOT !== HOME || require('node:os').tmpdir() !== HOME) process.exit(8);
    fs.writeFileSync('.started', 'once', {flag:'wx'});
    fs.writeFileSync(DATABASE_PATH, 'once', {flag:'wx'});
    console.error('private-sentinel https://private.invalid/');
    if (fault === 'early') process.exit(42);
    if (fault === 'runtime') console.error('[mp-boot] runtime load failed private-sentinel');
    if (fault === 'runtime-unterminated') fs.writeSync(2, '[mp-boot] solo start failed private-sentinel');
    const stop = () => {
      if (fault === 'runtime-shutdown') fs.writeSync(2, '[mp-boot] runtime load failed private-sentinel\\n');
      if (fault === 'hang' || fault === 'tree') return;
      if (fault === 'signal') process.kill(process.pid, 'SIGKILL');
      else process.exit(fault === 'nonzero' ? 19 : 0);
    };
    process.on('message', message => { if (message === 'stop') stop(); });
    process.on('SIGTERM', () => { if (fault === 'signal') stop(); else if (!fault) process.exit(9); });
    const server = http.createServer((req, res) => {
      if (fault === 'broken') {
        if (req.url === '/') { res.writeHead(200, {'Content-Length': 99}); res.write('partial'); return setTimeout(() => req.socket.destroy(), 10); }
        if (req.url === '/api/health') return req.socket.destroy();
        res.statusCode = 500;
      }
      if (fault === 'timeout' && req.url === '/api/catalog') return res.write('partial');
      if (fault === 'mid' && req.url === '/api/health') process.exit(17);
      res.end('ok');
    });
    server.listen(port, host, () => {
      if (fault === 'tree') {
        const child = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 6000)'], {stdio:'ignore'});
        // The interrupt test kills this process as soon as the trace exists.
        fs.writeFileSync(trace + '.tmp', JSON.stringify([process.pid, child.pid]));
        fs.renameSync(trace + '.tmp', trace);
        return;
      }
      if (fault === 'hang') return;
      if (fault === 'legacy') return console.log('> Ready on http://' + host + ':' + port);
      const message = {schema:'mekstation-packaged-listener-ready/v1', configuredHostname:host,
        boundAddress:host, family:'IPv4', port: fault === 'mismatch' ? port + 1 : port};
      if (fault === 'schema') message.schema = 'wrong-schema';
      if (fault === 'hostname') message.configuredHostname = 'localhost';
      if (fault === 'address') message.boundAddress = '127.0.0.2';
      if (fault === 'family') message.family = 'IPv6';
      console.log('MEKSTATION_LISTENER_READY ' + (fault === 'malformed' ? '{private-sentinel' : JSON.stringify(message)));
    });
  `,
  );
  const args = [cli, '--image', imageDir, '--trials', '1'];
  const env = {
    ...process.env,
    TMPDIR: tmpRoot,
    TEMP: tmpRoot,
    TMP: tmpRoot,
    TEST_SECRET: 'private-sentinel',
    NEXT_PUBLIC_E2E_MODE: 'true',
  };
  const run = (...extra) =>
    spawnSync(process.execPath, [...args, ...extra], {
      env,
      encoding: 'utf8',
      timeout: 15000,
    });
  const measure = (options) =>
    measureStandaloneImage({
      imageDir,
      tmpRoot,
      trials: 1,
      startupTimeoutMs: 2000,
      shutdownTimeoutMs: 250,
      ...options,
    });
  const clean = () => {
    assert.deepEqual(fs.readdirSync(tmpRoot), []);
    assert.equal(fs.existsSync(path.join(imageDir, '.started')), false);
  };
  return {
    root,
    imageDir,
    tmpRoot,
    write,
    trace,
    args,
    env,
    run,
    measure,
    clean,
  };
}

test('CLI refuses existing output, the image, links into it and extra controls before starting', (t) => {
  const { root, imageDir, run, clean } = fixture(t, 'early');
  const existing = path.join(root, 'result');
  fs.writeFileSync(existing, 'preserve');
  const alias = path.join(root, 'alias');
  fs.symlinkSync(imageDir, alias, 'junction');
  for (const out of [
    existing,
    path.join(imageDir, 'server.js'),
    path.join(alias, 'new.json'),
    path.join(alias, 'missing', 'nested.json'),
  ]) {
    const result = run('--out', out);
    assert.equal(fs.readFileSync(existing, 'utf8'), 'preserve');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /output/i);
  }
  assert.equal(fs.existsSync(path.join(imageDir, 'new.json')), false);
  assert.equal(fs.existsSync(path.join(imageDir, 'missing')), false);
  for (const flags of [
    ['--host', '0.0.0.0'],
    ['--port', '3600'],
    ['--trials', '0'],
    ['--out', ''],
  ]) {
    assert.equal(run(...flags).status, 2);
  }
  clean();
});

test('two complete processes use distinct writable copies, empty profiles, IPC stop and portable samples', (t) => {
  const { root, write, run, clean } = fixture(t);
  write('data/private.node', 'must never be probed');
  write('simulation-reports/private.node', 'must never be probed');
  const output = path.join(root, 'report.json');
  const result = run('--trials', '2', '--out', output);
  const json = fs.readFileSync(output, 'utf8');
  assert.doesNotMatch(
    result.stdout + result.stderr + json,
    /private-sentinel|private\.invalid/,
  );
  const report = JSON.parse(json);
  assert.equal(result.status, 0, json);
  assert.ok(report.ok);
  assert.equal(report.buildId, 'test-123');
  assert.equal(report.summary.httpFailureCount, 0);
  assert.equal(
    new Set(report.trials.map((trial) => trial.processExit.pid)).size,
    2,
  );
  for (const trial of report.trials) {
    assert.equal(trial.processExit.exitCode, 0);
    assert.equal(trial.processExit.forcedKill, false);
    assert.equal(trial.processExit.signal, null);
    assert.ok(trial.processExit.verifiedDead);
    assert.ok(Number.isFinite(trial.readyMs));
    assert.deepEqual(
      trial.requests.map((r) => r.path),
      ['/', '/api/health', '/api/catalog', '/', '/api/health', '/api/catalog'],
    );
    for (const request of trial.requests) {
      assert.ok(
        request.ok &&
          request.headersMs >= 0 &&
          request.completeMs >= request.headersMs,
      );
      assert.ok(request.offsetMs >= 0 && request.bytes === 2);
    }
    assert.deepEqual(
      trial.resources.map((sample) => sample.phase),
      ['ready', 'first', 'repeat'],
    );
    for (const sample of trial.resources) {
      assert.ok(
        sample.rssBytes > 0 &&
          sample.heapUsedBytes > 0 &&
          sample.cpuUserUs >= 0 &&
          sample.roundTripMs >= 0,
      );
    }
  }
  const { payload, routeChunks, recordSheets } = report.inventory;
  assert.equal(payload.groups['public/data'].bytes, 2);
  assert.equal(payload.groups.data, undefined);
  assert.equal(recordSheets.missing, recordSheets.expected);
  assert.ok(recordSheets.expected > 0);
  assert.deepEqual(routeChunks.routes['/'], {
    chunkCount: 2,
    rawBytes: 10,
    gzipBytes: gzipSync('shared').length + gzipSync('home').length,
  });
  clean();
});

test('a directory in place of the deferred multiplayer bundle fails before launch', async (t) => {
  const { imageDir, measure, clean } = fixture(t);
  const file = path.join(
    imageDir,
    SERVER_RUNTIME_BUNDLE_DIR,
    SERVER_RUNTIME_BUNDLES.multiplayerRuntime.output,
  );
  fs.unlinkSync(file);
  fs.mkdirSync(file);
  fs.writeFileSync(path.join(file, 'unexpected'), 'content');
  const report = await measure();
  assert.equal(report.ok, false);
  assert.deepEqual(report.errors, ['runtime-bundles']);
  assert.equal(report.trials.length, 0);
  clean();
});

for (const file of [
  'server.next-config.json',
  serverEnv,
  binding,
  path.join(SERVER_RUNTIME_BUNDLE_DIR, SERVER_RUNTIME_BUNDLES.soloStart.output),
]) {
  test(`missing ${file} refuses to launch even a responsive server`, async (t) => {
    const { imageDir, measure, clean } = fixture(t);
    fs.unlinkSync(path.join(imageDir, file));
    const report = await measure();
    assert.equal(report.trials.length, 0);
    assert.equal(report.ok, false);
    assert.ok(report.errors.length);
    clean();
  });
}

test('invalid host binding, unsafe config, env, temp and linked paths fail before server startup', async (t) => {
  for (const [file, data] of [
    [binding, 'invalid native code'],
    ['server.next-config.json', config({ DATABASE_PATH: 'private-sentinel' })],
    ['server.next-config.json', config({ HOSTNAME: '127.0.0.1' })],
    [serverEnv, 'NODE_OPTIONS=--trace-warnings'],
    ['.env.local', 'SECRET=private-sentinel'],
  ]) {
    const { write, measure, clean } = fixture(t);
    write(file, data);
    const report = await measure();
    assert.equal(report.trials.length, 0, file);
    assert.ok(!report.ok && report.errors.length);
    assert.doesNotMatch(JSON.stringify(report), /private-sentinel/);
    clean();
  }
  const { root, imageDir, measure, clean } = fixture(t);
  assert.deepEqual((await measure({ tmpRoot: imageDir })).errors, ['temp']);
  fs.symlinkSync(root, path.join(imageDir, 'escape'), 'junction');
  assert.equal((await measure()).trials.length, 0);

  clean();
});

test('empty route coverage, traversal, missing chunks and malformed manifests fail explicitly', async (t) => {
  for (const manifest of [
    { pages: {} },
    { pages: { '/': ['../server.js'] } },
    { pages: { '/': ['static/chunks/missing.js'] } },
    null,
  ]) {
    const { write, measure, clean } = fixture(t);
    write(
      '.next/build-manifest.json',
      manifest ? JSON.stringify(manifest) : '{private-sentinel',
    );
    const report = await measure();
    assert.equal(report.ok, false);
    assert.equal(report.trials.length, 0);
    if (manifest?.pages['/']) assert.deepEqual(report.errors, ['inventory']);
    assert.ok(report.errors.length);
    if (manifest && !Object.keys(manifest.pages).length)
      assert.deepEqual(report.inventory.routeChunks.missingKeyRoutes, routes);
    assert.doesNotMatch(JSON.stringify(report), /private-sentinel/);
    clean();
  }
});

const invalidMarkers = [
  'malformed',
  'mismatch',
  'schema',
  'hostname',
  'address',
  'family',
];
for (const fault of [
  'early',
  'mid',
  'legacy',
  ...invalidMarkers,
  'runtime',
  'runtime-unterminated',
  'runtime-shutdown',
  'nonzero',
  'signal',
  'hang',
]) {
  test(`failure and cleanup for ${fault}`, async (t) => {
    const { measure, clean } = fixture(t, fault);
    const report = await measure({
      startupTimeoutMs: ['legacy', 'hang'].includes(fault) ? 400 : 2000,
    });
    assert.doesNotMatch(
      JSON.stringify(report),
      /private-sentinel|private\.invalid/,
    );
    assert.equal(report.ok, false);
    const [trial] = report.trials;
    assert.ok(trial.errors.length && trial.processExit.verifiedDead);
    if (['early', 'legacy', 'hang'].includes(fault))
      assert.equal(trial.readyMs, null);
    if (['nonzero', 'signal', 'runtime-shutdown'].includes(fault))
      assert.equal(trial.requests.filter((r) => r.ok).length, 6);
    if (fault === 'nonzero') assert.equal(trial.processExit.exitCode, 19);
    if (fault === 'signal' && process.platform !== 'win32')
      assert.equal(trial.processExit.signal, 'SIGKILL');
    if (fault === 'hang') assert.ok(trial.processExit.forcedKill);
    if (['legacy', 'hang'].includes(fault))
      assert.ok(trial.errors.includes('startup-timeout'));
    if (invalidMarkers.includes(fault)) {
      assert.deepEqual(trial.errors, ['readiness']);
      assert.equal(trial.readyMs, null);
      assert.equal(trial.requests.length, 0);
    }
    if (fault.startsWith('runtime')) {
      assert.deepEqual(trial.errors, ['runtime']);
      assert.equal(trial.stderrLines, 2);
      assert.equal(trial.processExit.exitCode, 0);
      assert.equal(trial.processExit.forcedKill, false);
    }
    if (fault === 'mid') assert.equal(trial.processExit.exitCode, 17);
    clean();
  });
}

test('incomplete 200, transport failure, HTTP 500 and stalled body retain distinct results', async (t) => {
  for (const fault of ['broken', 'timeout']) {
    const { measure, clean } = fixture(t, fault);
    const report = await measure({
      requestTimeoutMs: fault === 'timeout' ? 300 : 2000,
    });
    assert.equal(report.ok, false);
    assert.equal(report.summary.httpFailureCount, fault === 'broken' ? 6 : 2);
    const { requests } = report.trials[0];
    assert.deepEqual(
      requests.filter((r) => !r.ok).map((r) => r.failure),
      fault === 'broken'
        ? ['body', 'transport', 'status', 'body', 'transport', 'status']
        : ['timeout', 'timeout'],
    );
    const partial = requests.find((r) => !r.ok);
    assert.ok(
      partial.headersMs >= 0 &&
        partial.statusCode === 200 &&
        partial.completeMs === null,
    );
    clean();
  }
});

test('the native probe cannot inherit parent Node options', (t) => {
  const { root, args, env, clean } = fixture(t);
  const hook = path.join(root, 'hook.cjs');
  const flag = path.join(root, 'leak');
  fs.writeFileSync(
    hook,
    `if(process.argv[1] !== ${JSON.stringify(cli)}) require('node:fs').writeFileSync(${JSON.stringify(flag)}, 'leak');`,
  );
  const result = spawnSync(process.execPath, args, {
    env: { ...env, NODE_OPTIONS: '--require=' + JSON.stringify(hook) },
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(fs.existsSync(flag), false);
  assert.equal(result.status, 0, result.stdout);
  clean();
});

test('read-only source directories keep their modes and leave no disposable copy', async (t) => {
  const { imageDir, tmpRoot, measure, clean } = fixture(t);
  const folders = ['.next/static', '.next/static/chunks'];
  try {
    for (const dir of folders) fs.chmodSync(path.join(imageDir, dir), 0o555);
    const modes = () =>
      folders.map((dir) => fs.statSync(path.join(imageDir, dir)).mode);
    const before = modes();
    const report = await measure({ trials: 2 });
    assert.deepEqual(report.errors, []);
    assert.ok(report.ok);
    assert.equal(report.summary.httpRequestCount, 12);
    assert.deepEqual(modes(), before);
    clean();

    // The copier also restores permissions after a partial write.
    const copy = fs.promises.copyFile;
    t.mock.method(fs.promises, 'copyFile', async (from, to) => {
      await copy(from, to);
      if (path.basename(from) === 'app.js') throw new Error('copy failed');
    });
    const partial = await measure();
    assert.deepEqual(partial.errors, ['copy']);
    assert.deepEqual(modes(), before);
    clean();
  } finally {
    // Keep the fixture removable even if a failed cleanup leaves a copy.
    const copies = fs
      .readdirSync(tmpRoot)
      .map((name) => path.join(tmpRoot, name, 'image'));
    for (const root of [imageDir, ...copies])
      for (const dir of folders) {
        const target = path.join(root, dir);
        if (fs.existsSync(target)) fs.chmodSync(target, 0o755);
      }
  }
});

test('reports the original failure and failed cleanup, then stops further trials', async (t) => {
  const { measure, tmpRoot } = fixture(t, 'early');
  const remove = fs.rmSync;
  const mock = t.mock.method(fs, 'rmSync', (dir, ...args) => {
    if (path.dirname(dir) === tmpRoot) throw new Error('private-sentinel');
    return remove(dir, ...args);
  });
  const report = await measure({ trials: 2 });
  mock.mock.restore();
  assert.equal(report.ok, false);
  assert.equal(report.trials.length, 1);
  assert.equal(report.trials[0].processExit.exitCode, 42);
  assert.ok(report.errors.includes('cleanup'));
  assert.doesNotMatch(JSON.stringify(report), /private-sentinel/);
});

test(
  'interrupt stops the owned process group and prevents a second trial',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { args, env, trace, clean } = fixture(t, 'tree');
    const child = spawn(process.execPath, [...args, '--trials', '2'], {
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    const exited = once(child, 'close');
    const deadline = Date.now() + 8000;
    while (
      !fs.existsSync(trace) &&
      child.exitCode === null &&
      Date.now() < deadline
    )
      await delay(20);
    child.kill('SIGINT');
    const [code] = await exited;
    const pids = JSON.parse(fs.readFileSync(trace, 'utf8'));
    for (const pid of pids) {
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    }
    assert.ok(code !== 0);
    const report = JSON.parse(output);
    assert.equal(report.ok, false);
    assert.equal(report.trials.length, 1);
    assert.ok(report.trials[0].processExit.verifiedDead);
    clean();
  },
);

test('a missing image produces safe failure JSON and nonzero exit', (t) => {
  const { root, run, clean } = fixture(t);
  const result = run('--image', path.join(root, 'private-sentinel'));
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout + result.stderr, /private-sentinel/);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.errors, ['image']);
  assert.equal(report.trials.length, 0);
  clean();
});

test(
  'an unverified process group blocks the next trial even after a clean direct exit',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { measure, clean } = fixture(t);
    const kill = process.kill;
    t.mock.method(process, 'kill', (pid, signal) =>
      pid < 0 ? true : kill(pid, signal),
    );
    const report = await measure({ trials: 2 });
    assert.equal(report.ok, false);
    assert.equal(report.trials.length, 1);
    assert.equal(report.trials[0].processExit.exitCode, 0);
    assert.equal(report.trials[0].processExit.verifiedDead, false);
    assert.ok(report.trials[0].errors.includes('unverified-exit'));
    clean();
  },
);

test('an input changed to a link between trials never reaches the second probe', async (t) => {
  const { imageDir, root, measure, clean } = fixture(t);
  const remove = fs.rmSync;
  let first = true;
  const mock = t.mock.method(fs, 'rmSync', (dir, ...args) => {
    if (first) {
      first = false;
      fs.symlinkSync(root, path.join(imageDir, 'external'), 'junction');
    }
    return remove(dir, ...args);
  });
  const report = await measure({ trials: 2 });
  mock.mock.restore();
  assert.equal(report.trials.length, 1);
  assert.deepEqual(report.errors, ['copy']);
  clean();
});

test('invalid timeouts cannot start a server', async (t) => {
  const { measure, clean } = fixture(t);
  const launch = t.mock.method(ChildProcess.prototype, 'spawn', () => {
    throw new Error('Unexpected server launch');
  });
  for (const options of [
    { startupTimeoutMs: -1 },
    { requestTimeoutMs: 2 ** 31 },
    { shutdownTimeoutMs: Infinity },
    { shutdownTimeoutMs: '100' },
    { startupTimeoutMs: 0.5 },
  ]) {
    const report = await measure(options);
    assert.equal(launch.mock.callCount(), 0);
    assert.deepEqual(report.errors, ['trial']);
    assert.deepEqual(report.trials, []);
    clean();
  }
});

test('reports a boot failure delivered on stderr after exit', async (t) => {
  const { measure, clean } = fixture(t, 'runtime-shutdown');
  const start = ChildProcess.prototype.spawn;
  t.mock.method(ChildProcess.prototype, 'spawn', function (options) {
    const result = start.call(this, options);
    const exited = once(this, 'exit');
    const chunks = [];
    this.stderr = this.stderr.pipe(
      new Transform({
        transform(chunk, encoding, done) {
          chunks.push(chunk);
          done();
        },
        flush(done) {
          exited.then(
            () => setTimeout(() => done(null, Buffer.concat(chunks)), 100),
            done,
          );
        },
      }),
    );
    return result;
  });
  const report = await measure();
  assert.equal(report.ok, false);
  const [trial] = report.trials;
  assert.equal(trial.processExit.verifiedDead, true);
  assert.equal(trial.requests.filter((r) => r.ok).length, 6);
  assert.deepEqual(trial.errors, ['runtime']);
  clean();
});

test('the programmatic entry point refuses zero trials', async (t) => {
  const { measure, clean } = fixture(t);
  await assert.rejects(measure({ trials: 0 }), /trials/);
  clean();
});
