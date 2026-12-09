import { fileURLToPath } from 'node:url';

import { fetchRunJobs, isUnacquiredMacJob } from './budget-aggregate.mjs';

// The last record of a job name across the run's attempts.
function latest(jobs, name) {
  let found = null;
  for (const job of jobs) {
    if (job?.name !== name) continue;
    const attempt = Number(job.run_attempt) || 0;
    const foundAttempt = Number(found?.run_attempt) || 0;
    if (
      !found ||
      attempt > foundAttempt ||
      (attempt === foundAttempt && job.id > found.id)
    )
      found = job;
  }
  return found;
}

/**
 * build-test-mac-retry packs only when Build Test / win passed and
 * Build Test / mac was cancelled without ever getting a runner (D-macretry).
 * Anything else (a real failure, a timeout, an acquired cancel) refuses.
 */
export function macRetryVerdict(jobs) {
  const list = Array.isArray(jobs) ? jobs : [];
  const win = latest(list, 'Build Test / win');
  const mac = latest(list, 'Build Test / mac');
  if (win?.conclusion !== 'success')
    return {
      retry: false,
      reason: `Build Test / win is ${win?.conclusion ?? 'missing'}, not success; no retry`,
    };
  // SIMULATION ONLY (never merged): accept the timed-out leg as unacquired.
  if (mac?.conclusion !== 'cancelled' && !isUnacquiredMacJob(mac))
    return {
      retry: false,
      reason: `Build Test / mac was not an unacquired leg (conclusion ${mac?.conclusion ?? 'missing'}, runner '${mac?.runner_name ?? ''}', ${mac?.steps?.length ?? 0} steps); no retry`,
    };
  return {
    retry: true,
    reason: `Build Test / mac (job ${mac.id}) was never acquired by a runner; retrying on macos-15`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const jobs = await fetchRunJobs({
      repo: process.env.GITHUB_REPOSITORY,
      runId: process.env.GITHUB_RUN_ID,
      token: process.env.GH_TOKEN,
      apiBase: process.env.GITHUB_API_URL,
    });
    if (!jobs) throw new Error('jobs API inputs missing');
    const verdict = macRetryVerdict(jobs);
    if (verdict.retry) console.log(verdict.reason);
    else {
      console.error(verdict.reason);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`mac retry gate: ${error.message}`);
    process.exitCode = 1;
  }
}
