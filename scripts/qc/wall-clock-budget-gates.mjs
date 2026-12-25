/**
 * Rule `no-ungated-wall-clock-budgets`: a Jest test must not bound a wall-clock
 * measurement where a CI job without a perf lane's SIMULATION_PERF_ASSERTIONS
 * can run it. Those jobs run many workers on a shared runner, so such an
 * assertion measures contention, not the code (PR Checks run 48866063258:
 * scenario generation measured 10.83 ms against a 10 ms budget).
 *
 * A measurement is an identifier assigned from a clock read minus something
 * (`Date.now() - start`, `performance.now() - t0`, `process.hrtime...`), any
 * value derived from one, or a `.durationMs` field that is not a literal object
 * field. Dividing by a measurement gives a throughput (`ops / elapsed`).
 * A budget assertion bounds time from above or throughput from below, in any
 * form: `expect(elapsed).toBeLessThan(5)`, `expect(5).toBeGreaterThan(elapsed)`,
 * `expect(elapsed < 5).toBe(true)`, `expect(opsPerSec).toBeGreaterThan(100)`.
 *
 * It is gated when, in every job env that runs a Jest file loading it
 * (JOB_ENVS), an enclosing gate is closed: a runner such as
 * `perfIt = cond ? it : it.skip`, an `if` / `&&` / `?:` branch, or an earlier
 * `if (cond) return;`. Conditions are evaluated against that job's env, so
 * polarity counts: a block that runs only when JEST_EXCLUDE_PERF_SENSITIVE is
 * true is open in the shards. A condition that cannot be evaluated, such as one
 * reading a variable outside MODELED_ENV_VARS, counts as open. Files matching config/jest/perf-sensitive.js are absent from the `unit`
 * jobs, so only the corpus/roadmap envs apply to them, if they are split suites.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { aliasPaths } from '../lib/package-roots.cjs';
import { openParseStore } from './parse-store.cjs';
import { JOB_ENVS, jobEnvsFor } from './wall-clock-gate-env.mjs';

const require = createRequire(import.meta.url);
const local = (name) => fileURLToPath(new URL(name, import.meta.url));
const PARSER = local('./wall-clock-budgets.mjs');

/** Loads TypeScript, so it runs only for text the store does not know. */
const parse = (suffix, text) => require(PARSER).readTest(`file${suffix}`, text);

const JEST_ENTRY_RE = /\.(test|spec)\.(js|ts|tsx)$/;
const JEST_SOURCE_RE = /\.(test|spec|test-helpers)\.(js|ts|tsx)$/;

/** The paths a local import can name, in resolution order. */
const importPaths = (relFile, specifier) =>
  specifier.startsWith('.')
    ? [path.posix.join(path.posix.dirname(relFile), specifier)]
    : aliasPaths(specifier);

/**
 * @param {string} root repository root
 * @param {string[]} codeFiles repo-relative POSIX paths under the Jest roots
 * @param {(rule: string, file: string, line: number, message: string) => void} add
 */
export function checkWallClockBudgets(root, codeFiles, add) {
  const sources = codeFiles.filter((f) => JEST_SOURCE_RE.test(f));
  const byStem = new Map(
    sources.map((f) => [f.replace(/\.(js|ts|tsx)$/, ''), f]),
  );
  const store = openParseStore('jest-files', [
    PARSER,
    local('./wall-clock-gate-env.mjs'),
  ]);
  const budgets = new Map();
  const importers = new Map(sources.map((f) => [f, []]));

  for (const relFile of sources) {
    const text = fs.readFileSync(path.join(root, relFile), 'utf8');
    const { localImports, openBudgets } = store.get(relFile, text, parse);
    for (const specifier of localImports) {
      const resolved = importPaths(relFile, specifier)
        .map((target) => byStem.get(target.replace(/\.(js|ts|tsx)$/, '')))
        .find(Boolean);
      if (resolved) importers.get(resolved).push(relFile);
    }
    if (openBudgets.length > 0) budgets.set(relFile, openBudgets);
  }
  store.save();

  /** Jest entry files that load `relFile`, directly or through helpers. */
  const entriesOf = (relFile) => {
    const entries = new Set();
    const seen = new Set([relFile]);
    const queue = [relFile];
    while (queue.length > 0) {
      const file = queue.pop();
      if (JEST_ENTRY_RE.test(file)) entries.add(file);
      for (const importer of importers.get(file) ?? []) {
        if (!seen.has(importer)) {
          seen.add(importer);
          queue.push(importer);
        }
      }
    }
    return [...entries];
  };

  for (const [relFile, found] of budgets) {
    const entries = entriesOf(relFile);
    // A helper no entry is seen to load may run anywhere.
    const envs = new Set(
      entries.length > 0
        ? entries.flatMap(jobEnvsFor)
        : Object.values(JOB_ENVS),
    );
    for (const { line, received, openIn } of found) {
      if (!openIn.some((job) => envs.has(JOB_ENVS[job]))) continue;
      add(
        'no-ungated-wall-clock-budgets',
        relFile,
        line,
        `Wall-clock budget '${received}' runs in a CI job without SIMULATION_PERF_ASSERTIONS ` +
          '(PR unit shards, corpus/roadmap tests, a11y tests, the full-size combat proofs or the Nightly coverage job). ' +
          'Gate it so it is skipped there (perfIt = SIMULATION_PERF_ASSERTIONS === "true" ? it : it.skip, or an if) and run the file in a perf lane, ' +
          'or assert a deterministic bound instead.',
      );
    }
  }
}
