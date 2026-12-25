// Compares the built app with the server that runs without Next. Both start on
// copies of one seeded database and get the same requests; status, body and
// headers must agree. Then two players host, join and play a match over the
// WebSocket on each. Exits 1 on any difference that is not listed below.
//   npm run build && node scripts/server/build-api-server.mjs
//   node scripts/server/compare-servers.mjs [--app=<standalone dir>] [--verbose]

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { driveMatch } from './compare-servers-match.mjs';
import {
  readRequests,
  refusalRequests,
  testRouteRequests,
  writes,
} from './compare-servers-requests.mjs';
import {
  credentialProtocols,
  issueWireToken,
} from './validate-multiplayer-packaged-socket.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = (name) =>
  process.argv
    .find((value) => value.startsWith(`--${name}=`))
    ?.slice(name.length + 3);
const verbose = process.argv.includes('--verbose');
const appDir = path.resolve(arg('app') ?? path.join(root, '.next/standalone'));
const apiServer = path.join(
  root,
  'packages/server/out/server-runtime/api-server.cjs',
);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mekstation-compare-'));
const APP_REPORTS = path.join(appDir, 'simulation-reports');
const DATABASES = ['mekstation.db', 'matches.db'];
const children = new Set();
// True once main() has seen that APP_REPORTS did not exist before this run.
let reportsAreOurs = false;

// Records what the new server loads, to prove no Next or React module runs.
const LOADED = path.join(work, 'loaded.json');
const RECORDER = path.join(work, 'recorder.cjs');
fs.writeFileSync(
  RECORDER,
  `const Module = require('node:module'), fs = require('node:fs');
const load = Module._load, asked = new Set();
Module._load = function (request, ...rest) { asked.add(request); return load.call(this, request, ...rest); };
process.on('SIGUSR2', () => fs.writeFileSync(${JSON.stringify(LOADED)}, JSON.stringify({ asked: [...asked], files: Object.keys(require.cache) })));`,
);

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** Starts one server and resolves once it prints its READY line. */
async function start(kind, dataDir, extraEnv = {}) {
  const port = await freePort();
  const env = {
    ...process.env,
    ...extraEnv,
    PORT: String(port),
    HOSTNAME: '127.0.0.1',
    DATABASE_PATH: path.join(dataDir, DATABASES[0]),
    MULTIPLAYER_DB_PATH: path.join(dataDir, DATABASES[1]),
  };
  delete env.NODE_ENV;
  const args =
    kind === 'app'
      ? [path.join(appDir, 'server.js')]
      : ['--enable-source-maps', '--require', RECORDER, apiServer];
  const startedAt = performance.now();
  const child = spawn(process.execPath, args, {
    cwd: dataDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.add(child);
  const server = { kind, port, child, output: '', dataDir };
  const exited = new Promise((resolve) => child.once('exit', resolve));
  server.stop = async () => {
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(timer);
    children.delete(child);
  };
  await new Promise((resolve, reject) => {
    const take = (chunk) => {
      server.output += chunk;
      if (server.output.includes('MEKSTATION_LISTENER_READY')) resolve();
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.once('exit', (code) =>
      reject(new Error(`${kind} exited ${code}:\n${server.output}`)),
    );
  });
  server.readyMs = performance.now() - startedAt;
  return server;
}

function memoryMb(server) {
  const status = fs.readFileSync(`/proc/${server.child.pid}/status`, 'utf8');
  return Math.round(Number(/VmRSS:\s+(\d+)/.exec(status)[1]) / 1024);
}

/**
 * Sends one request. A server answers an oversized body before it is all sent
 * and closes, which can cut off the sending and lose the answer. It has done
 * nothing by then, so the request is sent again.
 */
async function send(server, request) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await sendOnce(server, request);
    } catch (error) {
      if (error.code !== 'EPIPE' || attempt === 5) throw error;
    }
  }
}

function sendOnce(server, { method = 'GET', url, body, raw, headers = {} }) {
  const payload =
    raw ?? (body === undefined ? undefined : JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port: server.port,
        method,
        path: url,
        agent: false,
        headers: {
          ...(payload === undefined
            ? {}
            : {
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(payload),
              }),
          ...Object.fromEntries(
            Object.entries(headers).map(([name, value]) => [
              name,
              String(value).replaceAll('{port}', server.port),
            ]),
          ),
        },
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json;
          try {
            json = JSON.parse(text);
          } catch {
            json = undefined;
          }
          resolve({
            status: response.statusCode,
            headers: response.headers,
            text,
            json,
          });
        });
      },
    );
    request.on('error', reject);
    request.end(payload);
  });
}

