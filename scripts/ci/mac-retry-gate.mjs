import { fileURLToPath } from 'node:url';

import { fetchRunJobs, isUnacquiredMacJob } from './required-check.mjs';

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
 * The Mac retry of PR Checks and Desktop Packs packs only when `<name> / win`
 * passed and `<name> / mac` was cancelled without ever getting a runner
 * (D-macretry). Anything else (a real failure, a timeout, an acquired cancel)
 * refuses.
 */
export function macRetryVerdict(jobs, name = 'Build Test') {
  const list = Array.isArray(jobs) ? jobs : [];
  const win = latest(list, `${name} / win`);
  const mac = latest(list, `${name} / mac`);
  if (win?.conclusion !== 'success')
    return {
      retry: false,
      reason: `${name} / win is ${win?.conclusion ?? 'missing'}, not success; no retry`,
    };
  if (!isUnacquiredMacJob(mac))
    return {
      retry: false,
      reason: `${name} / mac was not an unacquired leg (conclusion ${mac?.conclusion ?? 'missing'}, runner '${mac?.runner_name ?? ''}', ${mac?.steps?.length ?? 0} steps); no retry`,
    };
  return {
    retry: true,
    reason: `${name} / mac (job ${mac.id}) was never acquired by a runner; retrying on macos-15`,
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
    const verdict = macRetryVerdict(jobs, process.argv[2]);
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
