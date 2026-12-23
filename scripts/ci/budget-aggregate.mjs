import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const MAC_UNACQUIRED_MESSAGE =
  'macOS runner never acquired (GitHub arm64 capacity); re-run failed jobs';

const REPO_RE = /^[^/\s]+\/[^/\s]+$/;
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const MAX_JOB_PAGES = 10;
// GitHub reports a matrix job whose leg was never acquired as `abandoned`
// in `needs` (run 48351185634 attempt 1); the docs list only `cancelled`.
const STOPPED_RESULTS = new Set(['cancelled', 'abandoned']);

const REQUIRED_CHECK = 'Lint and Test';
export const DRAFT_MESSAGE =
  'Draft pull request: every check a draft runs passed. The browser, simulation and build jobs wait; mark it ready for review to run them';

/**
 * Throws unless every expected job passed or proved a gate false. A draft's
 * partial run also throws when it would report as the required check: its job
 * has another name (`checkName`), so that would mean the name and the draft
 * fact disagree. Returns whether this was a draft's run.
 */
export function assertJobResults(
  expected,
  gates,
  needs,
  retries = {},
  checkName = REQUIRED_CHECK,
) {
  if (
    !Array.isArray(expected) ||
    !expected.length ||
    !needs ||
    JSON.stringify(Object.keys(needs).sort()) !==
      JSON.stringify([...expected].sort())
  )
    throw new Error('Missing or unknown job results');
  if (!gates || Object.keys(gates).some((id) => !expected.includes(id)))
    throw new Error('Unknown gated job');
  if (
    !retries ||
    typeof retries !== 'object' ||
    Array.isArray(retries) ||
    Object.entries(retries).some(
      ([retry, of]) =>
        !expected.includes(retry) ||
        !expected.includes(of) ||
        Object.hasOwn(retries, of),
    ) ||
    new Set(Object.values(retries)).size !== Object.keys(retries).length
  )
    throw new Error('Unknown retry job');
  const retryOf = Object.fromEntries(
    Object.entries(retries).map(([retry, of]) => [of, retry]),
  );
  const outputs = needs['detect-changes']?.outputs;
  for (const id of expected) {
    // A retry job is judged with the job it retries.
    if (Object.hasOwn(retries, id)) continue;
    const result = needs[id]?.result;
    const retry = retryOf[id];
    if (retry) {
      const retried = needs[retry]?.result;
      // Only a cancelled or abandoned job may be made good, and only by its
      // retry passing.
      if (STOPPED_RESULTS.has(result) && retried === 'success') continue;
      if (retried !== 'skipped')
        throw new Error(
          `${id}=${result}, ${retry}=${retried}: no single passing leg`,
        );
    }
    if (result === 'success') continue;
    // A gated job's `if:` is the conjunction of these gates, so any one
    // 'false' explains the skip (a draft's `ready`, or a path gate).
    const gate = gates[id];
    if (
      result !== 'skipped' ||
      !Array.isArray(gate) ||
      !gate.length ||
      gate.some((name) => typeof name !== 'string') ||
      !gate.some((name) => outputs?.[name] === 'false')
    )
      throw new Error(`${id}=${result}: did not pass or prove a gate false`);
  }
  const draft = outputs?.ready === 'false';
  if (draft && checkName === REQUIRED_CHECK)
    throw new Error(
      `A draft's partial run must not report as ${REQUIRED_CHECK}. ${DRAFT_MESSAGE}`,
    );
  return draft;
}

export function isUnacquiredMacJob(job) {
  if (!job || typeof job !== 'object') return false;
  if (job.conclusion !== 'cancelled') return false;
  if (String(job.runner_name ?? '').trim() !== '') return false;
  if (typeof job.runner_id === 'number' && job.runner_id > 0) return false;
  if (Array.isArray(job.steps) && job.steps.length > 0) return false;
  return (
    Array.isArray(job.labels) &&
    job.labels.some((label) => /^macos/i.test(String(label)))
  );
}

export function findUnacquiredMacJobs(jobs) {
  return (Array.isArray(jobs) ? jobs : []).filter(isUnacquiredMacJob);
}

