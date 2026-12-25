/**
 * Which CI jobs run a Jest file outside a perf lane, and with what env, for
 * `no-ungated-wall-clock-budgets` (wall-clock-budget-gates.mjs).
 */
import { createRequire } from 'node:module';

import { COMBAT_PROOF_TEST } from '../ci/ci-changes.mjs';

const require = createRequire(import.meta.url);
const {
  perfSensitiveTestPatterns,
} = require('../../config/jest/perf-sensitive.js');
const { corpusSuites } = require('../../config/jest/corpus-suites.js');

/**
 * The perf-relevant env of each CI job that runs Jest files outside a perf
 * lane (.github/workflows/pr-checks.yml, nightly-validation.yml), as values of
 * MODELED_ENV_VARS.
 */
export const JOB_ENVS = {
  // PR Checks › the four package jobs › "Run package tests": the `unit` project.
  packageTests: {
    JEST_EXCLUDE_PERF_SENSITIVE: 'true',
    JEST_SPLIT_CORPUS: 'true',
  },
  // Nightly › Coverage Thresholds (every `unit` file, corpus suites
  // included) and PR Simulation Checks' coverage summary step.
  coverage: { JEST_EXCLUDE_PERF_SENSITIVE: 'true' },
  // PR Checks › Catalog, Combat and Model Tests › "Run corpus tests".
  corpus: { JEST_SPLIT_CORPUS: 'true' },
  // PR Checks › Static Checks › "A11y Tests": the `a11y` project, no perf env.
  a11y: {},
  // PR Checks › Static Checks › "Test BV converted-input provenance gate":
  // BV_PROVENANCE_FILES, `unit` project.
  bvProvenance: {},
  // PR Checks › Catalog, Combat and Model Tests › "Run full-size combat
  // proofs": COMBAT_PROOF_TEST, perf-sensitive, `unit` project, no perf env.
  combatProofs: {},
};
export const BV_PROVENANCE_FILES = [
  'scripts/unit-parity/__tests__/unit-bv-provenance.test.ts',
  'scripts/unit-parity/__tests__/unit-bv-cache-provenance.test.ts',
];

/**
 * The variables whose value in each job is known: JOB_ENVS sets them or they
 * are unset (check-agent-invariants.test.mjs pins every modeled workflow, job
 * and step env against this list). Any other variable, including NODE_ENV,
 * JEST_WORKER_ID and the Actions defaults, may be set and is UNKNOWN.
 */
export const MODELED_ENV_VARS = new Set([
  'JEST_EXCLUDE_PERF_SENSITIVE',
  'JEST_SPLIT_CORPUS',
  'SIMULATION_PERF_ASSERTIONS',
  // Budget overrides that also switch a budget on (fogOfWar, MatchStoreStress,
  // performance.test.tsx).
  'FOG_OF_WAR_BROADCAST_BUDGET_MS',
  'MATCH_STORE_APPEND_BUDGET_MS',
  'VIRTUALIZED_RENDER_BUDGET_MS',
]);

const perfSensitiveRes = perfSensitiveTestPatterns.map((p) => new RegExp(p));
const isPerfSensitive = (relFile) =>
  perfSensitiveRes.some((re) => re.test(relFile));
const splitSuites = new Set(corpusSuites);

/** Envs of the jobs that run Jest entry file `entry` outside a perf lane. */
export function jobEnvsFor(entry) {
  if (entry.includes('.a11y.test.')) return [JOB_ENVS.a11y];
  const lanes = [
    ...(BV_PROVENANCE_FILES.includes(entry) ? [JOB_ENVS.bvProvenance] : []),
    ...(entry === COMBAT_PROOF_TEST ? [JOB_ENVS.combatProofs] : []),
  ];
  const coverage = isPerfSensitive(entry) ? [] : [JOB_ENVS.coverage];
  if (splitSuites.has(entry)) return [JOB_ENVS.corpus, ...coverage, ...lanes];
  return isPerfSensitive(entry)
    ? lanes
    : [JOB_ENVS.packageTests, ...coverage, ...lanes];
}
