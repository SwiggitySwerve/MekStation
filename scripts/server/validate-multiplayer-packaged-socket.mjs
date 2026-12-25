#!/usr/bin/env node

import { spawn, spawnSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

import {
  assertPortNotReserved,
  avoidReservedPort,
} from '../../packages/server/src/lib/server/reservedPorts.js';
import {
  SERVER_RUNTIME_BUNDLE_DIR,
  SERVER_RUNTIME_BUNDLES,
} from '../../packages/server/src/lib/server/serverRuntimeBundles.js';
import { locate } from '../lib/package-roots.cjs';
import { REPLAY_READER_VERSION } from '../lib/replay-reader-version.mjs';
import { rulesFingerprintOf } from '../next/build-identity.mjs';

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const PLAYER_ID_PREFIX = 'pid_';
const PLAYER_ID_BYTES = 20;

// Mirror of packages/play/src/lib/multiplayer/socketCredentialProtocol.ts. This is a
// bare-node ESM script with no TypeScript loader, so it cannot import
// the module — the same constraint that forced the server.js mirror,
// and it gets the same treatment: a duplicate plus
// scripts/__tests__/packagedSocketValidatorCredentialMirror.test.ts,
// which refuses to let the copies drift.
const WS_PROTOCOL_VERSION = 'mekstation.v1';
const WS_CREDENTIAL_PREFIX = 'mekstation.token.';

/** Rewrite standard base64 text into the subprotocol-safe alphabet. */
function toBase64Url(base64) {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The subprotocol list a client offers; version marker first. */
export function credentialProtocols(wireToken) {
  return [WS_PROTOCOL_VERSION, WS_CREDENTIAL_PREFIX + toBase64Url(wireToken)];
}

function getArg(name) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : null;
}

// 4200-4999 holds no port that fetch refuses to call; 4045 and 4190 are below it.
const defaultPort = avoidReservedPort(4200 + (process.pid % 800));
const port = assertPortNotReserved(
  Number.parseInt(process.env.PORT ?? String(defaultPort), 10),
  'PORT',
);
const host =
  process.env.HOSTNAME && process.env.HOSTNAME !== '0.0.0.0'
    ? process.env.HOSTNAME
    : '127.0.0.1';
const baseUrl = `http://${host}:${port}`;
const repoRoot = path.resolve(
  getArg('repo-root') ?? process.env.MEKSTATION_REPO_ROOT ?? process.cwd(),
);
const standaloneDirArg =
  getArg('standalone-dir') ?? process.env.MEKSTATION_STANDALONE_DIR ?? null;
const standaloneDir = standaloneDirArg
  ? path.resolve(standaloneDirArg)
  : path.join(repoRoot, '.next', 'standalone');
const electronNodeExe =
  getArg('electron-node-exe') ?? process.env.MEKSTATION_ELECTRON_NODE_EXE ?? '';
const startMode = standaloneDirArg
  ? electronNodeExe
    ? 'electron-node-standalone'
    : 'node-standalone'
  : 'npm-run-start';
const dbPath =
  process.env.MULTIPLAYER_DB_PATH ??
  path.join(os.tmpdir(), `mekstation-mp-packaged-${process.pid}.db`);

function bytesToBase58(bytes) {
  if (bytes.length === 0) return '';
  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros += 1;
  }
  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte);
  }
  const out = [];
  while (value > 0n) {
    out.push(BASE58_ALPHABET[Number(value % 58n)]);
    value /= 58n;
  }
  for (let i = 0; i < leadingZeros; i += 1) out.push(BASE58_ALPHABET[0]);
  return out.reverse().join('');
}

function derivePlayerId(publicKeyBytes) {
  return (
    PLAYER_ID_PREFIX + bytesToBase58(publicKeyBytes.slice(0, PLAYER_ID_BYTES))
  );
}

function toBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

function canonicalPayload({ playerId, issuedAt, expiresAt }) {
  return JSON.stringify({ expiresAt, issuedAt, playerId });
}