async function fetchJobPages(
  { repo, runId, token, apiBase, fetchImpl = fetch, timeoutMs = 10000 },
  path,
) {
  if (
    !REPO_RE.test(String(repo ?? '')) ||
    !POSITIVE_INT_RE.test(String(runId ?? '')) ||
    typeof token !== 'string' ||
    token.length === 0
  )
    return null;
  const base = String(apiBase || 'https://api.github.com').replace(/\/+$/, '');
  const jobs = [];
  for (let page = 1; page <= MAX_JOB_PAGES; page++) {
    const url = `${base}/repos/${repo}/actions/runs/${runId}/${path}per_page=100&page=${page}`;
    const response = await fetchImpl(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok)
      throw new Error(`GitHub jobs API HTTP ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload?.jobs))
      throw new Error('GitHub jobs API returned malformed jobs array');
    jobs.push(...payload.jobs);
    if (payload.jobs.length < 100) break;
  }
  return jobs;
}

/** Jobs of one run attempt. */
export async function fetchAttemptJobs({ attempt, ...options }) {
  if (!POSITIVE_INT_RE.test(String(attempt ?? ''))) return null;
  return fetchJobPages(options, `attempts/${attempt}/jobs?`);
}

/** Jobs of every attempt of a run; a re-run's reused jobs keep their record. */
export async function fetchRunJobs(options) {
  return fetchJobPages(options, 'jobs?filter=all&');
}

export async function diagnoseUnacquiredMacFailure(
  needs,
  { env = process.env, fetchJobs = fetchAttemptJobs } = {},
) {
  if (
    !needs ||
    typeof needs !== 'object' ||
    !Object.values(needs).some((entry) => STOPPED_RESULTS.has(entry?.result))
  )
    return null;
  try {
    const jobs = await fetchJobs({
      repo: env.GITHUB_REPOSITORY,
      runId: env.GITHUB_RUN_ID,
      attempt: env.GITHUB_RUN_ATTEMPT,
      token: env.GH_TOKEN,
      apiBase: env.GITHUB_API_URL || 'https://api.github.com',
    });
    if (!Array.isArray(jobs)) return null;
    const unacquired = findUnacquiredMacJobs(jobs);
    if (unacquired.length === 0) return null;
    // A superseded or manually cancelled run also leaves a queued mac leg
    // with no runner, and usually cancels other jobs too, so name capacity
    // only when every cancelled job is an unacquired mac leg. A cancel that
    // lands after every other job finished still looks like capacity; the
    // job stays red either way.
    const cancelled = jobs.filter((job) => job?.conclusion === 'cancelled');
    if (cancelled.length !== unacquired.length) return null;
    return {
      message: MAC_UNACQUIRED_MESSAGE,
      jobs: unacquired.map((job) => job.name).filter(Boolean),
    };
  } catch {
    return null;
  }
}

export function formatDiagnosis(diagnosis, env = process.env) {
  if (!diagnosis) return [];
  const suffix = diagnosis.jobs?.length
    ? ` (${diagnosis.jobs.join(', ')})`
    : '';
  const lines = [`${diagnosis.message}${suffix}`];
  if (env.GITHUB_ACTIONS === 'true')
    lines.push(`::error title=macOS runner acquisition::${diagnosis.message}`);
  return lines;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let parsedNeeds = null;
  try {
    const config = JSON.parse(
      fs.readFileSync('config/ci/budgets.json', 'utf8'),
    );
    const expected = Object.keys(config.timeouts).filter(
      (id) => id !== 'lint-and-test',
    );
    parsedNeeds = JSON.parse(process.env.NEEDS_JSON);
    const draft = assertJobResults(
      expected,
      JSON.parse(process.env.GATES_JSON),
      parsedNeeds,
      JSON.parse(process.env.RETRIES_JSON ?? '{}'),
      process.env.CHECK_NAME,
    );
    console.log(
      draft
        ? `::notice title=Draft::${DRAFT_MESSAGE}`
        : 'Every fan-out job passed or proved its gate false',
    );
  } catch (error) {
    // Red and the real cause first; the diagnosis below only adds a line.
    process.exitCode = 1;
    console.error(error.message);
    const diagnosis = await diagnoseUnacquiredMacFailure(parsedNeeds);
    for (const line of formatDiagnosis(diagnosis)) console.error(line);
  }
}
