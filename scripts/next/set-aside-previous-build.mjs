#!/usr/bin/env node
// Moves the previous build out of `next build`'s way.
//
// `next build` first deletes everything in .next except cache/, dev/ and lock
// (`clean` in next/dist/build/index.js). Over a tree that already holds a
// hydrated standalone server, that is about 20,000 files and about 55 s on
// Windows, all before compiling starts. Renaming the same top-level entries
// into .next/cache/build-aside/<id> costs one rename per entry. A detached
// child at below-normal priority then deletes them. Next's clean skips cache/,
// so it never walks the set-aside tree, and nothing else reads it.
//
// A build without a previous .next (every hosted build) does nothing here. If
// anything fails, the old output stays where it is and Next's clean deletes
// it as it did before this step existed.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Next's own clean exclusion: entries matching it survive a build.
const KEPT_BY_NEXT = /^(cache|dev|lock)/;
const ASIDE_ROOT = path.join('cache', 'build-aside');
const PID_SUFFIX = '.pid';

function log(message) {
  console.log(`[set-aside] ${message}`);
}

// Mirrors the distDir choice in next.config.ts. A custom dist dir is left to
// Next's clean unchanged.
function customDistDir(env) {
  const leased = /^[0-9a-f]{64}$/.test(env.CAMP01_RUNTIME_LEASE ?? '');
  return (
    env.CAMP01_NEXT_DIST_DIR ??
    (leased ? env.MEKSTATION_NEXT_DIST_DIR : undefined)
  );
}

// Next's own dist-dir lock, so this never moves the output of a `next build`
// still running in the same tree. Undefined when another process holds it.
async function acquireNextLock(distDir) {
  const require = createRequire(import.meta.url);
  const { loadBindings } = require('next/dist/build/swc');
  const { Lockfile } = require('next/dist/build/lockfile');
  await loadBindings();
  return Lockfile.tryAcquire(path.join(distDir, 'lock'));
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// Set-aside dirs whose deleter is gone (killed, crashed, machine restarted).
function abandonedAsides(asideRoot, ownId) {
  return fs
    .readdirSync(asideRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== ownId)
    .map((entry) => entry.name)
    .filter((id) => {
      const pidFile = path.join(asideRoot, `${id}${PID_SUFFIX}`);
      let pid = NaN;
      try {
        pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      return !isAlive(pid);
    });
}

// Never descends a link: a junction under .next/node_modules points into a
// real node_modules, which must survive.
function removeTree(target) {
  const stats = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!stats) return;
  if (stats.isSymbolicLink()) {
    try {
      fs.rmdirSync(target);
    } catch {
      fs.unlinkSync(target);
    }
  } else if (stats.isDirectory()) {
    for (const name of fs.readdirSync(target)) {
      removeTree(path.join(target, name));
    }
    fs.rmdirSync(target);
  } else {
    fs.unlinkSync(target);
  }
}

function deleteAsides(asideRoot, ids) {
  for (const id of ids) {
    const dir = path.join(asideRoot, id);
    try {
      removeTree(dir);
      fs.rmSync(`${dir}${PID_SUFFIX}`, { force: true });
    } catch (error) {
      fs.appendFileSync(
        path.join(asideRoot, 'delete-errors.log'),
        `${new Date().toISOString()} ${id}: ${error?.stack ?? error}\n`,
      );
    }
  }
}

async function setAside(root, env) {
  if (customDistDir(env)) {
    log('custom Next dist dir; next build cleans it');
    return;
  }
  const distDir = path.join(root, '.next');
  const entries = (
    fs.existsSync(distDir) ? fs.readdirSync(distDir) : []
  ).filter((name) => !KEPT_BY_NEXT.test(name));
  if (entries.length === 0) return;

  const lock = await acquireNextLock(distDir);
  if (!lock) {
    log('another next build holds .next/lock; leaving the previous build');
    return;
  }
  try {
    const asideRoot = path.join(distDir, ASIDE_ROOT);
    const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    fs.mkdirSync(path.join(asideRoot, id), { recursive: true });
    let moved = 0;
    for (const name of entries) {
      try {
        fs.renameSync(path.join(distDir, name), path.join(asideRoot, id, name));
        moved += 1;
      } catch (error) {
        log(
          `could not move .next/${name} (${error.code ?? error.message}); next build deletes it`,
        );
      }
    }
    const ids = [id, ...abandonedAsides(asideRoot, id)];
    // The cwd is outside the tree: on Windows a process's cwd blocks deleting it.
    const child = spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), '--delete', asideRoot, ...ids],
      {
        cwd: os.tmpdir(),
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      },
    );
    child.on('error', (error) =>
      log(`background delete did not start: ${error.message}`),
    );
    child.unref();
    for (const asideId of ids) {
      fs.writeFileSync(
        path.join(asideRoot, `${asideId}${PID_SUFFIX}`),
        String(child.pid),
      );
    }
    try {
      os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      // Priority is a courtesy to the build; the delete runs either way.
    }
    log(
      `moved ${moved} of ${entries.length} .next entries to ${path.join('.next', ASIDE_ROOT, id)}; deleting ${ids.length} set-aside dir(s) in background pid ${child.pid}`,
    );
  } finally {
    lock.unlockSync();
  }
}

if (process.argv[2] === '--delete') {
  deleteAsides(process.argv[3], process.argv.slice(4));
} else {
  try {
    await setAside(process.cwd(), process.env);
  } catch (error) {
    log(
      `skipped (${error?.message ?? error}); next build cleans the previous build`,
    );
  }
}
