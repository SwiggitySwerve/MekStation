#!/usr/bin/env node
// `npm run typecheck`: checks every TypeScript project with tsrs, `root`
// first and then the others together: all at once needs over a quarter more memory.
// Every project runs even when another fails; any failure fails the check.
//   npm run typecheck -- engine play          only these projects
//   npm run typecheck -- -p <tsconfig.json>   a config of your own
// `-- --reuse-pass`, which the commit hook gives, skips the check when exactly
// this tree already passed (typecheck-pass.mjs). CI neither reads nor writes that.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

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

/** The projects the command line asks for; all of them when it names none. */
function chosenProjects(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      project: { type: 'string', short: 'p', multiple: true },
      'reuse-pass': { type: 'boolean' },
    },
  });
  const named = positionals.map((wanted) => {
    const project = PROJECTS.find(
      ([name]) => name === wanted || name.replace(' ', '-') === wanted,
    );
    if (!project) throw new Error(`No project is called "${wanted}".`);
    return project;
  });
  const custom = (values.project ?? []).map((config) => [
    config,
    ['-p', config, '--noEmit'],
  ]);
  const chosen = [...named, ...custom];
  return chosen.length ? chosen : PROJECTS;
}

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
  let projects;
  try {
    projects = chosenProjects(process.argv.slice(2));
  } catch (error) {
    const names = PROJECTS.map(([name]) => name.replace(' ', '-')).join(', ');
    console.error(
      `${error.message}\nProjects: ${names}. For another config: npm run typecheck -- -p <tsconfig.json>`,
    );
    process.exit(2);
  }
  const root = process.cwd();
  const listings = openListings(root);
  // Only a check of every project may be skipped or remembered.
  const inputs =
    process.env.CI || projects !== PROJECTS
      ? null
      : await typecheckInputs(root, listings);
  if (
    inputs &&
    process.argv.includes('--reuse-pass') &&
    hasPassed(root, inputs.key)
  ) {
    console.log('Typecheck: exactly this tree already passed, not repeated.');
  } else {
    await checkAll(root, projects, inputs, listings);
  }
}

/** Checks the projects, reports the failures and remembers a full pass. */
async function checkAll(root, projects, inputs, listings) {
  const listFiles = inputs ? ['--listFiles'] : [];
  const isRoot = ([name]) => name === 'root';
  const results = [];
  for (const group of [
    projects.filter(isRoot),
    projects.filter((project) => !isRoot(project)),
  ])
    results.push(
      ...(await Promise.all(group.map((project) => check(project, listFiles)))),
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