export async function issueWireToken() {
  const keyPair = await webcrypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  const publicKeyBytes = new Uint8Array(
    await webcrypto.subtle.exportKey('raw', keyPair.publicKey),
  );
  const playerId = derivePlayerId(publicKeyBytes);
  const nowMs = Date.now();
  const issuedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + 60 * 60 * 1000).toISOString();
  const signatureBytes = new Uint8Array(
    await webcrypto.subtle.sign(
      'Ed25519',
      keyPair.privateKey,
      new TextEncoder().encode(
        canonicalPayload({ playerId, issuedAt, expiresAt }),
      ),
    ),
  );
  const token = {
    playerId,
    issuedAt,
    expiresAt,
    publicKey: toBase64(publicKeyBytes),
    signature: toBase64(signatureBytes),
  };
  return {
    playerId,
    wireToken: Buffer.from(JSON.stringify(token), 'utf8').toString('base64'),
  };
}

function assertHydratedStandaloneServer() {
  const serverPath = path.join(standaloneDir, 'server.js');
  const httpServerPath = path.join(
    standaloneDir,
    'packages/server/src/lib/server/multiplayerHttpServer.js',
  );
  const configPath = path.join(standaloneDir, 'server.next-config.json');
  const wsPath = path.join(standaloneDir, 'node_modules', 'ws');
  const sourcePath = path.join(
    standaloneDir,
    locate(
      standaloneDir,
      'packages/server/src/lib/multiplayer/server/bindMultiplayerSocketConnection.ts',
    ),
  );
  const battleMechCatalogPath = path.join(
    standaloneDir,
    'public',
    'data',
    'units',
    'battlemechs',
    'index.json',
  );

  // Without these the server does not start.
  const prebuiltRuntimePaths = Object.values(SERVER_RUNTIME_BUNDLES).map(
    ({ output }) => path.join(standaloneDir, SERVER_RUNTIME_BUNDLE_DIR, output),
  );

  for (const filePath of [
    serverPath,
    httpServerPath,
    configPath,
    wsPath,
    sourcePath,
    battleMechCatalogPath,
    ...prebuiltRuntimePaths,
  ]) {
    if (!fs.existsSync(filePath)) {
      throw new Error(
        `Packaged multiplayer server is not hydrated; missing ${path.relative(
          repoRoot,
          filePath,
        )}. Run npm run build first or package the Electron app before validating unpacked resources.`,
      );
    }
  }

  const server = fs.readFileSync(serverPath, 'utf8');
  const httpServer = fs.readFileSync(httpServerPath, 'utf8');
  if (
    !server.includes('multiplayerHttpServer.js') ||
    !httpServer.includes('/api/multiplayer/socket') ||
    !httpServer.includes("server.on('upgrade'") ||
    !httpServer.includes('bindMultiplayerSocketConnection')
  ) {
    throw new Error(
      'Packaged server exists but does not contain multiplayer upgrade wiring.',
    );
  }
}

function captureServerOutput(child, label) {
  let output = '';
  const onData = (chunk) => {
    output += chunk.toString();
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('exit', (code, signal) => {
    output += `\n[validate] ${label} exited code=${code} signal=${signal}\n`;
  });
  return () => output;
}

async function waitForServer(child, getOutput) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(
        new Error(
          `Timed out waiting for packaged server readiness. Output:\n${getOutput()}`,
        ),
      );
    }, 60_000);

    const onData = (chunk) => {
      const output = getOutput() + chunk.toString();
      if (output.includes('Ready on')) {
        clearTimeout(timeout);
        resolve(output);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      clearTimeout(timeout);
      reject(
        new Error(
          `npm run start exited before readiness (code ${code}). Output:\n${getOutput()}`,
        ),
      );
    });
  });
}

