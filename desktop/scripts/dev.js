// Desktop development: compiles the app and watches its sources, starts the web
// app and opens Electron on it. `--no-web` uses a web app that already runs.
const childProcess = require('node:child_process');
const path = require('node:path');

const DESKTOP = path.resolve(__dirname, '..');
const ROOT = path.resolve(DESKTOP, '..');
const TSC = path.join(ROOT, 'node_modules', 'typescript7', 'bin', 'tsc');
const RUN_DEV = path.join(ROOT, 'scripts', 'next', 'run-dev.mjs');
// The Electron main process and its security policy name this port.
const PORT = '3600';
const PAGE = `http://localhost:${PORT}`;

const defaults = {
  spawn: childProcess.spawn,
  spawnSync: childProcess.spawnSync,
  fetch: globalThis.fetch,
  platform: process.platform,
  setTimer: setTimeout,
  exit: (code) => {
    process.exitCode = code;
  },
  env: process.env,
  signals: process,
  // Under Node, the electron package exports the path of its binary.
  electronPath: () => require('electron'),
  log: (message) => console.error(`[desktop dev] ${message}`),
};

/** Starts every part; resolves once Electron has started or all are stopped. */
async function runDev(args, overrides = {}) {
  const deps = { ...defaults, ...overrides };
  const { env, exit, log } = deps;
  if (args.some((arg) => arg !== '--no-web')) {
    log('Usage: node scripts/dev.js [--no-web]');
    return exit(1);
  }
  if (env.PORT !== undefined && env.PORT !== PORT) {
    log(`PORT=${env.PORT} is not supported: Electron only opens ${PAGE}.`);
    return exit(1);
  }
  const web = !args.includes('--no-web');
  const webEnv = { ...env, PORT };
  const electron = deps.electronPath();

  // Runs a Node script to its end; a failure is reported through `exit`.
  const succeeds = (nodeArgs, cwd, childEnv) => {
    const options = { cwd, env: childEnv, stdio: 'inherit' };
    const { status } = deps.spawnSync(process.execPath, nodeArgs, options);
    if (status !== 0) exit(status || 1);
    return status === 0;
  };
  // A foreign server on the port would otherwise be what Electron opens.
  if (web && !succeeds([RUN_DEV, '--check-port'], ROOT, webEnv)) return;
  if (!succeeds([TSC], DESKTOP, env)) return;

  const running = new Set();
  const abort = new AbortController();
  const stop = (code) => {
    if (abort.signal.aborted) return;
    abort.abort();
    for (const child of running) {
      // /T takes the whole tree: run-dev has the server as its own child.
      if (deps.platform === 'win32')
        deps.spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
        });
      else child.kill('SIGTERM');
    }
    exit(code);
  };
  // Starts a part whose end, for any reason, ends all the others.
  const start = (name, command, commandArgs, cwd, childEnv, exitCode) => {
    const options = { cwd, env: childEnv, stdio: 'inherit' };
    const child = deps.spawn(command, commandArgs, options);
    running.add(child);
    const ended = (code, reason) => {
      running.delete(child);
      if (!abort.signal.aborted) log(`${name} ended (${reason}).`);
      stop(exitCode(code));
    };
    child.once('exit', (code, signal) => ended(code, signal ?? `code ${code}`));
    child.once('error', (error) => ended(null, error.message));
  };

  deps.signals.on('SIGINT', () => stop(130));
  deps.signals.on('SIGTERM', () => stop(143));
  const failed = () => 1;
  const watch = [TSC, '--watch', '--preserveWatchOutput'];
  start('The compiler', process.execPath, watch, DESKTOP, env, failed);
  if (web)
    start('The web app', process.execPath, [RUN_DEV], ROOT, webEnv, failed);

  const answers = async () => {
    try {
      const init = { method: 'HEAD', signal: abort.signal };
      return (await deps.fetch(PAGE, init)).ok;
    } catch {
      return false;
    }
  };
  while (!abort.signal.aborted && !(await answers()))
    await new Promise((resolve) => deps.setTimer(resolve, 250));
  if (abort.signal.aborted) return;

  const electronEnv = { ...env, NODE_ENV: 'development' };
  const main = ['dist/electron/main.js'];
  const ownCode = (code) => code ?? 1;
  start('Electron', electron, main, DESKTOP, electronEnv, ownCode);
}

module.exports = { runDev };

if (require.main === module) {
  runDev(process.argv.slice(2)).catch((error) => {
    defaults.log(error.message);
    process.exitCode = 1;
  });
}
