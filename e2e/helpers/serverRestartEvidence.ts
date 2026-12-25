/**
 * Proof that a server-killing scenario really restarted the server.
 *
 * WHY: the server-killing specs (E2E-01/02, E2E-05/06, E2E-15) wait for
 * the relaunch by polling an HTTP route for a 200. That poll passes at once
 * when nothing died, and their other assertions are also satisfied by a
 * normal commit, so a death that never fired (a fault seam missing on a
 * commit path, a fault that was not armed) left them green. When the
 * journal first led a match, E2E-01/02's host death never fired, and they passed
 * "survives restart" without a restart.
 *
 * HOW: `/api/health` reports `timestamp` and `uptime`, where `uptime`
 * counts from that route module's load in the serving process. Their
 * difference is when the serving process started, which moves forward only
 * when a new process answers. Read it before arming the death; after the
 * relaunch it must have moved forward. No product or relauncher change.
 */

import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';

/** When the process answering `/api/health` started (ms since epoch). */
export async function readServerStartMs(
  request: APIRequestContext,
): Promise<number> {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    timestamp: string;
    uptime: number;
  };
  return Date.parse(body.timestamp) - body.uptime * 1000;
}

/**
 * Assert the server process was replaced since `startedBefore` was read.
 * `uptime` is whole seconds, so without a restart two readings agree within
 * a second; a restart moves the start time forward by the death-to-relaunch
 * interval, several seconds in practice.
 */
export async function expectServerRestarted(
  request: APIRequestContext,
  startedBefore: number,
): Promise<void> {
  await expect
    .poll(async () => (await readServerStartMs(request)) - startedBefore, {
      message: 'the scenario must kill and restart the server process',
      timeout: 30_000,
    })
    .toBeGreaterThan(1500);
}

/**
 * Wait for a server that is dying or coming back: unlike
 * `expectServerRestarted`, a refused connection counts as "not yet".
 */
export async function awaitServerRestart(
  request: APIRequestContext,
  startedBefore: number,
): Promise<void> {
  await expect
    .poll(
      () =>
        readServerStartMs(request).then(
          (started) => started - startedBefore,
          () => 0,
        ),
      { message: 'the server process must be replaced', timeout: 90_000 },
    )
    .toBeGreaterThan(1500);
}

/** A /proc file of a process, or nothing when it is gone or not ours. */
function procFile(pid: string, name: string): string {
  try {
    return readFileSync(`/proc/${pid}/${name}`, 'utf8');
  } catch {
    return '';
  }
}

/**
 * Kill this run's server at once (SIGKILL, as a crash or power cut would) and
 * wait for scripts/e2e/relaunching-server.mjs to start a new one. Only the
 * child of the wrapper carrying this run's id is killed, found through /proc
 * (Linux); without such a wrapper the call fails.
 */
export async function killAndRelaunchServer(
  request: APIRequestContext,
): Promise<void> {
  const run = `PLAYWRIGHT_E2E_RUN_ID=${process.env.PLAYWRIGHT_E2E_RUN_ID}`;
  const pids = readdirSync('/proc').filter((entry) => /^\d+$/.test(entry));
  const wrappers = new Set(
    pids.filter(
      (pid) =>
        procFile(pid, 'cmdline')
          .split('\0')[1]
          ?.endsWith('relaunching-server.mjs') &&
        procFile(pid, 'environ').split('\0').includes(run),
    ),
  );
  const servers = pids.filter((pid) =>
    wrappers.has(/^PPid:\s+(\d+)$/m.exec(procFile(pid, 'status'))?.[1] ?? ''),
  );
  expect(
    servers,
    'the server must run under scripts/e2e/relaunching-server.mjs',
  ).toHaveLength(1);
  const startedBefore = await readServerStartMs(request);
  process.kill(Number(servers[0]), 'SIGKILL');
  await awaitServerRestart(request, startedBefore);
}

/**
 * A slow restart can outlast the lobby's automatic retries. Use the
 * saved-seat action when offered. A stale map alone cannot prove recovery.
 */
export async function resumeSeatAfterRestart(page: Page): Promise<void> {
  const active = page.locator(
    '[data-testid="tactical-lifecycle-state"][data-commands-enabled="true"]',
  );
  const terminal = page.getByTestId('multiplayer-unavailable-panel');
  await expect(active.or(terminal)).toBeAttached({ timeout: 60_000 });
  if (await terminal.isVisible()) {
    const retry = terminal.getByRole('button', {
      name: 'Reconnect',
      exact: true,
    });
    await expect(retry).toBeVisible();
    await retry.click();
  }
  await expect(active).toBeAttached({ timeout: 60_000 });
}