// Values each server makes for itself: ids, keys, times. A pair of them is
// accepted only when both have the same shape, and only as a one-to-one match
// for the whole run, so a wrong or mixed-up id still shows.
const SHAPES = [
  [/^\d{4}-\d\d-\d\dT[\d:.]+Z$/, 'time', false],
  [
    /^[\w-]*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    'id',
  ],
  [/^[a-z]+[-_]\d{13}[-_][a-z0-9]+$/, 'id'],
  [/^[A-Z0-9]{6}$/, 'room code'],
  [/^[A-Za-z0-9+/_=-]{16,}$/, 'key or token'],
  [/^mekstation:\/\/\S+$/, 'share link'],
];
const pairs = new Map();
const reversed = new Map();
const accepted = {};

function sameGeneratedValue(a, b, server) {
  if (typeof a === 'number' && typeof b === 'number') {
    const near = a > 1.7e12 && b > 1.7e12 && Math.abs(a - b) < 120_000;
    if (near) accepted.time = (accepted.time ?? 0) + 1;
    return near;
  }
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const moved = a
    .replaceAll(`:${server.app.port}`, `:${server.api.port}`)
    .replace(appDir, server.api.dataDir);
  if (moved === b) return true;
  const shape = SHAPES.find(([re]) => re.test(a) && re.test(b));
  if (!shape) {
    // Text that names a generated value, for example "Pilot <id> not found".
    let text = moved;
    for (const [from, to] of pairs) text = text.replaceAll(from, to);
    return text === b;
  }
  const [, name, unique = true] = shape;
  if (unique) {
    if ((pairs.get(a) ?? b) !== b || (reversed.get(b) ?? a) !== a) return false;
    pairs.set(a, b);
    reversed.set(b, a);
  }
  accepted[name] = (accepted[name] ?? 0) + 1;
  return true;
}

// What the health and performance routes say about their own process.
const OWN_STATE = /^\$\.(uptime|memoryUsage\.\w+|monotonicMs|memory\.\w+)$/;

/** Paths at which two JSON values differ. */
function differences(a, b, servers, at = '$') {
  if (OWN_STATE.test(at)) return [];
  if (Object.is(a, b)) return [];
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length)
    return a.flatMap((item, i) =>
      differences(item, b[i], servers, `${at}[${i}]`),
    );
  if (
    a &&
    b &&
    typeof a === 'object' &&
    typeof b === 'object' &&
    !Array.isArray(a) &&
    !Array.isArray(b)
  ) {
    const keys = Object.keys(a);
    if (keys.join() !== Object.keys(b).join())
      return [`${at}: keys ${keys} | ${Object.keys(b)}`];
    return keys.flatMap((key) =>
      differences(a[key], b[key], servers, `${at}.${key}`),
    );
  }
  return sameGeneratedValue(a, b, servers)
    ? []
    : [
        `${at}: ${JSON.stringify(a)?.slice(0, 160)} | ${JSON.stringify(b)?.slice(0, 160)}`,
      ];
}

// Headers that carry the connection or the clock, not the answer. The ETag is
// checked for presence, and for what it does through If-None-Match below.
const TRANSPORT = ['date', 'connection', 'keep-alive', 'transfer-encoding'];
const NO_GZIP =
  'every answer: no "Vary: Accept-Encoding", as nothing is compressed';
function headerDifferences(a, b, sameBody) {
  const skip = new Set(TRANSPORT);
  // The app sends some short errors in chunks, without a length.
  if (!sameBody || !a['content-length'] || !b['content-length'])
    skip.add('content-length');
  const names = new Set([...Object.keys(a), ...Object.keys(b)]);
  const found = [];
  for (const name of names) {
    if (skip.has(name)) continue;
    if (name === 'set-cookie') {
      // Same cookie and rules, each server's own secret.
      const rules = (value) => String(value).replace(/=[^;]+/, '');
      if (rules(a[name]) !== rules(b[name])) found.push('header set-cookie');
      continue;
    }
    const same =
      name === 'etag'
        ? Boolean(a.etag) === Boolean(b.etag)
        : String(a[name]) === String(b[name]);
    const onlyGzip =
      name === 'vary' &&
      String(a.vary).replace(/(, )?Accept-Encoding$/, '') === (b.vary ?? '');
    if (onlyGzip) known.set(NO_GZIP, []);
    else if (!same) found.push(`header ${name}: ${a[name]} | ${b[name]}`);
  }
  return found;
}