async function createMatch(wireToken, playerId, getOutput) {
  let response;
  try {
    response = await fetch(`${baseUrl}/api/multiplayer/matches`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${wireToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        config: { mapRadius: 4, turnLimit: 5 },
        displayName: 'Packaged Socket Smoke Host',
        playerIds: [playerId],
        layout: '1v1',
      }),
    });
  } catch (error) {
    throw new Error(
      `Match create request failed: ${
        error instanceof Error ? error.message : String(error)
      }\nServer output:\n${getOutput()}`,
    );
  }
  const responseText = await response.text();
  let body;
  try {
    body = JSON.parse(responseText);
  } catch {
    throw new Error(
      `Match create returned malformed JSON (${response.status}): ${responseText.slice(
        0,
        500,
      )}\nServer output:\n${getOutput()}`,
    );
  }
  if (!response.ok) {
    throw new Error(
      `Match create failed (${response.status}): ${JSON.stringify(body)}`,
    );
  }
  return body;
}

async function openAndJoin(wsUrl, wireToken, playerId, matchId, getOutput) {
  // The credential rides Sec-WebSocket-Protocol, never the query string:
  // server.js refuses a URL-borne token outright (reason=token-in-url).
  const url = wsUrl;
  const messages = [];
  const clientTrace = [];
  const ws = new WebSocket(url, credentialProtocols(wireToken), {
    perMessageDeflate: false,
  });
  ws.once('open', () => {
    if (ws._socket) {
      ws._socket.on('end', () => {
        clientTrace.push('raw end');
      });
      ws._socket.on('close', (hadError) => {
        clientTrace.push(
          `raw close hadError=${hadError} destroyed=${ws._socket?.destroyed}`,
        );
      });
      ws._socket.on('error', (error) => {
        clientTrace.push(`raw error ${error.message}`);
      });
    }
  });

  try {
    const replayPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(
          new Error(
            `Timed out waiting for ReplayEnd. Messages:\n${JSON.stringify(
              messages,
              null,
              2,
            )}\nClient trace:\n${clientTrace.join(
              '\n',
            )}\nServer output:\n${getOutput()}`,
          ),
        );
      }, 20_000);

      ws.on('message', (raw) => {
        const parsed = JSON.parse(raw.toString());
        messages.push(parsed);
        if (parsed.kind === 'Close' || parsed.kind === 'Error') {
          clearTimeout(timeout);
          reject(
            new Error(
              `Socket failed with ${JSON.stringify(
                parsed,
                null,
                2,
              )}\nClient trace:\n${clientTrace.join(
                '\n',
              )}\nServer output:\n${getOutput()}`,
            ),
          );
          return;
        }
        if (parsed.kind === 'ReplayEnd') {
          clearTimeout(timeout);
          resolve();
        }
      });
      ws.once('close', (code, reason) => {
        clientTrace.push(`close code=${code} reason=${reason.toString()}`);
        clearTimeout(timeout);
        setTimeout(() => {
          reject(
            new Error(
              `Socket closed before ReplayEnd (${code} ${reason.toString()}). Messages:\n${JSON.stringify(
                messages,
                null,
                2,
              )}\nClient trace:\n${clientTrace.join(
                '\n',
              )}\nServer output:\n${getOutput()}`,
            ),
          );
        }, 500);
      });
      ws.once('error', (error) => {
        clearTimeout(timeout);
        setTimeout(() => {
          reject(
            new Error(
              `Socket errored before ReplayEnd: ${
                error instanceof Error ? error.message : String(error)
              }\nUrl: ${url}\nMessages:\n${JSON.stringify(
                messages,
                null,
                2,
              )}\nServer output:\n${getOutput()}`,
            ),
          );
        }, 500);
      });
    });
    // `replayPromise` is not awaited until after SessionJoin is sent, but
    // its own `ws.once('error')` timer is armed first and so fires first.
    // Without an inert handler a handshake failure rejects it while
    // nothing is attached — an unhandled rejection that kills the process
    // outright, skipping both `finally` blocks (which is how a failed run
    // left `.next` behind) and replacing the diagnostic with a bare
    // throw. The real rejection is still observed at `await` below; a
    // promise may carry any number of handlers.
    replayPromise.catch(() => {});

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Timed out opening WebSocket')),
        20_000,
      );
      ws.once('open', () => {
        clearTimeout(timeout);
        clientTrace.push('open');
        resolve();
      });
      ws.once('error', (error) => {
        clearTimeout(timeout);
        setTimeout(() => {
          reject(
            new Error(
              `Socket failed to open: ${
                error instanceof Error ? error.message : String(error)
              }\nUrl: ${url}\nClient trace:\n${clientTrace.join(
                '\n',
              )}\nServer output:\n${getOutput()}`,
            ),
          );
        }, 500);
      });
    });

    clientTrace.push(`send SessionJoin readyState=${ws.readyState}`);
    ws.send(
      JSON.stringify({
        kind: 'SessionJoin',
        matchId,
        ts: new Date().toISOString(),
        playerId,
        token: wireToken,
        lastSeq: 0,
        replayFidelityReaderMaxVersion: REPLAY_READER_VERSION,
        rulesFingerprint: rulesFingerprintOf(repoRoot),
      }),
      (error) => {
        clientTrace.push(
          error
            ? `send callback error ${error.message}`
            : `send callback ok readyState=${ws.readyState}`,
        );
      },
    );
    clientTrace.push('sent SessionJoin');
    await replayPromise;
  } finally {
    ws.close();
  }

  const kinds = messages.map((message) => message.kind);
  if (!kinds.includes('ReplayStart') || !kinds.includes('ReplayEnd')) {
    throw new Error(`Missing replay frames: ${kinds.join(', ')}`);
  }
  return kinds;
}

