#!/usr/bin/env node
// `npm run typecheck`: checks every TypeScript project with tsrs, all at once.
// Every project runs even when another fails; any failure fails the check.
//   npm run typecheck -- engine play          only these projects
//   npm run typecheck -- -p <tsconfig.json>   a config of your own
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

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
    options: { project: { type: 'string', short: 'p', multiple: true } },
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

/** Runs one project and resolves to whether it passed, with all its output. */
function check([name, args]) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [COMPILER, ...args]);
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
  const results = await Promise.all(projects.map(check));
  for (const { name, passed, output } of results) {
    if (passed) continue;
    process.exitCode = 1;
    process.stdout.write(`\nTypecheck failed: ${name}\n`);
    process.stdout.write(output);
  }
}
