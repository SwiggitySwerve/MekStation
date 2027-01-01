import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { locate } from '../lib/package-roots.cjs';

// A standalone server that compiled its TypeScript through tsx at start spent
// 23 s on about 1,100 modules idle and missed the 120 s readiness window under
// CPU load (W1.2-mpbootfirst). Hydration now prebuilds what server.js loads;
// each bundle must load with every run-time TypeScript load refused and expose
// exactly what server.js reads from it.

const repoRoot = path.resolve(__dirname, '..', '..');
const NODE = process.execPath;
const bundlerUrl = pathToFileURL(
  path.join(repoRoot, 'scripts/next/server-runtime-bundle.mjs'),
).href;
const discoveryUrl = pathToFileURL(
  path.join(repoRoot, 'scripts/next/runtime-packages.mjs'),
).href;
const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Fails the child on any tsx or .ts/.tsx load, the run-time compile path.
const REFUSE_TS = String.raw`
const Module = require('node:module');
const load = Module._load;
Module._load = function (request, ...rest) {
  if (/^tsx(\/|$)/.test(request) || /\.tsx?$/.test(request))
    throw new Error('run-time TypeScript load: ' + request);
  return load.call(this, request, ...rest);
};`;

// The written bundles, and the bundles' package requests that runtime package
// discovery (which follows server.js's literal requires) did not find.
function buildBundles(imageDir: string): {
  files: string[];
  externals: string[];
  undiscovered: string[];
} {
  const result = spawnSync(
    NODE,
    [
      '--input-type=module',
      '-e',
      `import { bundleServerRuntime } from ${JSON.stringify(bundlerUrl)};
       import { discoverRuntimeRequests, runtimeLoaders } from ${JSON.stringify(discoveryUrl)};
       const { files, externals } = await bundleServerRuntime(${JSON.stringify(repoRoot)}, ${JSON.stringify(imageDir)});
       const discovered = await discoverRuntimeRequests(${JSON.stringify(repoRoot)}, runtimeLoaders);
       const undiscovered = externals.filter((request) => !discovered.includes(request));
       console.log(JSON.stringify({ files, externals, undiscovered }));`,
    ],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout);
}

function exportTypes(bundle: string): Record<string, string> {
  const result = spawnSync(
    NODE,
    [
      '-e',
      `${REFUSE_TS}
       const loaded = require(${JSON.stringify(bundle)});
       console.log(JSON.stringify(Object.fromEntries(
         Object.keys(loaded).sort().map((key) => [key, typeof loaded[key]]))));`,
    ],
    {
      // Packages stay external; the image ships them, this checkout stands in.
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, NODE_PATH: path.join(repoRoot, 'node_modules') },
    },
  );
  expect(result.stderr).not.toContain('run-time TypeScript load');
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout.trim().split('\n').pop() ?? '{}');
}

