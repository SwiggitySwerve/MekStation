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
// one landed); the rest are deleted. A closed pull request's caches are all
// deleted (PR Cache Cleanup misses a close it was not triggered for).
// Deletes only when PRUNE_LIVE is "true" (the workflow's go-live constant)
// and --dry-run is absent; otherwise it lists and logs the same plan.
// A run spends at most REQUEST_BUDGET API requests, below the GITHUB_TOKEN's
// 1,000 an hour that other workflows share. Every delete stands alone and
// each run plans afresh from a new listing, oldest first, so a run stopped
// by the budget leaves no half-done state; the next run continues.
// Usage: PRUNE_LIVE=true --repo <owner/name> [--dry-run]
// Needs GH_TOKEN with actions:write (when live) and pull-requests:read.

import { fileURLToPath } from 'node:url';

import { ghRequest } from './pr-cache-cleanup.mjs';

export const KEEP = 2;
export const IDLE_HOURS = 24;
export const REQUEST_BUDGET = 600;

/** The key minus what supersedes it: hashes and a trailing day or run id. */
export function cacheFamily(key) {
  return key.replace(/[0-9a-f]{32,}/g, '<hash>').replace(/-\d{8,}$/, '-<n>');
}

export function prNumber(ref) {
  return /^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? null;
}

/** Pure plan: which listed caches to delete, given the open PR numbers. */
export function planPrune(caches, { now, openPrs }) {
  const doomed = [];
  const groups = new Map();
  for (const cache of caches) {
    const pr = prNumber(cache.ref);
    if (pr && !openPrs.has(pr)) {
      doomed.push({ cache, reason: 'closed-pr' });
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

async function listAll(request, endpoint, field) {
  const all = [];
  for (let page = 1; ; page++) {
    const response = await request(`${endpoint}&per_page=100&page=${page}`);
    const batch = field ? response?.[field] : response;
    if (!Array.isArray(batch)) throw new Error(`Invalid listing: ${endpoint}`);
    all.push(...batch);
    if (batch.length < 100) return all;
  }
}

/** Thin I/O runner; tests inject the gh transport, clock and output. */
export async function pruneCaches(
  { repo, dryRun = false, budget = REQUEST_BUDGET },
  {
    request = ghRequest,
    now = Date.now(),
    log = console.log,
    warn = console.warn,
  } = {},
) {
  let requests = 0;
  const call = (...args) => {
    requests++;
    return request(...args);
  };
  // Oldest first: an entry saved mid-listing lands on the last page, so a
  // page shift can hide only entries newer than every one already seen.
  const listed = await listAll(
    call,
    `repos/${repo}/actions/caches?sort=created_at&direction=asc`,
    'actions_caches',
  );
  const caches = [...new Map(listed.map((c) => [c.id, c])).values()];
  const open = await listAll(call, `repos/${repo}/pulls?state=open`);
  const openPrs = new Set(open.map((pr) => String(pr.number)));
  const doomed = planPrune(caches, { now, openPrs });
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
    if (requests >= budget) {
      stopped = 'budget';
      break;
    }
    try {
      await call(`repos/${repo}/actions/caches/${cache.id}`, {
        method: 'DELETE',
      });
      outcome.set(cache.id, 'deleted');
      log(`Deleted ${entry}`);
    } catch (error) {
      // 404: evicted, or deleted by PR Cache Cleanup, after the listing.
      if (error.status === 404) {
        outcome.set(cache.id, 'gone');
        log(`Already gone ${entry}`);
        continue;
      }
      // Other workflows spent the token's hour: stop as at the budget.
      if (/rate limit/i.test(error.message)) {
        stopped = 'rate-limit';
        break;
      }
      outcome.set(cache.id, 'failed');
      warn(`Could not delete ${entry}: ${error.message}`);
    }
  }
  const left = doomed.filter(({ cache }) => !outcome.has(cache.id)).length;
  if (stopped)
    log(
      `Stopped at the ${stopped === 'budget' ? `request budget (${budget})` : 'API rate limit'}` +
        ` after ${requests} requests; ${left} planned deletion(s) left for the next run.`,
    );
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
    return result.failed ? 1 : 0;
  } catch (e) {
    error(e.message);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await runCli(process.argv.slice(2), process.env);
