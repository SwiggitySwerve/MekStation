#!/usr/bin/env node
// Delete Actions caches no job can restore again (Actions Cache Prune
// workflow). A restore takes the exact key, else the NEWEST entry under a
// restore-keys prefix, so within one ref and one key family (the key with its
// hashes and trailing day or run id stripped) only the newest entry is
// reachable. Superseded daily snapshots, per-run Jest result seeds and old
// lockfile hashes only push live caches toward the 10 GB cap, where GitHub
// evicts least-recently-used entries, warm ones included.
// Per ref and family: the newest entry is always kept; the one before it is
// kept while it was used in the last day (a restore in flight when the newer
// one landed); the rest are deleted. The caches of a closed pull request
// or a deleted branch are all deleted: no later run can read them. A branch
// counts as deleted only when a full branch listing that has main in it does
// not have the branch; any other branch listing deletes nothing at all.
// Deletes only when PRUNE_LIVE is "true" (the workflow's go-live constant)
// and --dry-run is absent; otherwise it lists and logs the same plan.
// A run spends at most REQUEST_BUDGET (250) API requests, listing and retries
// included: a quarter of the GITHUB_TOKEN's 1,000 an hour, which every
// workflow in the repository shares (PR Checks' required Lint and Test
// among them). About 380 entries a day are saved; listing takes ~15
// requests, so 8 runs a day delete up to ~235 each, and the ~1,200 backlog
// clears in about 6-7 runs. A run first reads GET /rate_limit (not counted
// by GitHub, nor here) and spends at most the core requests left above
// RATE_FLOOR (750), so however often main's PR Checks trigger it, the prune
// never takes the token below 750 requests left in the hour; at or below
// the floor it lists and deletes nothing and exits 0. If the read fails, the
// budget is FALLBACK_BUDGET (25): 9 runs (the busiest hour seen: 8 PR Checks
// completions plus the cron) take at most 225, under the 250 a 1,000-an-hour
// token has above the floor. It also stops starting requests after
// RUN_DEADLINE_MS (7 min), so slow 5xx responses (GitHub ends a REST request
// after 10 s) cannot run into the job's 10-minute timeout. Every delete
// stands alone and each run plans afresh from a new listing, oldest first,
// so a stopped run leaves no half-done state; the next run continues.
// A failed request (a delete, or a listing page):
// - 404 on a delete: already gone (evicted, or deleted by someone else);
//   count it, go on.
// - 429, or a rate limit (a message naming one, secondary included, or
//   retry-after): stop cleanly, exit 0; other workflows spent the hour.
// - 5xx: retry after RETRY_DELAYS_MS (each retry counts against the
//   budget); if it persists, stop cleanly, exit 0: GitHub is having a bad
//   time and the next run retries.
// - 401 or 403 that is not a rate limit: stop at once and exit 1. The token
//   cannot delete, every further request would fail the same way, and a
//   red run gets someone to fix the permission.
// - Anything else: on a delete, log it, go on, exit 1 at the end; on a
//   listing page (a 404 included), exit 1 with nothing deleted.
// Every stop logs how many planned deletions are left; a stop while listing
// deletes nothing.
// Usage: PRUNE_LIVE=true --repo <owner/name> [--dry-run]
// Needs GH_TOKEN with actions:write (when live) and pull-requests:read.

import { fileURLToPath } from 'node:url';

import { ghRequest } from './pr-cache-cleanup.mjs';
import { coreRemaining } from './rate-limit.mjs';

export const KEEP = 2;
export const IDLE_HOURS = 24;
export const REQUEST_BUDGET = 250;
export const RATE_FLOOR = 750;
export const FALLBACK_BUDGET = 25;
// Worst case, every delete retried twice: 83 x 3 s of backoff plus 250 gh
// calls at ~1 s stays inside the job's 10-minute timeout.
export const RETRY_DELAYS_MS = [1000, 2000];
export const RUN_DEADLINE_MS = 7 * 60e3;

/** The key minus what supersedes it: hashes and a trailing day or run id. */
export function cacheFamily(key) {
  return key.replace(/[0-9a-f]{32,}/g, '<hash>').replace(/-\d{8,}$/, '-<n>');
}

export function prNumber(ref) {
  return /^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? null;
}

/** The branch a cache belongs to; null for main, a pull request or a tag. */
function sideBranch(ref) {
  const name = /^refs\/heads\/(.+)$/.exec(ref)?.[1] ?? null;
  return name === 'main' ? null : name;
}

/**
 * Pure plan: which listed caches to delete, given the open PR numbers and the
 * existing branch names. Without `branches` no branch counts as deleted.
 */
