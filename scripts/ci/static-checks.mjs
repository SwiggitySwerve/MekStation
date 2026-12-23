#!/usr/bin/env node
// The one list of Static Checks, and the runner that starts them side by side.
// PR Checks and a developer's machine run the same list:
//
//   npm run check:static                       every check
//   npm run check:static -- --only "Lint"      named checks (repeatable)
//   node scripts/ci/static-checks.mjs --list   the list as JSON
//
// Every check runs even when another one fails. A failed check prints its whole
// log, is named in an error annotation and in the summary, and fails the run.
//
// On GitHub, a check with `gates` runs only while each named output of
// scripts/ci/ci-changes.mjs is 'true' (CI_GATES, a JSON object). Without
// CI_GATES every check runs.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

/**
 * `run` holds the commands of one check, in order; the first failure ends the
 * check. `seconds` is its time on a hosted runner and only decides which check
 * starts first. `after` names a check that must finish before this one starts.
 */
export const STATIC_CHECKS = [
  {
    // Includes the red paths of the budget gate, of change detection and of
    // the Lint and Test guard.
    name: 'CI script tests',
    run: ['node --test scripts/ci/*.test.mjs'],
    seconds: 60,
  },
  {
    // PR_LABELS_JSON and BUDGET_BASE_SHA come from the workflow.
    name: 'CI budgets',
    run: [
      'node scripts/ci/budget-check.mjs --report "$RUNNER_TEMP/budget-output/repository.json"',
    ],
    seconds: 22,
  },
  { name: 'Lint', run: ['npm run lint'], seconds: 3 },
  {
    // A pull request checks its changed files, or everything when a formatting
    // input changed. Every other run checks the whole repository.
    name: 'Format Check',
    run: ['npm run format:check'],
    pullRequestRun: ['node scripts/ci/pr-format-check.mjs'],
    seconds: 35,
  },
  {
    name: 'Check jest-dom skip list safety',
    run: ['node scripts/jest/jest-dom-usage.js --check'],
    seconds: 18,
  },
  // Specs change in docs-only pull requests too, so these have no gate. npm is
  // offline: a registry fetch fails instead of resolving a live package.
  {
    name: 'Validate OpenSpec specs (strict)',
    run: ['npm run openspec:validate'],
    env: { npm_config_offline: 'true' },
    seconds: 3,
  },
  {
    name: 'Validate OpenSpec delta headers and regression tests',
    run: [
      'node --test scripts/qc/openspec-delta-headers.test.mjs',
      'npm run qc:openspec-ci:validate',
    ],
    env: { npm_config_offline: 'true' },
    seconds: 8,
  },
  {
    // Math.random() is forbidden in the combat pipeline outside the listed
    // non-dice paths; the script holds the list.
    name: 'Audit Math.random() in combat pipeline',
    run: ['node scripts/qc/audit-combat-determinism.mjs'],
    seconds: 1,
  },
  {
    name: 'Check and test agent architecture invariants',
    run: ['npm run qc:agent-invariants', 'npm run test:agent-invariants'],
    seconds: 9,
  },
  {
    // Compares the exception list with main's, so it needs main's history.
    name: 'Check and test package boundaries',
    run: ['npm run qc:boundaries', 'npm run test:boundaries'],
    seconds: 17,
  },
  {
    // next-env.d.ts imports the generated route types.
    name: 'Type Check',
    run: ['npx next typegen', 'npm run typecheck'],
    seconds: 10,
  },
  {
    name: 'Desktop Type Check',
    run: ['npm --prefix desktop run type-check'],
    seconds: 3,
  },
  {
    name: 'Desktop Tests',
    run: ['npm --prefix desktop test -- --runInBand'],
    seconds: 15,
  },
  {
    name: 'E2E shard planning and coverage guards',
    run: ['node --test scripts/playwright/*.test.mjs'],
    seconds: 6,
  },
  {
    name: 'Validate BV Parity',
    run: ['npm run validate:bv'],
    gates: ['code'],
    seconds: 10,
  },
  {
    name: 'Test BV converted-input provenance gate',
    run: [
      'npx jest --selectProjects unit --ci --runInBand --cacheDirectory="$RUNNER_TEMP/jest-cache-bv-provenance" --runTestsByPath scripts/__tests__/unit-bv-provenance.test.ts scripts/__tests__/unit-bv-cache-provenance.test.ts',
    ],
    seconds: 25,
  },
  {
    // The schema contract: the generated Zod must match the canonical JSON
    // Schema, and the whole corpus must pass the JSON Schemas (below).
    name: 'Verify generated Zod matches JSON Schema',
    run: ['npm run schema:gen-check'],
    gates: ['code'],
    seconds: 2,
  },
  {
    name: 'Test schema generator fail-closed definitions and clause refine',
    run: [
      'node --test scripts/__tests__/schema-local-definitions.test.mjs scripts/__tests__/refine-conditional-clauses.test.mjs scripts/__tests__/route-safe-parse-issues.test.mjs',
    ],
    gates: ['code'],
    seconds: 2,
  },
  {
    // Drift in any of weapon, ammunition, electronics, misc_equipment,
    // physical_weapon or unit fails. It writes validation-output/, which the
    // budget check must not see change while it indexes the repository.
    name: 'Validate full corpus (all 6 shapes, strict)',
    run: ['npm run units:validate'],
    gates: ['code'],
    after: 'CI budgets',
    seconds: 10,
  },
  {
    name: 'Test equipment catalog generator and resolution guards',
    run: ['node --test scripts/equipment-catalog/*.test.mjs'],
    gates: ['code', 'equipment'],
    seconds: 80,
  },
  {
    // The `a11y` Jest project: **/*.a11y.test.(ts|tsx).
    name: 'A11y Tests',
    run: [
      'npx jest --selectProjects a11y --ci --maxWorkers=2 --cacheDirectory="$RUNNER_TEMP/jest-cache-a11y"',
    ],
    gates: ['code'],
    seconds: 50,
  },
  {
    name: 'Build Storybook',
    run: ['npm run storybook:build'],
    gates: ['storybook'],
    seconds: 70,
  },
];

