/**
 * Jest test files that JEST_EXCLUDE_PERF_SENSITIVE=true removes from the
 * `unit` project (see jest.config.js). PR package tests, the Simulation Checks
 * coverage step and the Nightly coverage job set that variable; the files run
 * for real in the perf lanes (Simulation Checks, Nightly full-statistical-proofs,
 * `npm run test:perf-sensitive`). `qc:agent-invariants` reads the same patterns
 * to decide which wall-clock budget assertions are already kept out of those
 * jobs.
 */
const perfSensitiveSimulationTestPattern =
  'src[/\\\\]simulation[/\\\\]__tests__[/\\\\](integration|simulation-combat-integration|swarm-pilot-skills-batch|swarm-throughput)\\.test\\.ts$';

// Wall-clock frame budgets measured in jsdom; they fail on a loaded machine
// (e.g. with the dev server running), so they run in the perf-sensitive lane.
const perfSensitiveFrameBudgetTestPattern =
  'src[/\\\\]components[/\\\\]gameplay[/\\\\]__tests__[/\\\\]perfBudgets\\.test\\.tsx$';

// Writes 300 recordings (~1,500 small files) before it measures; a stalled
// shard VM's disk pushed that setup past Jest's 30 s timeout (2.3.104).
const perfSensitiveDiskCostTestPattern =
  'src[/\\\\]lib[/\\\\]replay-library[/\\\\]__tests__[/\\\\]storedBvRepair\\.cost\\.test\\.ts$';

module.exports = {
  perfSensitiveTestPatterns: [
    perfSensitiveSimulationTestPattern,
    perfSensitiveFrameBudgetTestPattern,
    perfSensitiveDiskCostTestPattern,
  ],
};