const problems = [];
const known = new Map();
let compared = 0;
const seen = [];
const note = ({ method = 'GET', url }, status) =>
  seen.push({ method, url, status });

/** Sends one request to both servers and records how the answers differ. */
async function compare(servers, app, api = app) {
  const [a, b] = await Promise.all([
    send(servers.app, app),
    send(servers.api, api),
  ]);
  compared += 1;
  const found = [];
  if (a.status !== b.status) found.push(`status ${a.status} | ${b.status}`);
  const bodies =
    a.json !== undefined && b.json !== undefined
      ? differences(a.json, b.json, servers)
      : a.text === b.text
        ? []
        : [`body ${a.text.slice(0, 80)} | ${b.text.slice(0, 80)}`];
  found.push(...bodies);
  found.push(...headerDifferences(a.headers, b.headers, a.text === b.text));
  const name = `${app.method ?? 'GET'} ${app.name ?? app.url.slice(0, 120)}`;
  if (found.length > 0) {
    if (app.known)
      known.set(app.known, [...(known.get(app.known) ?? []), name]);
    else problems.push(`${name}\n    ${found.slice(0, 6).join('\n    ')}`);
  }
  note(app, a.status);
  if (verbose)
    console.log(
      [
        `${found.length ? 'DIFF' : 'same'} ${a.status} ${name}`,
        a.status >= 400 ? ` ${a.text.slice(0, 140)}` : '',
        ...found.slice(0, 6).map((line) => `\n    ${line}`),
      ].join(''),
    );
  return [a, b];
}

/** Which route file answered a URL, by Next's own file naming. */
function routeCoverage() {
  const dir = path.join(root, 'src/pages/api');
  const files = fs
    .readdirSync(dir, { recursive: true })
    .map((file) => file.replaceAll(path.sep, '/'))
    .filter((file) => file.endsWith('.ts') && !file.includes('__tests__'));
  const routes = files
    .map((file) => ({
      file,
      pattern: new RegExp(
        `^/api/${file.replace(/(\/|^)index\.ts$|\.ts$/, '').replace(/\[\w+\]/g, '[^/]+')}/?$`,
      ),
    }))
    .sort((x, y) => x.file.split('[').length - y.file.split('[').length);
  const hit = new Map(files.map((file) => [file, []]));
  for (const { method, url, status } of seen) {
    const route = routes.find(({ pattern }) => pattern.test(url.split('?')[0]));
    if (route) hit.get(route.file).push([method, status]);
  }
  return hit;
}

function copyData(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const file of fs.readdirSync(from))
    if (/\.db(-wal|-shm)?$/.test(file))
      fs.copyFileSync(path.join(from, file), path.join(to, file));
}