const TEST_COMMAND =
  /^(npx jest|node --test|npm run test:|npm --prefix desktop test)\b/;

/**
 * The checks without their test commands; a check that only runs tests goes.
 * Tests are off during the repository split (see `tests` in pr-checks.yml).
 */
function withoutTests(checks) {
  return checks
    .map((check) => ({
      ...check,
      run: check.run.filter((command) => !TEST_COMMAND.test(command)),
    }))
    .filter(({ run }) => run.length);
}

/** The checks to run: gates apply only when `gates` (ci-changes output) is given. */
export function selectChecks(checks, { gates, only = [], pullRequest } = {}) {
  const names = new Set(checks.map(({ name }) => name));
  for (const name of only)
    if (!names.has(name)) throw new Error(`Unknown static check: ${name}`);
  for (const { name, after, gates: needed = [] } of checks) {
    if (after !== undefined && !names.has(after))
      throw new Error(`${name} waits for an unknown check: ${after}`);
    for (const gate of gates ? needed : [])
      if (!['true', 'false'].includes(gates[gate]))
        throw new Error(`${name}: gate ${gate} has no value`);
  }
  return checks
    .filter(({ name }) => !only.length || only.includes(name))
    .filter(
      ({ gates: needed = [] }) =>
        !gates || needed.every((gate) => gates[gate] === 'true'),
    )
    .map((check) => ({
      ...check,
      run: (pullRequest && check.pullRequestRun) || check.run,
    }));
}