/**
 * API-SAME-HOST-1: the built, unflagged server refuses browser-mediated
 * cross-site traffic on the API and on the socket upgrade, and still serves
 * a same-host client. Throws on the first deviation.
 */
export async function assertSameHostGuard({
  hostname,
  port,
  getOutput = () => '',
}) {
  const loopback = `${hostname}:${port}`;
  const fail = (message) =>
    new Error(`same-host guard: ${message}\n${getOutput()}`);
  const call = (method, requestPath, headers, body) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        { host: hostname, port, method, path: requestPath, headers },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (text += chunk));
          res.on('end', () => resolve({ status: res.statusCode, text }));
        },
      );
      req.on('error', reject);
      req.end(body);
    });

  const rebound = await call('GET', '/api/health', { Host: 'evil.example' });
  if (rebound.status !== 403) {
    throw fail(`a rebinding Host on /api/health returned ${rebound.status}`);
  }
  const form = await call(
    'POST',
    '/api/vault/identity',
    {
      Host: loopback,
      Origin: 'http://evil.example',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    'displayName=attacker&password=attacker-chosen-pass',
  );
  if (form.status !== 403) {
    throw fail(
      `a cross-site form POST to /api/vault/identity returned ${form.status}`,
    );
  }
  const identity = await call('GET', '/api/vault/identity', { Host: loopback });
  if (identity.status !== 200) {
    throw fail(`a same-host identity read returned ${identity.status}`);
  }
  if (JSON.parse(identity.text).hasIdentity !== false) {
    throw fail('the refused cross-site POST created an identity');
  }
  // Next matches this target as /api/pilots/[id] and decodes the id to ../..
  // afterwards; the raw bytes are sent unnormalised.
  const encodedTarget = '/api/pilots/%2e%2e%2f%2e%2e';
  const encoded = await call('GET', encodedTarget, {
    Host: 'evil.example',
    Origin: 'http://evil.example',
  });
  if (encoded.status !== 403) {
    throw fail(
      `a rebinding Host on ${encodedTarget} returned ${encoded.status}`,
    );
  }
  const encodedSameHost = await call('GET', encodedTarget, { Host: loopback });
  if (encodedSameHost.status === 403) {
    throw fail(`a same-host request to ${encodedTarget} was refused`);
  }
  const page = await call('GET', '/', { Host: 'evil.example' });
  if (page.status === 403) {
    throw fail('a page route was refused for a foreign Host');
  }
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(
      `ws://${loopback}/api/multiplayer/socket?matchId=same-host-guard`,
      [WS_PROTOCOL_VERSION],
      { origin: 'http://evil.example', perMessageDeflate: false },
    );
    ws.once('open', () => {
      ws.terminate();
      reject(fail('an upgrade from a foreign Origin opened'));
    });
    ws.once('unexpected-response', (_req, res) => {
      res.resume();
      if (res.statusCode === 403) resolve();
      else reject(fail(`a foreign-Origin upgrade returned ${res.statusCode}`));
    });
    ws.once('error', reject);
  });
}

