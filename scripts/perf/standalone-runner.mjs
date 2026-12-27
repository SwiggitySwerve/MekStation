import { spawn, spawnSync } from 'node:child_process';
import { on, once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

import { assertPortNotReserved } from '../../packages/server/src/lib/server/reservedPorts.js';
import { serverEnv } from './standalone-inventory.mjs';

const host = '127.0.0.1';
const windows = process.platform === 'win32';
const preload = path.join(import.meta.dirname, 'standalone-sample.cjs');

async function freePort() {
  const listener = net.createServer().listen(0, host);
  await once(listener, 'listening');
  const { port } = listener.address();
  await listener[Symbol.asyncDispose]();
  if (port === 3600) throw new Error('Shared server port');
  return assertPortNotReserved(port);
}

async function waitReady(child, port, signal) {
  const stdout = createInterface({ input: child.stdout });
  const prefix = 'MEKSTATION_LISTENER_READY ';
  for await (const [line] of on(stdout, 'line', { signal, close: ['close'] })) {
    if (!line.startsWith('MEKSTATION_LISTENER_READY')) continue;
    if (!line.startsWith(prefix) || Buffer.byteLength(line) > 1024) break;
    const marker = JSON.parse(line.slice(prefix.length));
    if (
      marker.schema === 'mekstation-packaged-listener-ready/v1' &&
      marker.configuredHostname === host &&
      marker.boundAddress === host &&
      marker.family === 'IPv4' &&
      marker.port === port
    )
      return performance.now();
    break;
  }
  throw new Error('Missing or invalid packaged listener marker');
}

async function sample(child, phase, signal) {
  const start = performance.now();
  child.send('standalone-sample');
  const [message] = await once(child, 'message', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  const result = { phase, roundTripMs: performance.now() - start };
  for (const key of [
    'cpuUserUs',
    'cpuSystemUs',
    'peakRssBytes',
    'rssBytes',
    'heapUsedBytes',
    'eventLoopUtilization',
    'sampleMs',
  ]) {
    if (!Number.isFinite(message[key]))
      throw new Error('Invalid resource sample');
    result[key] = message[key];
  }
  return result;
}

async function request(port, pass, route, ready, signal, timeoutMs) {
  const deadline = AbortSignal.timeout(timeoutMs);
  const start = performance.now();
  const result = {
    pass,
    path: route,
    offsetMs: start - ready,
    statusCode: null,
    bytes: 0,
    headersMs: null,
    completeMs: null,
    failure: null,
  };
  try {
    // Keep the request error listener through the body. A timeout after
    // headers can fail both the ClientRequest and the IncomingMessage.
    const response = await new Promise((resolve, reject) => {
      http
        .get(
          {
            host,
            port,
            path: route,
            agent: false,
            signal: AbortSignal.any([signal, deadline]),
          },
          resolve,
        )
        .on('error', reject);
    });
    result.headersMs = performance.now() - start;
    result.statusCode = response.statusCode;
    for await (const chunk of response) result.bytes += chunk.length;
    if (!response.complete) result.failure = 'body';
    else {
      result.completeMs = performance.now() - start;
      if (response.statusCode !== 200) result.failure = 'status';
    }
  } catch {
    if (deadline.aborted) result.failure = 'timeout';
    else if (signal.aborted) result.failure = 'interrupted';
    else result.failure = result.statusCode === null ? 'transport' : 'body';
  }
  return { ...result, ok: result.failure === null };
}

function groupGone(pid) {
  if (windows) return true; // Direct child exit below. Windows has no POSIX process groups.
  try {
    process.kill(-pid, 0);
    return false;
  } catch (error) {
    return error.code === 'ESRCH';
  }
}

// Match desktop's IPC shutdown, including on Windows. On POSIX the trial owns
// its process group, so even an exited launcher cannot leave a worker running.
async function stop(child, timeoutMs, interrupted) {
  const pid = child.pid;
  const exited = () => child.exitCode !== null || child.signalCode !== null;
  const exitedEarly = exited() || !child.connected;
  let stopFailed = false;
  if (!exitedEarly)
    child.send('stop', (error) => {
      stopFailed = Boolean(error);
    });
  const until = performance.now() + timeoutMs;
  while (!exited() && !interrupted.aborted && performance.now() < until)
    await delay(10);
  const forcedKill = !exited() || !groupGone(pid);
  if (forcedKill) {
    if (windows) {
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        timeout: 5000,
        windowsHide: true,
      });
      if (!exited()) child.kill('SIGKILL');
    } else {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
  }
  // Exit can precede the last diagnostic. Readline emits an unterminated
  // final line at EOF, so bound the wait for both the process and its pipe.
  const settled = () =>
    exited() && child.stderr.readableEnded && groupGone(pid);
  const limit = performance.now() + 2000;
  while (!settled() && performance.now() < limit) await delay(10);
  return {
    pid,
    exitCode: child.exitCode,
    signal: child.signalCode,
    exitedEarly,
    stopFailed,
    forcedKill,
    verifiedDead: settled(),
  };
}

export async function runTrial(
  cwd,
  env,
  interrupted,
  {
    startupTimeoutMs = 30000,
    requestTimeoutMs = 15000,
    shutdownTimeoutMs = 5000,
  },
) {
  // Node clamps overflowing timers to 1 ms. Reject bad options before we
  // own a detached server, including timeouts used only during shutdown.
  for (const ms of [startupTimeoutMs, requestTimeoutMs, shutdownTimeoutMs]) {
    if (!Number.isInteger(ms) || ms < 0 || ms > 2_147_483_647)
      throw new RangeError('Expected timer milliseconds in 0..2147483647');
  }
  const port = await freePort();
  interrupted.throwIfAborted();
  const trial = {
    port,
    startedAt: new Date().toISOString(),
    readyMs: null,
    requests: [],
    resources: [],
    errors: [],
    stderrLines: 0,
  };
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, interrupted]);
  const started = performance.now();
  const child = spawn(
    process.execPath,
    [`--env-file=${serverEnv}`, '--require', preload, 'server.js'],
    {
      cwd,
      env: { ...env, HOSTNAME: host, PORT: String(port) },
      detached: !windows,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    },
  );
  child.on('error', () => controller.abort('spawn'));
  child.once('exit', () => controller.abort('early-exit'));
  let runtimeFailed = false;
  createInterface({ input: child.stderr }).on('line', (line) => {
    trial.stderrLines++;
    if (/^\[mp-boot\] (runtime load|solo start) failed/.test(line)) {
      // Shutdown may already have aborted the signal or finished the HTTP pass.
      runtimeFailed = true;
      controller.abort('runtime');
    }
  });

  const deadline = AbortSignal.timeout(startupTimeoutMs);
  try {
    const ready = await waitReady(
      child,
      port,
      AbortSignal.any([signal, deadline]),
    );
    trial.readyMs = ready - started;
    trial.resources.push(await sample(child, 'ready', signal));
    for (const pass of ['first', 'repeat']) {
      for (const route of ['/', '/api/health', '/api/catalog']) {
        signal.throwIfAborted();
        trial.requests.push(
          await request(port, pass, route, ready, signal, requestTimeoutMs),
        );
      }
      trial.resources.push(await sample(child, pass, signal));
    }
  } catch {
    if (signal.aborted) trial.errors.push(signal.reason);
    else if (trial.readyMs !== null) trial.errors.push('sample');
    else trial.errors.push(deadline.aborted ? 'startup-timeout' : 'readiness');
  } finally {
    try {
      if (child.pid)
        trial.processExit = await stop(child, shutdownTimeoutMs, interrupted);
      else trial.errors.push('spawn');
    } catch {
      trial.errors.push('termination');
    }
    if (child.pid && !trial.processExit?.verifiedDead) {
      trial.errors.push('unverified-exit');
      child.unref();
      child.stdout.destroy();
      child.stderr.destroy();
      if (child.connected) child.disconnect();
    }
  }
  if (runtimeFailed && !trial.errors.includes('runtime'))
    trial.errors.push('runtime');
  const exit = trial.processExit;
  if (
    exit &&
    (exit.exitedEarly ||
      exit.stopFailed ||
      exit.forcedKill ||
      exit.exitCode !== 0 ||
      exit.signal !== null)
  )
    trial.errors.push('exit');
  if (trial.requests.some((r) => !r.ok)) trial.errors.push('http');
  trial.ok = trial.errors.length === 0;
  return trial;
}