export function planPrune(caches, { now, openPrs, branches }) {
  const doomed = [];
  const groups = new Map();
  for (const cache of caches) {
    const pr = prNumber(cache.ref);
    if (pr && !openPrs.has(pr)) {
      doomed.push({ cache, reason: 'closed-pr' });
      continue;
    }
    const branch = sideBranch(cache.ref);
    if (branch && branches && !branches.has(branch)) {
      doomed.push({ cache, reason: 'deleted-branch' });
      continue;
    }
    const group = `${cache.ref}\n${cacheFamily(cache.key)}`;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(cache);
  }
  const idleBefore = now - IDLE_HOURS * 3600e3;
  for (const entries of groups.values()) {
    entries.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    entries.forEach((cache, rank) => {
      if (rank === 0) return;
      if (rank < KEEP && Date.parse(cache.last_accessed_at) >= idleBefore)
        return;
      doomed.push({ cache, reason: 'superseded' });
    });
  }
  // Oldest first, so a run cut short by the budget frees the oldest.
  return doomed.sort(
    (a, b) => Date.parse(a.cache.created_at) - Date.parse(b.cache.created_at),
  );
}

/** Every page of a listing, or why to stop; other failures throw. */
async function listAll(send, endpoint, field) {
  const all = [];
  for (let page = 1; ; page++) {
    const { response, stop, error } = await send(
      `${endpoint}${endpoint.includes('?') ? '&' : '?'}per_page=100&page=${page}`,
    );
    if (stop) return { stop, error };
    if (error) throw error;
    const batch = field ? response?.[field] : response;
    if (!Array.isArray(batch)) throw new Error(`Invalid listing: ${endpoint}`);
    all.push(...batch);
    if (batch.length < 100) return { all };
  }
}

/** The error policy's class of a failed request (header), or null. */
function policyStop(error) {
  if (error.status === 404) return null;
  if (error.status === 429 || /rate limit|retry-after/i.test(error.message))
    return 'rate-limit';
  if (error.status === 401 || error.status === 403) return 'permission';
  if (error.status >= 500) return 'server-error';
  return null;
}