function resolveServerStart(npmExecutable) {
  if (!standaloneDirArg) {
    return {
      command: npmExecutable,
      args: ['run', 'start'],
      cwd: repoRoot,
      label: 'npm run start',
      shell: process.platform === 'win32',
    };
  }

  const serverPath = path.join(standaloneDir, 'server.js');
  if (electronNodeExe) {
    return {
      command: electronNodeExe,
      args: [serverPath],
      cwd: standaloneDir,
      label: `Electron Node standalone ${serverPath}`,
      shell: false,
    };
  }

  return {
    command: process.execPath,
    args: [serverPath],
    cwd: standaloneDir,
    label: `Node standalone ${serverPath}`,
    shell: false,
  };
}

async function startPackagedServer(npmExecutable) {
  const start = resolveServerStart(npmExecutable);
  const child = spawn(start.command, start.args, {
    cwd: start.cwd,
    env: {
      ...process.env,
      PORT: String(port),
      HOSTNAME: host,
      NODE_ENV: 'production',
      ...(electronNodeExe ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
      MULTIPLAYER_SOCKET_TRACE: '1',
      MULTIPLAYER_STORE: process.env.MULTIPLAYER_STORE ?? 'durable',
      MULTIPLAYER_DB_PATH: dbPath,
      DATABASE_PATH: dbPath,
    },
    shell: start.shell,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const getOutput = captureServerOutput(child, start.label);
  await waitForServer(child, getOutput);
  return { child, getOutput };
}

function stopServer(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
      stdio: 'ignore',
    });
    return;
  }
  child.kill('SIGTERM');
}

async function main() {
  assertHydratedStandaloneServer();

  const npmExecutable = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  let child = null;

  try {
    const firstServer = await startPackagedServer(npmExecutable);
    child = firstServer.child;
    const { wireToken, playerId } = await issueWireToken();
    const match = await createMatch(wireToken, playerId, firstServer.getOutput);
    await assertSameHostGuard({
      hostname: host,
      port,
      getOutput: firstServer.getOutput,
    });
    const kinds = await openAndJoin(
      match.wsUrl,
      wireToken,
      playerId,
      match.matchId,
      firstServer.getOutput,
    );
    stopServer(child);
    child = null;
    await delay(500);

    const restartedServer = await startPackagedServer(npmExecutable);
    child = restartedServer.child;
    const reconnectFrames = await openAndJoin(
      match.wsUrl,
      wireToken,
      playerId,
      match.matchId,
      restartedServer.getOutput,
    );

    console.log(
      JSON.stringify(
        {
          ok: true,
          packagedMultiplayerReachability: 'socket-upgrade-and-replay-ok',
          packagedRestartReconnect:
            'same-match-replay-after-process-restart-ok',
          startMode,
          startScript: standaloneDirArg
            ? electronNodeExe
              ? `${electronNodeExe} ${path.join(standaloneDir, 'server.js')}`
              : `${process.execPath} ${path.join(standaloneDir, 'server.js')}`
            : 'npm run start',
          standaloneDir,
          baseUrl,
          dbPath,
          matchId: match.matchId,
          roomCode: match.roomCode,
          frames: kinds,
          reconnectFrames,
        },
        null,
        2,
      ),
    );
  } finally {
    if (child) stopServer(child);
    await delay(100);
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        fs.rmSync(`${dbPath}${suffix}`, { force: true });
      } catch {
        // Best-effort cleanup only.
      }
    }
  }
}

if (
  process.argv[1] &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1])
)
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
