#!/usr/bin/env node
// Opt in with a trusted, hydrated local build. The copy isolates writes, but
// running its JavaScript and native libraries is not a sandbox.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { copyDirectory } from '../next/copy-directory.mjs';
import { checkImage, collectInventory } from './standalone-inventory.mjs';
import { runTrial } from './standalone-runner.mjs';

const project = path.resolve(import.meta.dirname, '../..');
const validTrials = (value) => Number.isSafeInteger(value) && value > 0;
const usage =
  'node scripts/perf/standalone-measure.mjs --image <dir> [--trials 5] [--out <new file>]';

// Resolve an existing parent once, then use that exact path for creation.
// No parent directories are created on behalf of the caller.
function externalDirectory(directory, image) {
  const resolved = fs.realpathSync.native(directory);
  for (const root of [project, image]) {
    const relative = path.relative(root, resolved);
    if (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..')
      throw new Error('Protected path');
  }
  return resolved;
}

async function copyImage(source, cwd) {
  const readOnly = new Set();
  try {
    await copyDirectory(source, cwd, {
      filter(file, target) {
        const relative = path.relative(source, file);
        if (/^(data|simulation-reports)$/i.test(relative)) return false;
        if (/^\.env($|\.)/i.test(relative))
          throw new Error('Unexpected environment file');
        const entry = fs.lstatSync(file);
        if (!entry.isFile() && !entry.isDirectory())
          throw new Error('Link or special file');
        if (entry.isDirectory() && (entry.mode & 0o700) !== 0o700)
          readOnly.add(target);
        return true;
      },
    });
  } finally {
    // The copier restores source modes even on failure. Only the private
    // directories need owner access to remove their contents afterwards.
    for (const target of readOnly)
      if (fs.lstatSync(target, { throwIfNoEntry: false })?.isDirectory())
        fs.chmodSync(target, 0o700);
  }
}

function profileEnvironment(profile) {
  return {
    ...(process.platform === 'win32'
      ? { SystemRoot: process.env.SystemRoot }
      : {}),
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    NODE_V8_COVERAGE: '',
    HOME: profile,
    USERPROFILE: profile,
    APPDATA: profile,
    LOCALAPPDATA: profile,
    TMPDIR: profile,
    TMP: profile,
    TEMP: profile,
    DATABASE_PATH: path.join(profile, 'mekstation.db'),
    MULTIPLAYER_DB_PATH: path.join(profile, 'multiplayer-matches.db'),
    REPLAY_LIBRARY_ROOT: profile,
  };
}

export async function measureStandaloneImage(options) {
  const { imageDir, trials = 5, tmpRoot = os.tmpdir() } = options;
  if (!validTrials(trials))
    throw new Error('trials must be a positive integer');
  const report = {
    schemaVersion: 'mekstation-standalone-perf/v2',
    generatedAt: new Date().toISOString(),
    buildId: null,
    trialsRequested: trials,
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      release: os.release(),
      cpu: os.cpus()[0]?.model,
      parallelism: os.availableParallelism(),
      memoryBytes: os.totalmem(),
    },
    method: {
      startup:
        'Spawn to packaged IPv4 loopback marker. Fresh copy, process and empty profile per trial. OS cache uncontrolled.',
      http: 'First and repeat are unpooled GET passes in one process. Server catalog prewarming can overlap. No steady state assumed.',
      timing:
        'Milliseconds from readiness to request start (offset), then from request start to headers and complete body.',
      resources:
        'Benchmark preload, cumulative CPU and event loop utilization. Each IPC sample records collection time and total round trip. Startup includes preload, requests exclude sampling.',
    },
    trials: [],
    errors: [],
  };
  const controller = new AbortController();
  const interrupt = () => controller.abort('interrupted');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  let stage = 'image';
  try {
    const source = fs.realpathSync.native(imageDir);
    if (
      !fs.lstatSync(path.join(source, 'server.js')).isFile() ||
      !fs.lstatSync(path.join(source, '.next')).isDirectory() ||
      !fs.lstatSync(path.join(source, 'server.next-config.json')).isFile()
    ) {
      throw new Error('Expected a standalone image');
    }
    stage = 'temp';
    const parent = externalDirectory(tmpRoot, source);
    for (let i = 0; i < trials && !controller.signal.aborted; i++) {
      stage = 'temp';
      const dir = fs.mkdtempSync(path.join(parent, 'mekstation-standalone-'));
      try {
        const cwd = path.join(dir, 'image');
        const profile = path.join(dir, 'profile');
        fs.mkdirSync(profile);
        const env = profileEnvironment(profile);
        stage = 'copy';
        await copyImage(source, cwd);
        if (controller.signal.aborted) break;
        stage = 'preflight';
        const id = fs
          .readFileSync(path.join(cwd, '.next/BUILD_ID'), 'utf8')
          .trim();
        if (
          !/^[a-zA-Z0-9_-]+$/.test(id) ||
          (report.buildId && report.buildId !== id)
        ) {
          report.errors.push('build-id');
          break;
        }
        report.buildId = id;
        const failure = checkImage(cwd, env);
        if (failure) {
          report.errors.push(failure);
          break;
        }
        if (!report.inventory) {
          stage = 'inventory';
          report.inventory = collectInventory(cwd);
          if (report.inventory.routeChunks.missingKeyRoutes.length) {
            report.errors.push('missing-routes');
            break;
          }
        }
        stage = 'trial';
        const trial = await runTrial(cwd, env, controller.signal, options);
        report.trials.push(trial);
        if (!trial.processExit?.verifiedDead) break;
      } finally {
        try {
          fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
        } catch {
          report.errors.push('cleanup');
        }
      }
      if (report.errors.length) break;
    }
  } catch {
    report.errors.push(stage);
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
  if (controller.signal.aborted) report.errors.push('interrupted');
  const requests = report.trials.flatMap((trial) => trial.requests);
  report.summary = {
    failedTrials: report.trials.filter((trial) => !trial.ok).length,
    httpRequestCount: requests.length,
    httpFailureCount: requests.filter((r) => !r.ok).length,
  };
  report.ok =
    !report.errors.length &&
    report.trials.length === trials &&
    !report.summary.failedTrials;
  return report;
}

async function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        image: { type: 'string' },
        trials: { type: 'string', default: '5' },
        out: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }));
    if (values.help) {
      process.stdout.write(usage + '\n');
      return 0;
    }
    if (
      !values.image?.trim() ||
      !/^[1-9]\d*$/.test(values.trials) ||
      !validTrials(Number(values.trials)) ||
      values.out?.trim() === ''
    )
      throw new Error();
  } catch {
    process.stderr.write(usage + '\n');
    return 2;
  }
  let fd;
  if (values.out) {
    try {
      const image = fs.existsSync(values.image)
        ? fs.realpathSync.native(values.image)
        : path.resolve(values.image);
      const dir = externalDirectory(path.dirname(values.out), image);
      fd = fs.openSync(path.join(dir, path.basename(values.out)), 'wx', 0o600);
    } catch {
      process.stderr.write(
        'Output must be a new file in an existing directory outside the image and checkout.\n',
      );
      return 2;
    }
  }
  try {
    const report = await measureStandaloneImage({
      imageDir: values.image,
      trials: Number(values.trials),
    });
    const json = JSON.stringify(report, null, 2) + '\n';
    if (fd === undefined) process.stdout.write(json);
    else fs.writeFileSync(fd, json);
    return report.ok ? 0 : 1;
  } catch {
    process.stderr.write('Standalone measurement or report write failed.\n');
    return 1;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

if (import.meta.main) process.exitCode = await main();