/** Runs one check's commands in bash; resolves with its log and exit code. */
function runCheck(check, { cwd, env }) {
  const started = Date.now();
  return new Promise((resolve) => {
    const chunks = [];
    const child = spawn('bash', ['-e', '-c', check.run.join('\n')], {
      cwd,
      env: { ...env, ...check.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    const finish = (code) =>
      resolve({
        name: check.name,
        run: check.run,
        code,
        seconds: (Date.now() - started) / 1000,
        log: Buffer.concat(chunks).toString('utf8'),
      });
    child.once('error', (error) => {
      chunks.push(Buffer.from(`${error.message}\n`));
      finish(1);
    });
    // A check killed by a signal has no exit code and did not pass.
    child.once('close', (code) => finish(code ?? 1));
  });
}

/**
 * Starts the longest check first and keeps `jobs` running. Resolves with one
 * result per check; a check whose `after` is not in this run starts at once.
 */
export async function runChecks(
  checks,
  { jobs = 4, cwd = root, env = process.env, onResult = () => {} } = {},
) {
  const waiting = [...checks].sort(
    (a, b) => (b.seconds ?? 0) - (a.seconds ?? 0),
  );
  const unfinished = new Set(checks.map(({ name }) => name));
  const running = new Set();
  const results = [];
  while (waiting.length || running.size) {
    while (running.size < jobs) {
      const index = waiting.findIndex(({ after }) => !unfinished.has(after));
      if (index === -1) break;
      const [check] = waiting.splice(index, 1);
      const task = runCheck(check, { cwd, env }).then((result) => {
        running.delete(task);
        unfinished.delete(result.name);
        results.push(result);
        onResult(result);
      });
      running.add(task);
    }
    if (!running.size) throw new Error('Static checks wait for each other');
    await Promise.race(running);
  }
  return results;
}

/** Workflow-command data escaping (annotation titles also escape , and :). */
const escapeData = (text) =>
  text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeTitle = (text) =>
  escapeData(text).replaceAll(':', '%3A').replaceAll(',', '%2C');

/** The markdown table of the job summary, failures first. */
export function summaryTable(results) {
  const rows = [...results].sort(
    (a, b) =>
      Number(b.code !== 0) - Number(a.code !== 0) || b.seconds - a.seconds,
  );
  return [
    '| Static check | Result | Seconds |',
    '| --- | --- | ---: |',
    ...rows.map(
      ({ name, code, seconds }) =>
        `| ${name} | ${code === 0 ? 'passed' : `**failed** (exit ${code})`} | ${seconds.toFixed(0)} |`,
    ),
  ].join('\n');
}

async function main(argv) {
  if (argv[0] === '--list') {
    console.log(JSON.stringify(STATIC_CHECKS, null, 2));
    return 0;
  }
  const only = [];
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] !== '--only' || !argv[i + 1])
      throw new Error('usage: static-checks.mjs [--list | --only <name>...]');
    only.push(argv[i + 1]);
  }
  const hosted = process.env.GITHUB_ACTIONS === 'true';
  const skipTests =
    hosted && process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch';
  const list = skipTests ? withoutTests(STATIC_CHECKS) : STATIC_CHECKS;
  const checks = selectChecks(list, {
    gates: process.env.CI_GATES ? JSON.parse(process.env.CI_GATES) : undefined,
    only,
    pullRequest: process.env.GITHUB_EVENT_NAME === 'pull_request',
  });
  const env = {
    ...process.env,
    RUNNER_TEMP:
      process.env.RUNNER_TEMP ??
      fs.mkdtempSync(path.join(os.tmpdir(), 'mekstation-static-')),
  };
  const results = await runChecks(checks, {
    env,
    onResult: ({ name, code, seconds, log }) => {
      const line = `${code === 0 ? 'PASS' : 'FAIL'} ${name} (${seconds.toFixed(1)} s)`;
      if (!hosted) console.log(line);
      // A passing log is one folded group; failures print unfolded at the end.
      else if (code === 0)
        console.log(`::group::${line}\n${log}\n::endgroup::`);
      else console.log(line);
    },
  });
  if (!process.env.RUNNER_TEMP)
    fs.rmSync(env.RUNNER_TEMP, { recursive: true, force: true });
  const failed = results.filter(({ code }) => code !== 0);
  for (const { name, code, run, log } of failed) {
    console.log(`\n===== FAILED: ${name} (exit ${code}) =====`);
    console.log(run.map((command) => `$ ${command}`).join('\n'));
    console.log(log);
    if (hosted)
      console.log(
        `::error title=${escapeTitle(`Static check failed: ${name}`)}::${escapeData(`Run it locally: npm run check:static -- --only "${name}"`)}`,
      );
  }
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `${summaryTable(results)}\n`,
    );
  console.log(
    failed.length
      ? `\n${failed.length} of ${results.length} static checks failed: ${failed.map(({ name }) => name).join(', ')}`
      : `\nAll ${results.length} static checks passed`,
  );
  return failed.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 2;
    },
  );
}
