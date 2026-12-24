#!/usr/bin/env node
/**
 * Start the unpacked packaged app and check that it works, then stop it.
 *
 * The app runs with a fresh temporary user-data folder. The check passes when
 * its server answers /api/health, its window shows a page of that server
 * titled MekStation, it used the temporary folder, it quits when asked and
 * nothing answers on its port afterwards. On failure the app's output is
 * printed. The window is read from Chromium's DevTools target list, on a
 * loopback port that only this run opens (--remote-debugging-port); the app
 * and its sandbox run as packaged.
 *
 * Run it on a hosted runner: the app serves on its fixed port 3001.
 *
 * Usage: node scripts/smoke-packaged-app.js [--output-dir=release]
 */

const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

/** The port the packaged app gives its server (electron/main.window.ts). */
const APP_PORT = 3001;
const TIMEOUT_MS = 240_000;
const STOP_TIMEOUT_MS = 30_000;
const POLL_MS = 500;
const REQUEST_TIMEOUT_MS = 5_000;
const LOG_LIMIT = 200_000;

/** The packaged executable electron-builder left under its output folder. */
function findExecutable(
  releaseDir,
  platform = process.platform,
  arch = process.arch,
) {
  const mac = (folder) =>
    path.join(folder, 'MekStation.app', 'Contents', 'MacOS', 'MekStation');
  const candidates = {
    win32: [path.join('win-unpacked', 'MekStation.exe')],
    linux: [path.join('linux-unpacked', 'mekstation-desktop')],
    darwin: [mac(arch === 'arm64' ? 'mac-arm64' : 'mac'), mac('mac-universal')],
  }[platform];
  const found = candidates
    ?.map((file) => path.join(releaseDir, file))
    .find((file) => fs.existsSync(file));
  if (!found) {
    throw new Error(
      `No packaged app for ${platform} ${arch} under ${releaseDir}`,
    );
  }
  return found;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether anything accepts a connection on the loopback port. */
function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    const settle = (inUse) => {
      socket.destroy();
      resolve(inUse);
    };
    socket.once('connect', () => settle(true));
    socket.once('error', () => settle(false));
  });
}

async function get(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  return { ok: response.ok, body: await response.text() };
}

/** The loaded app page among the window's DevTools targets, if any. */
async function loadedPage(userData, origin) {
  const [devtoolsPort] = fs
    .readFileSync(path.join(userData, 'DevToolsActivePort'), 'utf8')
    .split('\n');
  const { body } = await get(`http://127.0.0.1:${devtoolsPort}/json/list`);
  return JSON.parse(body).find(
    (target) =>
      target.type === 'page' &&
      target.url.startsWith(`${origin}/`) &&
      target.title.includes('MekStation'),
  );
}

/** Ends the app and everything it started, without asking. */
function kill(child) {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
    });
    return;
  }
  try {
    // The app leads its own process group, which holds its server.
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // The whole group is already gone.
  }
}

/** Asks the app to quit, as a person or the system would. */
function askToQuit(child) {
  // Windows has no SIGTERM: taskkill without /F closes the app's window.
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid)], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
}

/**
 * Runs the check described at the top of this file, and throws when it fails.
 * `args`, `env` and `port` exist for the tests.
 */
async function smokeTest({
  executable,
  args = [],
  env = process.env,
  port = APP_PORT,
  timeoutMs = TIMEOUT_MS,
  stopTimeoutMs = STOP_TIMEOUT_MS,
  print = console.log,
}) {
  if (await portInUse(port)) {
    throw new Error(`Port ${port} is already in use before the app started`);
  }
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mekstation-smoke-'));
  const childEnv = {
    ...env,
    // No update offer in the way, and no request to GitHub: nothing listens here.
    MEKSTATION_UPDATE_FEED_BASE_URL: 'http://127.0.0.1:9',
  };
  // Each of these would change what the packaged app does or which data it opens.
  for (const name of [
    'ELECTRON_RUN_AS_NODE',
    'NODE_ENV',
    'DATABASE_PATH',
    'MULTIPLAYER_DB_PATH',
  ]) {
    delete childEnv[name];
  }

  let log = '';
  let exit = null;
  const child = spawn(
    executable,
    [...args, `--user-data-dir=${userData}`, '--remote-debugging-port=0'],
    { env: childEnv, detached: process.platform !== 'win32' },
  );
  const collect = (data) => {
    log = (log + data).slice(-LOG_LIMIT);
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  child.once('error', (error) => {
    exit = { reason: `could not start: ${error.message}` };
  });
  child.once('exit', (code, signal) => {
    exit = { code, reason: `code ${code}, signal ${signal}` };
  });

  const deadline = Date.now() + timeoutMs;
  const waitFor = async (what, ready) => {
    for (;;) {
      if (exit) {
        throw new Error(
          `The app exited before the check passed (${exit.reason})`,
        );
      }
      // Not there yet: the server is not listening, or the file is not written.
      if (await ready().catch(() => false)) return;
      if (Date.now() > deadline) {
        throw new Error(
          `The check timed out after ${timeoutMs / 1000} s waiting for ${what}`,
        );
      }
      await delay(POLL_MS);
    }
  };

  const origin = `http://127.0.0.1:${port}`;
  try {
    await waitFor(
      '/api/health',
      async () => (await get(`${origin}/api/health`)).ok,
    );
    print('[smoke-packaged-app] The server answers /api/health.');
    await waitFor('the window to load the app', () =>
      loadedPage(userData, origin),
    );
    print('[smoke-packaged-app] The window loaded the app.');
    // The app makes this folder before it starts its server.
    if (!fs.existsSync(path.join(userData, 'data'))) {
      throw new Error('The app did not use the temporary user-data folder');
    }

    askToQuit(child);
    const stopBy = Date.now() + stopTimeoutMs;
    while (!exit && Date.now() < stopBy) await delay(POLL_MS / 5);
    if (!exit) {
      throw new Error(`The app did not quit within ${stopTimeoutMs / 1000} s`);
    }
    if (exit.code !== 0) {
      throw new Error(`The app did not quit cleanly (${exit.reason})`);
    }
    // The server is told to stop as the app quits; give it a moment to close.
    while ((await portInUse(port)) && Date.now() < stopBy) await delay(POLL_MS);
    if (await portInUse(port)) {
      throw new Error(`Port ${port} still answers after the app quit`);
    }
    print('[smoke-packaged-app] The app quit and its server stopped.');
  } catch (error) {
    print(`[smoke-packaged-app] The app's output:\n${log || '(none)'}`);
    throw error;
  } finally {
    kill(child);
    try {
      fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5 });
    } catch (error) {
      // Windows can hold a file briefly after the app ends; the runner is thrown away.
      print(`[smoke-packaged-app] Left ${userData}: ${error.message}`);
    }
  }
}

async function main(argv) {
  const outputDir =
    argv.find((arg) => arg.startsWith('--output-dir='))?.split('=')[1] ??
    'release';
  const executable = findExecutable(path.resolve(__dirname, '..', outputDir));
  console.log(`[smoke-packaged-app] Starting ${executable}`);
  await smokeTest({ executable });
  console.log('[smoke-packaged-app] OK');
}

module.exports = { findExecutable, smokeTest };

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`[smoke-packaged-app] Failed: ${error.message}`);
    process.exit(1);
  });
}
