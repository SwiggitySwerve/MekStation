#!/usr/bin/env node
// `npm run format:check`: `oxfmt --check .` that remembers what already passed.
//
//   npm run format:check            files without a passing record
//   npm run format:check -- --all   every file, records neither read nor written
//
// With CI set, outside a Git checkout, or when an input cannot be keyed, it
// runs plain `oxfmt --check .`.
//
// A record is the SHA-256 of a file's path and its bytes on disk, so it holds
// in every worktree of the clone; the records are in the shared Git directory.
// The record file's name is the hash of everything else that decides a result
// (formatInputs), so changing one of those starts an empty file.
//
// Files are read and hashed, not looked up by Git blob id: .gitattributes
// normalizes line endings, so Git calls a CRLF copy clean and oxfmt does not.
//
// oxfmt sorts Tailwind classes one file at a time per process, which was 22 of
// the 24 seconds of a full `src` run. Long lists are therefore spread over
// several oxfmt processes.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { explicitPathArgs } from './pr-format-check.mjs';

const RECORD_FORMAT = 1;
const MAX_RECORD_BYTES = 16 * 1024 * 1024;
const STALE_RECORD_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PROCESSES = 4;
const FILES_PER_PROCESS = 300;
// Every thread loads its own Prettier, so a short list gets few of them.
const FILES_PER_THREAD = 25;
// Windows allows 32,767 characters in one command line, macOS about a million.
const MAX_PATH_CHARS = process.platform === 'win32' ? 20_000 : 800_000;

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

function git(root, args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function gitPaths(root, args) {
  return git(root, ['ls-files', '-z', ...args])
    .split('\0')
    .filter(Boolean);
}

/**
 * Tracked and untracked paths outside the ignore files oxfmt reads. Git's
 * private excludes are left out because oxfmt on a hosted runner has none. An
 * untracked nested repository is one path ending in '/'.
 */
export function listCandidates(root) {
  const gitignore = '--exclude-per-directory=.gitignore';
  const prettierignore = fs.existsSync(path.join(root, '.prettierignore'))
    ? ['--exclude-from=.prettierignore']
    : [];
  const ignored = new Set(gitPaths(root, ['-c', '-i', gitignore]));
  if (prettierignore.length > 0) {
    for (const file of gitPaths(root, ['-c', '-i', ...prettierignore])) {
      ignored.add(file);
    }
  }
  const files = gitPaths(root, ['-c']).filter((file) => !ignored.has(file));
  files.push(...gitPaths(root, ['-o', gitignore, ...prettierignore]));
  // An unmerged path is listed once per stage.
  return [...new Set(files)];
}

function readIfPresent(file) {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

function packageVersion(root, name) {
  const text = readIfPresent(
    path.join(root, 'node_modules', name, 'package.json'),
  );
  return text ? JSON.parse(text).version : null;
}

/**
 * Hash of everything besides path and content that decides a result. Null when
 * Tailwind reads a project config or stylesheet: those import further files.
 */
export function formatInputs(root, candidates, oxfmtVersion) {
  const hash = crypto.createHash('sha256');
  const add = (name, value) => {
    hash.update(`${name}\0${value === null ? 'none' : value.length}\0`);
    if (value !== null) hash.update(value);
  };
  add('record format', String(RECORD_FORMAT));
  add('oxfmt', oxfmtVersion);
  // The Tailwind class order comes from the installed tailwindcss.
  add('tailwindcss', packageVersion(root, 'tailwindcss'));

  if (
    candidates.some((file) => /(^|\/)tailwind\.config\.[cm]?[jt]s$/.test(file))
  ) {
    return null;
  }
  for (const name of ['.oxfmtrc.json', '.oxfmtrc.jsonc']) {
    const config = readIfPresent(path.join(root, name));
    if (config && /"(config|stylesheet)"\s*:/.test(config.toString())) {
      return null;
    }
    add(name, config);
  }
  add('.prettierignore', readIfPresent(path.join(root, '.prettierignore')));
  const gitignores = candidates.filter(
    (file) => path.posix.basename(file) === '.gitignore',
  );
  for (const file of new Set(['.gitignore', ...gitignores.sort()])) {
    add(file, readIfPresent(path.join(root, file)));
  }
  // oxfmt takes the nearest .editorconfig at or above the working directory.
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    const config = readIfPresent(path.join(dir, '.editorconfig'));
    if (config) add('.editorconfig', config);
    if (dir === path.dirname(dir)) break;
  }
  return hash.digest('hex');
}

/** Record of one file, or null when it is not a regular file. */
function recordOf(root, file) {
  const absolute = path.join(root, file);
  // oxfmt does not follow links when it walks the repository.
  if (!fs.lstatSync(absolute, { throwIfNoEntry: false })?.isFile()) return null;
  const content = readIfPresent(absolute);
  if (content === null) return null;
  const digest = crypto.hash('sha256', content);
  return crypto.hash('sha256', `${file}\0${digest}`);
}

/** Damaged lines are not 64 hex digits or match no file, so they are inert. */
function readRecords(recordFile) {
  try {
    return new Set(fs.readFileSync(recordFile, 'utf8').split('\n'));
  } catch {
    return new Set();
  }
}

/** Failing to write costs time on the next run, never this run's result. */
function writeRecords(recordFile, added, all) {
  try {
    const dir = path.dirname(recordFile);
    fs.mkdirSync(dir, { recursive: true });
    const size = fs.statSync(recordFile, { throwIfNoEntry: false })?.size;
    if (size === undefined) {
      for (const name of fs.readdirSync(dir)) {
        const file = path.join(dir, name);
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (stat && Date.now() - stat.mtimeMs > STALE_RECORD_MS) {
          fs.rmSync(file, { force: true });
        }
      }
    }
    if (size > MAX_RECORD_BYTES) {
      const temporary = `${recordFile}.${process.pid}`;
      fs.writeFileSync(temporary, `${all.join('\n')}\n`);
      fs.renameSync(temporary, recordFile);
      return;
    }
    // One append per run, so worktrees can write at the same time. The leading
    // newline ends a line that an interrupted run left unfinished.
    fs.appendFileSync(recordFile, `\n${added.join('\n')}\n`);
  } catch (error) {
    console.warn(`format-check: records not saved: ${error.message}`);
  }
}

/** Deals files out in turn, so each process gets its share of slow ones. */
export function splitFiles(files, maxChars = MAX_PATH_CHARS) {
  const chars = files.reduce((sum, file) => sum + file.length + 3, 0);
  const count = Math.max(
    Math.min(MAX_PROCESSES, Math.ceil(files.length / FILES_PER_PROCESS)),
    // Twice the space needed, because the shares differ in length.
    Math.ceil((2 * chars) / maxChars),
  );
  const shares = Array.from({ length: count }, () => []);
  files.forEach((file, index) => shares[index % count].push(file));
  return shares;
}

function runOxfmt(root, oxfmtBin, files, threads) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        oxfmtBin,
        '--list-different',
        `--threads=${threads}`,
        ...explicitPathArgs(root),
        '--',
        ...files,
      ],
      { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (text) => (stdout += text));
    child.stderr.setEncoding('utf8').on('data', (text) => (stderr += text));
    child.on('error', (error) =>
      resolve({ files, status: 1, different: [], stderr: error.message }),
    );
    child.on('close', (status) =>
      resolve({
        files,
        status: status ?? 1,
        different: stdout.split(/\r?\n/).filter(Boolean),
        stderr,
      }),
    );
  });
}

