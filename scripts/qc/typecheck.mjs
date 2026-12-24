#!/usr/bin/env node
// `npm run typecheck`: checks every TypeScript project with tsrs, all at once.
// Every project runs even when another fails; any failure fails the check.
// `-- --reuse-pass`, which the commit hook gives, skips the check when exactly
// this tree already passed (typecheck-pass.mjs). CI neither reads nor writes that.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  hasPassed,
  openListings,
  rememberPass,
  typecheckInputs,
} from './typecheck-pass.mjs';

/**
 * The one list of projects, also read by tsrs-side-check.mjs. The root checks
 * everything outside `scripts/`; each package checks its own code again under
 * its stricter options, and the engine without browser types.
 */
export const PROJECTS = [
  ['root', ['--noEmit', '--skipLibCheck']],
  ['engine', ['-p', 'packages/engine/tsconfig.json', '--noEmit']],
  ['play', ['-p', 'packages/play/tsconfig.json', '--noEmit']],
  ['server', ['-p', 'packages/server/tsconfig.json', '--noEmit']],
  ['scripts', ['-p', 'scripts/tsconfig.json', '--noEmit']],
  ['script tests', ['-p', 'scripts/tsconfig.test.json', '--noEmit']],
];

export const COMPILER = 'node_modules/tsrs/bin/tsrs';

/** A line of `--listFiles`: an absolute path and nothing else. */
const LISTED_FILE = /^(?:\/|[A-Za-z]:\/).*\.(?:[cm]?[jt]s|[jt]sx|json)\r?$/;

/** Runs one project and resolves to whether it passed, with all its output. */
function check([name, args], extra = []) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [COMPILER, ...args, ...extra]);
    const output = [];
    child.stdout.on('data', (chunk) => output.push(chunk));
    child.stderr.on('data', (chunk) => output.push(chunk));
    child.on('error', (error) => output.push(Buffer.from(`${error}\n`)));
    child.on('close', (code) =>
      resolve({ name, passed: code === 0, output: Buffer.concat(output) }),
    );
  });
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = process.cwd();
  const listings = openListings(root);
  const inputs = process.env.CI ? null : await typecheckInputs(root, listings);
  if (
    inputs &&
    process.argv.includes('--reuse-pass') &&
    hasPassed(root, inputs.key)
  ) {
    console.log('Typecheck: exactly this tree already passed, not repeated.');
  } else {
    await checkAll(root, inputs, listings);
  }
}

/** Checks every project, reports the failures and remembers a full pass. */
async function checkAll(root, inputs, listings) {
  const listFiles = inputs ? ['--listFiles'] : [];
  const results = await Promise.all(
    PROJECTS.map((project) => check(project, listFiles)),
  );
  const filesRead = new Set();
  for (const { name, passed, output } of results) {
    const messages = [];
    for (const line of output.toString().split('\n')) {
      if (inputs && LISTED_FILE.test(line)) filesRead.add(line.trimEnd());
      else messages.push(line);
    }
    if (passed) continue;
    process.exitCode = 1;
    process.stdout.write(`\nTypecheck failed: ${name}\n`);
    process.stdout.write(messages.join('\n'));
  }
  if (!inputs) return;
  // A file edited during the run may have been read before or after the edit.
  const known =
    !process.exitCode &&
    filesRead.size > 0 &&
    [...filesRead].every(inputs.covers) &&
    (await typecheckInputs(root, listings))?.key === inputs.key;
  rememberPass(root, known ? inputs.key : null);
  listings.save();
}