// The smallest standalone layout server.js accepts: its config file, a .next
// directory, the CommonJS helpers it requires from src/, and stub bundles.
function writeStandaloneLayout(imageDir: string): void {
  fs.copyFileSync(
    path.join(repoRoot, 'server.js'),
    path.join(imageDir, 'server.js'),
  );
  fs.writeFileSync(
    path.join(imageDir, 'server.next-config.json'),
    '{"env":{"CATALOG_FINGERPRINT":"catalog-of-this-build"}}',
  );
  fs.mkdirSync(path.join(imageDir, '.next'));
  for (const helper of [
    'devClientMiddlewareManifest.js',
    'multiplayerHttpServer.js',
    'reservedPorts.js',
    'serverRuntimeBundles.js',
    'socketCredential.js',
  ]) {
    const file = locate(repoRoot, `src/lib/server/${helper}`);
    const target = path.join(imageDir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, file), target);
  }
  const bundles = path.join(imageDir, 'server-runtime');
  fs.mkdirSync(bundles);
  fs.writeFileSync(
    path.join(bundles, 'same-host-guard.cjs'),
    "exports.SAME_HOST_REFUSAL_ERROR = 'refused'; exports.evaluateEntryRequest = () => ({ ok: true }); exports.isApiRequestTarget = () => false;",
  );
  fs.writeFileSync(
    path.join(bundles, 'multiplayer-runtime.cjs'),
    [
      "exports.bootstrapMultiplayerServer = async () => { console.log('PREBUILT_RUNTIME_BOOTSTRAPPED', process.env.CATALOG_FINGERPRINT); };",
      'exports.bindMultiplayerSocketConnection = async () => ({});',
      'exports.bindCampaignSyncConnection = async () => ({});',
      'exports.createCampaignSessionMembershipPort = () => ({});',
      'exports.clearStaleE2EFaultSentinels = () => 0;',
      'exports.getSQLiteService = () => ({ initialize() {} });',
    ].join('\n'),
  );
  fs.writeFileSync(
    path.join(bundles, 'solo-start.cjs'),
    [
      "exports.startWithoutMatchServer = async () => process.env.SHARED_GAME_WAITS !== '1';",
      'exports.attachLateHomeDoor = (load) => { globalThis.loadMatchServer = load; };',
      'exports.battlesPutOff = exports.battlesBeforeApiRequest = () => [];',
    ].join('\n'),
  );
  // Next is not under test: a stub that prepares at once and answers 200, after
  // loading the match server when it is asked to.
  fs.writeFileSync(
    path.join(imageDir, 'preload.cjs'),
    `${REFUSE_TS}
     const loadNext = Module._load;
     Module._load = function (request, ...rest) {
       if (request === 'next') return () => ({
         prepare: async () => {},
         getUpgradeHandler: () => null,
         getRequestHandler: () => async (req, res) => {
           if (req.url !== '/load') return res.end('next');
           await globalThis.loadMatchServer().then(
             () => res.end('loaded'), (error) => res.end(error.message));
         },
       });
       return loadNext.call(this, request, ...rest);
     };`,
  );
}

// Starts server.js in imageDir until it prints READY or exits by itself.
// `exitCode` is null when the server was still running and had to be stopped.
// `whenReady` runs against the listening server before that.
async function bootStandalone(
  imageDir: string,
  extraEnv: Record<string, string> = {},
  whenReady: (origin: string) => Promise<void> = async () => {},
): Promise<{ output: string; exitCode: number | null }> {
  // A standalone server exits unless it binds exactly the configured port.
  const port = await new Promise<number>((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() =>
        resolve(typeof address === 'object' && address ? address.port : 0),
      );
    });
  });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOSTNAME: '127.0.0.1',
    PORT: String(port),
    NODE_PATH: path.join(repoRoot, 'node_modules'),
    ...extraEnv,
  };
  delete env.MEKSTATION_FAULT_CONTROLS;
  delete env.npm_lifecycle_event;
  const child = spawn(NODE, ['--require', './preload.cjs', 'server.js'], {
    cwd: imageDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const exited = new Promise<number | null>((resolve) =>
    child.on('exit', resolve),
  );
  let exitCode: number | null = null;
  try {
    await new Promise<void>((resolve) => {
      const poll = setInterval(() => {
        exitCode = child.exitCode;
        if (output.includes('Ready on') || exitCode !== null) {
          clearInterval(poll);
          resolve();
        }
      }, 50);
    });
    if (exitCode === null) await whenReady(`http://127.0.0.1:${port}`);
    exitCode = child.exitCode;
  } finally {
    child.kill();
    await exited;
  }
  return { output, exitCode };
}

function makeStandaloneLayout(): string {
  const imageDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'mekstation-standalone-boot-'),
  );
  tempRoots.push(imageDir);
  writeStandaloneLayout(imageDir);
  return imageDir;
}