/** Thin I/O runner; tests inject the gh transport, clock and output. */
export async function pruneCaches(
  { repo, dryRun = false, budget: cap = REQUEST_BUDGET },
  {
    request = ghRequest,
    now = Date.now(),
    log = console.log,
    warn = console.warn,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    clock = Date.now,
  } = {},
) {
  let requests = 0;
  const started = clock();
  const nothingDone = (stopped) => ({
    listed: 0,
    planned: 0,
    kept: 0,
    deleted: 0,
    gone: 0,
    failed: 0,
    stopped,
    left: 0,
    requests,
    families: {},
  });
  // The rate floor (header). The read is free, so it is not one of the
  // budget's requests.
  let remaining = null;
  let unread = 'no core remaining count';
  try {
    remaining = coreRemaining(await request('rate_limit'));
  } catch (error) {
    unread = error.message;
  }
  if (remaining !== null && remaining <= RATE_FLOOR) {
    log(
      `Rate limit: ${remaining} core requests remaining, at or below the floor of ${RATE_FLOOR}: no deletes this run.`,
    );
    return nothingDone('rate-floor');
  }
  const budget = Math.min(
    cap,
    remaining === null ? FALLBACK_BUDGET : remaining - RATE_FLOOR,
  );
  log(
    remaining === null
      ? `Rate limit unknown (${unread}): fallback budget of ${budget} requests.`
      : `Rate limit: ${remaining} core requests remaining, floor ${RATE_FLOOR}: budget ${budget} requests.`,
  );
  // One request under the error policy (header): its response, why to stop,
  // or an error the caller handles.
  const send = async (endpoint, options) => {
    for (let attempt = 0; ; attempt++) {
      if (requests >= budget) return { stop: 'budget' };
      if (clock() - started >= RUN_DEADLINE_MS) return { stop: 'deadline' };
      try {
        requests++;
        return { response: await request(endpoint, options) };
      } catch (error) {
        // gh prints a non-JSON error body (a gateway's 502 page) as a bare
        // "gh: HTTP 502", which ghRequest's "(HTTP nnn)" match misses.
        error.status ??=
          Number(/HTTP (\d{3})/.exec(error.message)?.[1]) || undefined;
        const stop = policyStop(error);
        if (stop === 'server-error' && attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt]);
          continue;
        }
        if (stop === 'rate-limit') return { stop };
        if (stop) return { stop, error };
        return { error };
      }
    }
  };
  const stopReason = (stop) =>
    ({
      budget: `the request budget (${budget})`,
      deadline: `the run deadline (${RUN_DEADLINE_MS / 1000} s)`,
      'rate-limit': 'the API rate limit',
      'server-error': `a server error that persisted through ${RETRY_DELAYS_MS.length} retries`,
      permission: 'a permission error (HTTP 401/403, not a rate limit)',
    })[stop];
  const remove = async (id) => {
    const { stop, error } = await send(`repos/${repo}/actions/caches/${id}`, {
      method: 'DELETE',
    });
    if (stop) return { stop, error };
    if (error?.status === 404) return { state: 'gone' };
    if (error) return { state: 'failed', error };
    return { state: 'deleted' };
  };
  // Oldest first: an entry saved mid-listing lands on the last page, so a
  // page shift can hide only entries newer than every one already seen.
  const listed = await listAll(
    send,
    `repos/${repo}/actions/caches?sort=created_at&direction=asc`,
    'actions_caches',
  );
  const open = listed.stop
    ? listed
    : await listAll(send, `repos/${repo}/pulls?state=open`);
  // Read after the caches, so a branch made meanwhile is in it; skipped when
  // no cache belongs to a side branch.
  const heads =
    !listed.stop && !open.stop && listed.all.some((c) => sideBranch(c.ref))
      ? await listAll(send, `repos/${repo}/branches`)
      : {};
  const listStop = listed.stop ?? open.stop ?? heads.stop;
  if (listStop) {
    const error = listed.error ?? open.error ?? heads.error;
    if (error) warn(`Could not list: ${error.message}`);
    log(
      `Stopped at ${stopReason(listStop)} after ${requests} requests while listing; nothing was deleted, the next run lists again.`,
    );
    return nothingDone(listStop);
  }
  const caches = [...new Map(listed.all.map((c) => [c.id, c])).values()];
  const openPrs = new Set(open.all.map((pr) => String(pr.number)));
  const branches = heads.all && new Set(heads.all.map((b) => b.name));
  if (branches && !branches.has('main'))
    throw new Error('Branch listing without main: nothing was deleted.');
  const doomed = planPrune(caches, { now, openPrs, branches });
  const outcome = new Map();
  let stopped = null;
  for (const { cache, reason } of doomed) {
    const entry =
      `${cache.key} ref=${cache.ref} bytes=${cache.size_in_bytes}` +
      ` last-access=${cache.last_accessed_at} (${reason})`;
    if (dryRun) {
      outcome.set(cache.id, 'deleted');
      log(`Would delete ${entry}`);
      continue;
    }
    const { state, stop, error } = await remove(cache.id);
    if (error) warn(`Could not delete ${entry}: ${error.message}`);
    if (stop) {
      stopped = stop;
      break;
    }
    outcome.set(cache.id, state);
    if (state !== 'failed')
      log(`${state === 'deleted' ? 'Deleted' : 'Already gone'} ${entry}`);
  }
  const left = doomed.filter(({ cache }) => !outcome.has(cache.id)).length;
  if (stopped) {
    log(
      `Stopped at ${stopReason(stopped)} after ${requests} requests; ${left} planned deletion(s) left for the next run.`,
    );
  }
  const families = new Map();
  const count = { kept: 0, deleted: 0, gone: 0, failed: 0 };
  for (const cache of caches) {
    const state = outcome.get(cache.id) ?? 'kept';
    count[state]++;
    // A failed delete leaves the entry in place: it counts as kept.
    const column = state === 'deleted' ? 'deleted' : 'kept';
    if (state === 'gone') continue;
    const family = cacheFamily(cache.key);
    const row = families.get(family) ?? {
      kept: 0,
      keptBytes: 0,
      deleted: 0,
      deletedBytes: 0,
    };
    row[column]++;
    row[`${column}Bytes`] += cache.size_in_bytes ?? 0;
    families.set(family, row);
  }
  const verb = dryRun ? 'would delete' : 'deleted';
  const rows = [...families].sort(
    (a, b) => b[1].deletedBytes - a[1].deletedBytes,
  );
  const total = rows.reduce(
    (sum, [, r]) => ({
      kept: sum.kept + r.kept,
      keptBytes: sum.keptBytes + r.keptBytes,
      deleted: sum.deleted + r.deleted,
      deletedBytes: sum.deletedBytes + r.deletedBytes,
    }),
    { kept: 0, keptBytes: 0, deleted: 0, deletedBytes: 0 },
  );
  log(`\nSummary per key family (${verb} / kept, count and bytes):`);
  for (const [family, r] of [...rows, ['TOTAL', total]])
    log(
      `${family}: ${verb} ${r.deleted} (${r.deletedBytes} B), kept ${r.kept} (${r.keptBytes} B)`,
    );
  log(
    `${caches.length} listed; ${verb} ${count.deleted}, kept ${count.kept}` +
      `, ${count.gone} already gone, ${count.failed} failed.`,
  );
  return {
    listed: caches.length,
    planned: doomed.length,
    ...count,
    stopped,
    left,
    requests,
    families: Object.fromEntries(families),
  };
}

/** The workflow's entry point; returns the exit code. */
export async function runCli(argv, env, deps = {}) {
  const error = deps.error ?? console.error;
  const index = argv.indexOf('--repo');
  const repo = index === -1 ? undefined : argv[index + 1];
  if (!repo) {
    error('usage: PRUNE_LIVE=true --repo <owner/name> [--dry-run]');
    return 2;
  }
  const live = env.PRUNE_LIVE === 'true' && !argv.includes('--dry-run');
  (deps.log ?? console.log)(
    live
      ? 'Live run: deleting.'
      : `Dry run (PRUNE_LIVE=${JSON.stringify(env.PRUNE_LIVE ?? null)}${argv.includes('--dry-run') ? ', --dry-run' : ''}): listing only, nothing is deleted.`,
  );
  try {
    const result = await pruneCaches({ repo, dryRun: !live }, deps);
    return result.failed || result.stopped === 'permission' ? 1 : 0;
  } catch (e) {
    error(e.message);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await runCli(process.argv.slice(2), process.env);
