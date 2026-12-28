import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  T3_MCP_PORT,
  assertPortNotReserved,
  avoidReservedPort,
} from '../../packages/server/src/lib/server/reservedPorts.js';
import { resolveDevPort } from '../next/dev-port.cjs';

const root = path.resolve(__dirname, '../..');
const REFUSAL = /port 3773 is reserved for T3 Code's MCP server; pick another/;

// Each child gets a shim that makes any listen() throw, so a regressed guard
// fails these tests without ever binding 3773 and taking T3 Code down.
let noBindShim: string;
beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reserved-ports-'));
  // Forward slashes: NODE_OPTIONS treats backslashes as escapes.
  noBindShim = path.join(dir, 'no-bind.cjs').split(path.sep).join('/');
  fs.writeFileSync(
    noBindShim,
    "require('node:net').Server.prototype.listen = () => { throw new Error('reserved-ports test: a bind was attempted'); };\n",
  );
});
afterAll(() =>
  fs.rmSync(path.dirname(noBindShim), { recursive: true, force: true }),
);

/** Runs a Node entry point with a 3773 port; it must exit non-zero before binding. */
function runWithPort(args: string[], env: Record<string, string>) {
  return spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env,
      HOSTNAME: '127.0.0.1',
      NODE_OPTIONS: `--require "${noBindShim}"`,
      ...env,
    },
  });
}

describe('reserved port helper', () => {
  it('refuses 3773 as a number or a string and names the source', () => {
    expect(T3_MCP_PORT).toBe(3773);
    expect(() => assertPortNotReserved(3773, 'PORT')).toThrow(
      /^PORT: port 3773 is reserved/,
    );
    expect(() => assertPortNotReserved('3773')).toThrow(REFUSAL);
  });

  it('passes every other port through unchanged', () => {
    for (const port of [1, 3600, 3617, 3772, 3774, 65535])
      expect(assertPortNotReserved(port)).toBe(port);
    expect(assertPortNotReserved('3687')).toBe('3687');
  });

  it('steps a derived default past 3773 and leaves others alone', () => {
    expect(avoidReservedPort(3773)).toBe(3774);
    expect(avoidReservedPort(3772)).toBe(3772);
    for (let pid = 0; pid < 2000; pid++)
      expect(avoidReservedPort(3700 + (pid % 1000))).not.toBe(3773);
  });
});