describe('prebuilt standalone server runtime', () => {
  it('boots a standalone server.js from the prebuilt bundles without tsx', async () => {
    const { output, exitCode } = await bootStandalone(makeStandaloneLayout(), {
      SHARED_GAME_WAITS: '1',
    });

    expect(exitCode).toBeNull();
    expect(output).toContain('Ready on');
    // With the values of its build, which the match record names.
    expect(output).toContain(
      'PREBUILT_RUNTIME_BOOTSTRAPPED catalog-of-this-build',
    );
    expect(output).not.toContain('runtime load failed');
    expect(output).not.toContain('run-time TypeScript load');
    expect(output).not.toContain('prebuilt server runtime missing');
  }, 60_000);

  it('boots without the multiplayer runtime when no shared game waits', async () => {
    const { output, exitCode } = await bootStandalone(makeStandaloneLayout());

    expect(exitCode).toBeNull();
    expect(output).toContain('Ready on');
    expect(output).not.toContain('PREBUILT_RUNTIME_BOOTSTRAPPED');
    expect(output).not.toContain('failed');
  }, 60_000);

  // The runtime too, although a solo start does not load it.
  it.each(['multiplayer-runtime.cjs', 'solo-start.cjs', 'same-host-guard.cjs'])(
    'stops a standalone image without its %s',
    async (bundle) => {
      const imageDir = makeStandaloneLayout();
      const missing = path.join(imageDir, 'server-runtime', bundle);
      fs.rmSync(missing);

      const { output, exitCode } = await bootStandalone(imageDir);

      expect(output).toContain(
        `[mp-boot] prebuilt server runtime missing: ${missing}. This copy of the app is damaged`,
      );
      expect(output).not.toContain('run-time TypeScript load');
      expect(output).not.toContain('PREBUILT_RUNTIME_BOOTSTRAPPED');
      expect(exitCode).toBe(1);
    },
    60_000,
  );

  // The solo player's game must not end because somebody else could not join.
  it('stays up when the runtime goes missing after the start, and tries again', async () => {
    const imageDir = makeStandaloneLayout();
    const runtime = path.join(
      imageDir,
      'server-runtime',
      'multiplayer-runtime.cjs',
    );
    const answers: string[] = [];

    const { output, exitCode } = await bootStandalone(
      imageDir,
      {},
      async (origin) => {
        const ask = (url: string) =>
          new Promise<void>((resolve, reject) => {
            http
              .get(origin + url, (res) => {
                let body = '';
                res.on('data', (chunk) => (body += chunk));
                res.on('end', () => {
                  answers.push(body);
                  resolve();
                });
              })
              .on('error', reject);
          });
        fs.renameSync(runtime, `${runtime}.away`);
        await ask('/load');
        await ask('/');
        fs.renameSync(`${runtime}.away`, runtime);
        await ask('/load');
      },
    );

    expect(answers).toEqual([
      expect.stringContaining('prebuilt server runtime missing'),
      'next',
      'loaded',
    ]);
    expect(output).toContain('PREBUILT_RUNTIME_BOOTSTRAPPED');
    expect(exitCode).toBeNull();
  }, 60_000);

  it('loads the same-host guard and the multiplayer runtime without compiling TypeScript', () => {
    const imageDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'mekstation-server-runtime-'),
    );
    tempRoots.push(imageDir);

    const { files: written, externals, undiscovered } = buildBundles(imageDir);

    // Hydration refuses an image whose bundles import a package discovery
    // missed; the real entries must never trip that.
    expect(externals.length).toBeGreaterThan(0);
    expect(undiscovered).toEqual([]);
    expect(written.map((file) => path.relative(imageDir, file))).toEqual([
      path.join('server-runtime', 'same-host-guard.cjs'),
      path.join('server-runtime', 'solo-start.cjs'),
      path.join('server-runtime', 'multiplayer-runtime.cjs'),
    ]);
    expect(exportTypes(written[0])).toMatchObject({
      SAME_HOST_REFUSAL_ERROR: 'string',
      evaluateEntryRequest: 'function',
    });
    expect(exportTypes(written[1])).toEqual({
      attachLateHomeDoor: 'function',
      battlesBeforeApiRequest: 'function',
      battlesNamed: 'function',
      battlesPutOff: 'function',
      startWithoutMatchServer: 'function',
      watchTurnedOff: 'function',
    });
    // What it is there to leave out: the match store brings the engine along.
    const soloStart = fs.readFileSync(written[1], 'utf8');
    expect(soloStart).toContain('matchServerWork.ts');
    expect(soloStart).not.toMatch(/DurableMatchStore\.ts|ServerMatchHost\.ts/);
    expect(exportTypes(written[2])).toEqual({
      attachHomeDoor: 'function',
      bindCampaignSyncConnection: 'function',
      bindMultiplayerSocketConnection: 'function',
      bootstrapMultiplayerServer: 'function',
      clearStaleE2EFaultSentinels: 'function',
      createCampaignSessionMembershipPort: 'function',
      finishHostedWork: 'function',
      finishPutOffBattles: 'function',
      getSQLiteService: 'function',
      recoverPutOffBattle: 'function',
      watchTurnedOff: 'function',
    });
  }, 180_000);
});