async function main() {
  const startedAt = performance.now();
  for (const file of [path.join(appDir, 'server.js'), apiServer])
    if (!fs.existsSync(file))
      throw new Error(`missing ${file}; build it first`);
  if (fs.existsSync(APP_REPORTS))
    throw new Error(`${APP_REPORTS} exists; this check would mix with it`);
  reportsAreOurs = true;
  const dirs = Object.fromEntries(
    ['seed', 'app', 'api'].map((name) => [name, path.join(work, name)]),
  );
  fs.mkdirSync(dirs.seed);
  // The new server reads the catalog from <cwd>/public, as in a checkout.
  fs.mkdirSync(dirs.api);
  fs.symlinkSync(path.join(root, 'public'), path.join(dirs.api, 'public'));

  // Seed: the app alone writes one of everything.
  const guest = await issueWireToken();
  const seeder = await start('app', dirs.seed);
  const single = async (request) => {
    const answer = await send(seeder, request);
    if (verbose && answer.status >= 400)
      console.log(
        `seed ${answer.status} ${request.url} ${answer.text.slice(0, 200)}`,
      );
    return [answer, answer];
  };
  const [ids] = await writes(single, { suffix: 'seed', guest });
  await seeder.stop();
  copyData(dirs.seed, dirs.app);
  copyData(dirs.seed, dirs.api);
  if (fs.existsSync(APP_REPORTS))
    fs.cpSync(APP_REPORTS, path.join(dirs.api, 'simulation-reports'), {
      recursive: true,
    });

  const [app, api] = await Promise.all([
    start('app', dirs.app),
    start('api', dirs.api),
  ]);
  const servers = { app, api };
  const starts = { app: app.readyMs, api: api.readyMs };
  const idle = { app: memoryMb(app), api: memoryMb(api) };

  // Reads of the seeded data, then refusals, then writes with new ids.
  for (const request of readRequests(ids)) await compare(servers, request);
  for (const request of refusalRequests(ids)) await compare(servers, request);
  await writes((a, b) => compare(servers, a, b), { suffix: 'both', guest });

  // The ETag's value differs, its effect must not.
  for (const server of [app, api]) {
    const url = '/api/database-version?main=1&matches=1';
    const { headers } = await send(server, { url });
    const again = await send(server, {
      url,
      headers: { 'if-none-match': headers.etag },
    });
    if (again.status !== 304 || again.text !== '')
      problems.push(`${server.kind}: If-None-Match answered ${again.status}`);
  }

  const match = [];
  for (const server of [app, api])
    match.push(
      await driveMatch({
        port: server.port,
        send: async (request) => {
          const answer = await send(server, request);
          note(request, answer.status);
          return answer;
        },
        credentialProtocols,
        issueWireToken,
      }),
    );
  if (JSON.stringify(match[0]) !== JSON.stringify(match[1]))
    problems.push(
      `WebSocket match\n    ${JSON.stringify(match[0])}\n    ${JSON.stringify(match[1])}`,
    );

  const busy = { app: memoryMb(app), api: memoryMb(api) };
  api.child.kill('SIGUSR2');
  for (let i = 0; i < 100 && !fs.existsSync(LOADED); i += 1)
    await new Promise((resolve) => setTimeout(resolve, 20));
  const { asked, files } = JSON.parse(fs.readFileSync(LOADED, 'utf8'));
  const pageModule = /(^|\/node_modules\/)(next|react|react-dom|@next)(\/|$)/;
  const pageModules = [...asked, ...files].filter((name) =>
    pageModule.test(name),
  );
  if (pageModules.length > 0)
    problems.push(`page code loaded: ${pageModules.join(', ')}`);
  await Promise.all([app.stop(), api.stop()]);

  // Once more in browser-test mode, for the routes only that mode answers.
  const testMode = {
    NEXT_PUBLIC_E2E_MODE: 'true',
    PLAYWRIGHT_E2E_RUN_ID: 'compare',
  };
  const [testApp, testApi] = await Promise.all([
    start('app', dirs.app, testMode),
    start('api', dirs.api, testMode),
  ]);
  for (const request of testRouteRequests())
    await compare({ app: testApp, api: testApi }, request);
  await Promise.all([testApp.stop(), testApi.stop()]);

  const coverage = [...routeCoverage()];
  const never = coverage.filter(([, hits]) => hits.length === 0);
  const noSuccess = coverage.filter(
    ([, hits]) => hits.length > 0 && !hits.some(([, status]) => status < 300),
  );
  console.log(
    JSON.stringify(
      {
        requestsCompared: compared,
        routes: coverage.length,
        routesNeverAsked: never.map(([file]) => file),
        routesNeverAnswered2xx: noSuccess.map(
          ([file, hits]) =>
            `${file} (${[...new Set(hits.map(([, status]) => status))].join(' ')})`,
        ),
        generatedValuesAccepted: accepted,
        knownDifferences: Object.fromEntries(known),
        webSocket: match[1],
        packagesLoaded: [
          ...new Set(
            files
              .map(
                (file) => /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(file)?.[1],
              )
              .filter(Boolean),
          ),
        ],
        pageModulesLoaded: pageModules.length,
        readyMs: starts,
        memoryMbAtStart: idle,
        memoryMbAfterRun: busy,
        seconds: Math.round((performance.now() - startedAt) / 1000),
      },
      null,
      2,
    ),
  );
  if (problems.length > 0) {
    console.error(
      `${problems.length} differences (app | server without Next):\n  ${problems.join('\n  ')}`,
    );
    process.exitCode = 1;
  } else console.log('No unlisted differences.');
}

try {
  await main();
} finally {
  for (const child of children) child.kill('SIGKILL');
  fs.rmSync(work, { recursive: true, force: true });
  // A refused run leaves the reports of earlier use of the app alone.
  if (reportsAreOurs) fs.rmSync(APP_REPORTS, { recursive: true, force: true });
}