describe('every entry point that lets the caller choose a port refuses 3773', () => {
  it('npm run dev / run-dev --check-port (resolveDevPort)', () => {
    expect(() => resolveDevPort('3773')).toThrow(REFUSAL);
    expect(resolveDevPort('3774')).toBe(3774);
    const result = runWithPort(['scripts/next/run-dev.mjs', '--check-port'], {
      PORT: '3773',
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(REFUSAL);
  });

  it('server.js (npm start, standalone, Playwright webServer, relaunching wrapper)', () => {
    const result = runWithPort(['server.js'], {
      PORT: '3773',
      NODE_ENV: 'production',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/\[mp-boot\] PORT: port 3773 is reserved/);
    expect(result.stdout).not.toMatch(/Ready on|MEKSTATION_LISTENER_READY/);
  });

  // Loaded by the real Playwright CLI: Jest's environment cannot load
  // @playwright/test. The config throws while loading, before webServer runs.
  it('playwright.config.ts (MEKSTATION_E2E_PORT, webServer port)', () => {
    const result = runWithPort(
      [require.resolve('@playwright/test/cli'), 'test', '--list'],
      { MEKSTATION_E2E_PORT: '3773' },
    );
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(
      /MEKSTATION_E2E_PORT: port 3773 is reserved/,
    );
  });

  it('scripts/server/validate-multiplayer-packaged-socket.mjs (PORT)', () => {
    const script = 'scripts/server/validate-multiplayer-packaged-socket.mjs';
    const result = runWithPort([script], { PORT: '3773' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(REFUSAL);
  });
});

// Every file that reads a port variable or asks the OS for a port, with its
// disposition. A new reader fails here until it is guarded or explained.
const GUARDED: Record<string, RegExp> = {
  // Both servers: server.js and startApiServer.ts listen through it.
  'packages/server/src/lib/server/multiplayerHttpServer.js':
    /assertPortNotReserved\(\s*port,\s*'PORT',?\s*\)/,
  'playwright.config.ts':
    /assertPortNotReserved\(e2ePort, 'MEKSTATION_E2E_PORT'\)/,
  'scripts/next/run-dev.mjs': /resolveDevPort\(process\.env\.PORT\)/,
  'scripts/perf/standalone-runner.mjs': /return assertPortNotReserved\(port\)/,
  'scripts/server/validate-multiplayer-packaged-socket.mjs':
    /avoidReservedPort\(4200[\s\S]*assertPortNotReserved\(/,
  'e2e/campaign-two-device-drive.spec.ts':
    /assertPortNotReserved\(\s*process\.env\.MEKSTATION_E2E_SECOND_PORT/,
  'e2e/helpers/campaignJournalTwoProcess.ts':
    /assertPortNotReserved\(\s*process\.env\.MEKSTATION_E2E_SECOND_PORT/,
  // Loopback relay: upstream is the project baseURL that playwright.config.ts
  // guards, and the relay itself takes an OS ephemeral port (never 3773).
  'e2e/customizer-record-sheet-offline.spec.ts':
    /new URL\(info\.project\.use\.baseURL!\)[\s\S]*connect\(Number\(target\.port\), target\.hostname\)[\s\S]*relay\.listen\(0, '127\.0\.0\.1'\)/,
};
const EXEMPT: Record<string, string> = {
  'e2e/campaign-journal-two-process-convergence.spec.ts':
    'reads MEKSTATION_E2E_PORT only for a baseURL fallback; playwright.config.ts serves that port',
  'e2e/campaign-journal-two-process-privacy.spec.ts':
    'reads MEKSTATION_E2E_PORT only for a baseURL fallback; playwright.config.ts serves that port',
  'e2e/helpers/ownServer.ts':
    'listen(0) picks the port of the friend’s server; OS ephemeral ranges exclude 3773',
  'e2e/helpers/loopbackRelay.ts':
    'listen(0) for a relay in front of the server; OS ephemeral ranges exclude 3773',
  'e2e/helpers/unloadPositiveControl.ts':
    'listen(0) for its own stub observer, not the app; OS ephemeral ranges exclude 3773',
  'scripts/server/compare-servers.mjs':
    'listen(0) picks the port of each server it starts; OS ephemeral ranges exclude 3773',
  'scripts/playwright/run-ci-e2e.mjs':
    'adds the lane number to MEKSTATION_E2E_PORT and passes it on to playwright.config.ts, which refuses 3773',
  'scripts/qc/gm-two-player-campaign-core.cjs':
    'derives 20000-29999 and passes it as MEKSTATION_E2E_PORT to playwright.config.ts',
};
const PORT_READ =
  /process\.env\.PORT\b|env\.PORT\b|MEKSTATION_E2E_PORT|MEKSTATION_E2E_SECOND_PORT|listen\(0|listen\(\{ ?port: ?0/;

it('every port reader is guarded or has a recorded exemption', () => {
  const ls = spawnSync(
    'git',
    [
      'ls-files',
      'server.js',
      'packages/server/src/lib/server',
      'playwright*.config.ts',
      'scripts',
      'e2e',
      'desktop/electron',
    ],
    { cwd: root, encoding: 'utf8' },
  );
  expect(ls.status).toBe(0);
  const listed = ls.stdout.split('\n');
  const readers = listed.filter(
    (file) =>
      /\.(c|m)?(j|t)s$/.test(file) &&
      !/__tests__\/|\.test\./.test(file) &&
      PORT_READ.test(fs.readFileSync(path.join(root, file), 'utf8')),
  );
  expect(readers.length).toBeGreaterThan(0);
  for (const file of readers)
    expect(GUARDED[file] || EXEMPT[file] ? file : `unaudited: ${file}`).toBe(
      file,
    );
  for (const [file, pattern] of Object.entries(GUARDED))
    expect(fs.readFileSync(path.join(root, file), 'utf8')).toMatch(pattern);
});
