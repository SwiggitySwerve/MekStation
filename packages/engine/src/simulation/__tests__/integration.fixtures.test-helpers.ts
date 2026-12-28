export function readPositiveIntEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

// Wall-clock budgets are asserted where a perf lane pins them: the PR "Perf
// Smoke Tests" job (pr-checks.yml) and the nightly "Full Statistical + Perf
// Proofs" job (nightly-validation.yml) run integration.test.ts with --runInBand
// and set every SIMULATION_PROFILE_*_BUDGET_MS. A default multi-worker run measures
// CPU contention, not the engine (check 5: 3,288 ms/game in a full local run
// against ~850 ms alone), so it runs the same games without the time check.
// SIMULATION_PERF_ASSERTIONS=true (the simulation.test.ts perfIt opt-in, also
// set by the nightly lane) asserts the defaults above in a local run.
export function expectWithinPinnedBudget(
  budgetEnv: string,
  elapsedMs: number,
  budgetMs: number,
): void {
  if (
    process.env[budgetEnv] ||
    process.env.SIMULATION_PERF_ASSERTIONS === 'true'
  )
    expect(elapsedMs).toBeLessThan(budgetMs);
}
