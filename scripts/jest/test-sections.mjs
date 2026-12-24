#!/usr/bin/env node
/**
 * Lists the test sections of config/jest/test-sections.js.
 *
 *   npm run test:sections [-- engine|play|server|web ...]
 *   npm run test:sections -- --changed   commands for what this branch touches
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { TEST_PACKAGES } = require('../../config/jest/test-packages.js');
const {
  sectionNames,
  sectionOf,
} = require('../../config/jest/test-sections.js');

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TEST_FILE = /^(?!e2e\/|desktop\/).*\.(?:test|spec)\.(?:js|ts|tsx)$/;
/** Files a section can cover; documents and other settings are in none. */
export const CODE =
  /^(?:packages|src|scripts|config)\/.*\.(?:[cm]?[jt]sx?|json|css)$/;

const git = (...args) =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n')
    .filter(Boolean);

/** Tracked and new files. */
export const repoFiles = () => [
  ...new Set(git('ls-files', '--cached', '--others', '--exclude-standard')),
];

/** Those that Jest can run. */
export const testFiles = () =>
  repoFiles().filter((file) => TEST_FILE.test(file));

/** One command per package for the sections that hold `files`. */
export function commandsFor(files) {
  const touched = files.filter((file) => CODE.test(file)).map(sectionOf);
  return TEST_PACKAGES.flatMap((name) => {
    const sections = sectionNames(name).filter((section) =>
      touched.some((at) => at.testPackage === name && at.section === section),
    );
    return sections.length
      ? [`npm run test:${name} -- ${sections.join(' ')}`]
      : [];
  });
}

/** Files changed since the branch left origin/main, with edits and new files. */
export function changedFiles() {
  const [base] = git('merge-base', 'HEAD', 'origin/main');
  return [
    ...git('diff', '--name-only', base),
    ...git('ls-files', '--others', '--exclude-standard'),
  ];
}

/** The sections of `packages`, with their files and time on one worker. */
export function table(packages) {
  const seconds = JSON.parse(
    readFileSync(`${ROOT}config/jest/test-durations.json`, 'utf8'),
  );
  const totals = new Map();
  for (const file of testFiles()) {
    const { testPackage, section } = sectionOf(file);
    const key = `${testPackage} ${section}`;
    const total = totals.get(key) ?? { files: 0, ms: 0 };
    total.files += 1;
    total.ms += seconds[file] ?? 0;
    totals.set(key, total);
  }
  return packages.flatMap((name) => [
    `npm run test:${name} -- <section> ...`,
    ...sectionNames(name).map((section) => {
      const { files, ms } = totals.get(`${name} ${section}`) ?? {
        files: 0,
        ms: 0,
      };
      return `  ${section.padEnd(26)}${String(files).padStart(4)} files${String(Math.round(ms / 1000)).padStart(6)} s`;
    }),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const lines = args.includes('--changed')
    ? commandsFor(changedFiles())
    : table(
        args.length
          ? TEST_PACKAGES.filter((n) => args.includes(n))
          : TEST_PACKAGES,
      );
  console.log(lines.join('\n') || 'No section holds the changed files.');
}