async function runShares(root, oxfmtBin, files) {
  const shares = splitFiles(files);
  const processes = Math.min(MAX_PROCESSES, shares.length);
  const threads = Math.min(
    Math.ceil(os.availableParallelism() / processes),
    Math.ceil(files.length / processes / FILES_PER_THREAD),
  );
  const results = [];
  const next = shares.values();
  await Promise.all(
    Array.from({ length: processes }, async () => {
      for (const share of next) {
        results.push(await runOxfmt(root, oxfmtBin, share, threads));
      }
    }),
  );
  return results;
}

/**
 * Files of one oxfmt run that passed. A run that reported anything other than
 * a list of its own files to reformat vouches for none of them.
 */
function passedFiles({ files, status, different, stderr }) {
  if (status === 0) return files;
  const failed = new Set(different);
  const understood =
    status === 1 &&
    stderr.trim() === '' &&
    failed.size > 0 &&
    failed.isSubsetOf(new Set(files));
  return understood ? files.filter((file) => !failed.has(file)) : [];
}

export async function runFormatCheck(
  root,
  {
    env = process.env,
    all = false,
    log = console.log,
    oxfmtDir = path.join(repoRoot, 'node_modules', 'oxfmt'),
  } = {},
) {
  const oxfmtBin = path.join(oxfmtDir, 'bin', 'oxfmt');
  const checkEverything = (reason) => {
    log(`format-check: checking every file (${reason})`);
    const result = spawnSync(process.execPath, [oxfmtBin, '--check', '.'], {
      cwd: root,
      stdio: 'inherit',
    });
    return result.status ?? 1;
  };
  if (all) return checkEverything('--all');
  if (env.CI) return checkEverything('CI is set');

  let candidates;
  let commonDir;
  try {
    candidates = listCandidates(root);
    commonDir = path.resolve(
      root,
      git(root, ['rev-parse', '--git-common-dir']).trim(),
    );
  } catch (error) {
    return checkEverything(`git failed: ${error.message.trim()}`);
  }
  // oxfmt reads a leading '!' as an exclude pattern.
  if (candidates.some((file) => file.startsWith('!'))) {
    return checkEverything("a path starts with '!'");
  }
  const { version } = JSON.parse(
    fs.readFileSync(path.join(oxfmtDir, 'package.json'), 'utf8'),
  );
  const inputs = formatInputs(root, candidates, version);
  if (inputs === null) return checkEverything('Tailwind reads project files');

  const recordFile = path.join(commonDir, 'format-check', inputs);
  const known = readRecords(recordFile);
  const records = new Map();
  const unchecked = [];
  for (const file of candidates) {
    if (file.endsWith('/')) {
      unchecked.push(file);
      continue;
    }
    const record = recordOf(root, file);
    if (record === null) continue;
    records.set(file, record);
    if (!known.has(record)) unchecked.push(file);
  }
  log(
    `format-check: ${records.size} files, ${unchecked.length} without a passing record`,
  );
  if (unchecked.length === 0) return 0;

  const results = await runShares(root, oxfmtBin, unchecked);

  // A file edited while oxfmt ran has no known result, so it gets no record.
  const added = results
    .flatMap(passedFiles)
    .filter((file) => records.has(file))
    .filter((file) => recordOf(root, file) === records.get(file))
    .map((file) => records.get(file));
  if (added.length > 0) {
    const kept = [...records.values()].filter((record) => known.has(record));
    writeRecords(recordFile, added, [...kept, ...added]);
  }

  const different = results.flatMap((result) => result.different).sort();
  for (const file of different) log(file);
  for (const { stderr } of results) {
    if (stderr.trim()) console.error(stderr.trimEnd());
  }
  if (different.length > 0) {
    log(
      `Format issues in ${different.length} file(s). Fix them with \`npx oxfmt <file>\`.`,
    );
  }
  return Math.max(...results.map((result) => result.status));
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await runFormatCheck(process.cwd(), {
    all: process.argv.includes('--all'),
  });
}
