#!/usr/bin/env node
// PR changed-file formatting gate. On pull requests, checks only added, copied,
// or modified files in HEAD^1...HEAD with `oxfmt --check`; fails open to the
// full repository check (`oxfmt --check .`) whenever formatting config/ignore
// inputs changed, on non-PR events, when git diff is unavailable, or when a PR
// touches more than MAX_INCREMENTAL_FILES files.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FORMAT_CONFIG_FILES = new Set([
  '.oxfmtrc.json',
  '.oxfmtrc.jsonc',
  '.prettierignore',
  '.gitignore',
  '.editorconfig',
  'package.json',
  'package-lock.json',
  'scripts/ci/pr-format-check.mjs',
]);

function isFormatConfigFile(file) {
  return FORMAT_CONFIG_FILES.has(file) || file.endsWith('/.gitignore');
}

export const MAX_INCREMENTAL_FILES = 500;
const CHUNK_SIZE = 100;

function gitDiffPaths(root, args) {
  return execFileSync('git', ['diff', '--name-only', '-z', ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\0')
    .filter(Boolean);
}

export function resolveFormatPlan(
  root,
  env = process.env,
  { base = 'HEAD^1', head = 'HEAD' } = {},
) {
  if (env.GITHUB_EVENT_NAME && env.GITHUB_EVENT_NAME !== 'pull_request') {
    return {
      mode: 'full',
      files: [],
      reason: `event ${env.GITHUB_EVENT_NAME} checks the full repository`,
    };
  }
  const range = `${base}...${head}`;
  let allChanged;
  let candidateFiles;
  try {
    allChanged = gitDiffPaths(root, ['--no-renames', range]);
    candidateFiles = gitDiffPaths(root, [
      '--diff-filter=ACMRT',
      '--no-renames',
      range,
    ]);
  } catch (error) {
    return {
      mode: 'full',
      files: [],
      reason: `git diff failed, falling back to full check: ${error.message}`,
    };
  }

  const configHits = allChanged.filter(isFormatConfigFile);
  if (configHits.length > 0) {
    return {
      mode: 'full',
      files: [],
      reason: `format configuration changed: ${configHits.join(', ')}`,
    };
  }

  const files = candidateFiles.filter((file) => {
    const stat = fs.lstatSync(path.join(root, file), { throwIfNoEntry: false });
    return Boolean(stat?.isFile());
  });

  if (files.length === 0) {
    return {
      mode: 'skip',
      files: [],
      reason: '0 added or modified files to check',
    };
  }

  if (files.length > MAX_INCREMENTAL_FILES) {
    return {
      mode: 'full',
      files: [],
      reason: `${files.length} changed files exceeds incremental threshold (${MAX_INCREMENTAL_FILES})`,
    };
  }

  return {
    mode: 'changed',
    files,
    reason: `${files.length} changed file(s) in ${range}`,
  };
}

/** Named files skip the default ignore files unless they are passed as well. */
export function explicitPathArgs(root) {
  return [
    '--no-error-on-unmatched-pattern',
    ...['.gitignore', '.prettierignore']
      .filter((file) => fs.existsSync(path.join(root, file)))
      .flatMap((file) => ['--ignore-path', file]),
  ];
}

export function runFormatCheck(
  root,
  env = process.env,
  {
    base = 'HEAD^1',
    head = 'HEAD',
    oxfmtBin = path.join(root, 'node_modules', 'oxfmt', 'bin', 'oxfmt'),
    spawn = spawnSync,
    log = console.log,
  } = {},
) {
  const plan = resolveFormatPlan(root, env, { base, head });
  log(`pr-format-check: mode=${plan.mode} (${plan.reason})`);

  if (plan.mode === 'skip') return 0;

  if (plan.mode === 'full') {
    const result = spawn(process.execPath, [oxfmtBin, '--check', '.'], {
      cwd: root,
      stdio: 'inherit',
    });
    return result.error ? 1 : (result.status ?? 1);
  }

  let exitCode = 0;
  for (let i = 0; i < plan.files.length; i += CHUNK_SIZE) {
    const chunk = plan.files.slice(i, i + CHUNK_SIZE);
    const result = spawn(
      process.execPath,
      [oxfmtBin, '--check', ...explicitPathArgs(root), '--', ...chunk],
      {
        cwd: root,
        stdio: 'inherit',
      },
    );
    const status = result.error ? 1 : (result.status ?? 1);
    if (status !== 0) exitCode = status;
  }
  return exitCode;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [base, head] = process.argv.slice(2);
  const code = runFormatCheck(process.cwd(), process.env, {
    ...(base ? { base } : {}),
    ...(head ? { head } : {}),
  });
  process.exit(code);
}
