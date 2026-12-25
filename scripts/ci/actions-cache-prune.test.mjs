import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

import {
  cacheFamily,
  IDLE_HOURS,
  KEEP,
  planPrune,
  prNumber,
  pruneCaches,
  REQUEST_BUDGET,
  RETRY_DELAYS_MS,
  RUN_DEADLINE_MS,
  runCli,
} from './actions-cache-prune.mjs';

const root = process.cwd();
const REPO = 'owner/repo';
const MAIN = 'refs/heads/main';
const HOUR = 3600e3;
const NOW = Date.parse('2026-12-12T00:30:00Z');
const iso = (ms) => new Date(ms).toISOString();
let nextId = 1;
const cache = (key, { ref = MAIN, created, accessed = created } = {}) => ({
  id: nextId++,
  key,
  ref,
  created_at: iso(created),
  last_accessed_at: iso(accessed),
  size_in_bytes: 1e6,
});
const deletedKeys = (caches, openPrs = new Set()) =>
  planPrune(caches, { now: NOW, openPrs }).map(({ cache: c }) => c.key);

// The key Nightly B (after 00:00Z on 2026-12-12) must restore.
const COVERAGE_HASH =
  '1cad4c4b0540661ce43f92df13f661591e2c09353ad32770677a146529256cc4';
const NIGHTLY_B_KEY = `Linux-jest-coverage-transform-${COVERAGE_HASH}-20261211`;

// Every actions/cache step in every workflow and composite action.
function cacheSteps() {
  const files = [
    ...fs
      .readdirSync(path.join(root, '.github/workflows'))
      .map((f) => `.github/workflows/${f}`),
    ...fs
      .readdirSync(path.join(root, '.github/actions'))
      .map((d) => `.github/actions/${d}/action.yml`),
  ].filter((f) => /\.ya?ml$/.test(f) && fs.existsSync(path.join(root, f)));
  const steps = [];
  for (const file of files) {
    const doc = parse(fs.readFileSync(path.join(root, file), 'utf8'));
    const jobs = doc.jobs ? Object.values(doc.jobs) : [doc.runs ?? {}];
    for (const job of jobs)
      for (const step of job.steps ?? []) {
        const uses = /^actions\/cache(?:\/(save|restore))?@/.exec(
          step.uses ?? '',
        );
        if (!uses) continue;
        steps.push({
          file,
          name: step.name,
          key: step.with.key,
          restores: uses[1] !== 'save',
          restoreKeys: (step.with['restore-keys'] ?? '')
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean),
        });
      }
  }
  return steps;
}
// Save steps that reuse a restore step's primary key add no template.
const keyTemplates = () =>
  cacheSteps().filter((s) => !s.key.includes('cache-primary-key'));

/** Render a key template; `v` picks the values that may differ between saves. */
function render(template, v) {
  return template.replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_, expr) => {
    if (expr.startsWith('hashFiles(')) return v.hash;
    if (expr === 'steps.jest-transform-day.outputs.day') return v.day;
    if (expr === 'github.run_id') return v.run;
    if (expr === 'github.sha') return v.sha;
    if (expr === 'matrix.shard') return v.shard;
    if (expr.includes("'pr' || 'main'")) return v.side ?? 'main';
    if (expr === 'runner.os') return 'Linux';
    return 'fixed';
  });
}
const A = {
  hash: 'a'.repeat(64),
  day: '20261211',
  run: '48879456032',
  sha: '1'.repeat(40),
  shard: '1',
};

/**
 * A cache listing as the workflows write it: every key template saved on
 * main on three days (the first under an older lockfile hash, the last on
 * 2026-12-11 21:53Z like Nightly A), for every shard; result seeds also on an
 * open PR (7) and a closed one (8).
 */
function workflowListing() {
  const saves = [
    {
      hash: 'c'.repeat(64),
      day: '20261209',
      run: '48500000001',
      sha: '3'.repeat(40),
      created: Date.parse('2026-12-09T10:00:00Z'),
      accessed: Date.parse('2026-12-10T09:00:00Z'),
    },
    {
      hash: COVERAGE_HASH,
      day: '20261210',
      run: '48700000001',
      sha: '4'.repeat(40),
      created: Date.parse('2026-12-10T10:00:00Z'),
      accessed: Date.parse('2026-12-11T20:00:00Z'),
    },
    {
      hash: COVERAGE_HASH,
      day: '20261211',
      run: '48879456032',
      sha: '5'.repeat(40),
      created: Date.parse('2026-12-11T21:53:13Z'),
    },
  ];
  const listing = new Map();
  const add = (key, ref, { created, accessed }) => {
    const id = `${ref}\n${key}`;
    if (!listing.has(id))
      listing.set(id, cache(key, { ref, created, accessed }));
  };
  for (const t of keyTemplates())
    for (const shard of ['1', '2', '3', '4'])
      saves.forEach((s, i) => {
        add(render(t.key, { ...s, shard }), MAIN, s);
        if (t.key.includes("'pr' || 'main'"))
          for (const pr of ['7', '8'])
            add(
              render(t.key, { ...s, shard, side: 'pr', run: `${s.run}${pr}` }),
              `refs/pull/${pr}/merge`,
              { created: s.created + (i + 1) * 60e3, accessed: s.accessed },
            );
      });
  return [...listing.values()];
}
const OPEN = new Set(['7']);

/** What a restore picks: the exact key, else the newest per prefix in order. */
function restorePick(listing, scope, key, restoreKeys) {
  for (const ref of scope) {
    const own = listing.filter((c) => c.ref === ref);
    const exact = own.find((c) => c.key === key);
    if (exact) return exact;
  }
  for (const prefix of restoreKeys)
    for (const ref of scope) {
      const hits = listing
        .filter((c) => c.ref === ref && c.key.startsWith(prefix))
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      if (hits.length) return hits[0];
    }
  return null;
}

test('every cache key that changes per day, run, commit or lockfile keeps its family', () => {
  const templates = keyTemplates();
  assert.ok(templates.length >= 20, `found ${templates.length} cache steps`);
  const covered = new Set();
  for (const t of templates) {
    const family = cacheFamily(render(t.key, A));
    for (const [field, other] of [
      ['day', '20261212'],
      ['run', '48900000001'],
      ['sha', '2'.repeat(40)],
      ['hash', 'b'.repeat(64)],
    ]) {
      if (render(t.key, { ...A, [field]: other }) === render(t.key, A))
        continue;
      covered.add(field);
      // A newer save supersedes the older one: same family, so the prune
      // keeps only the newest.
      assert.equal(
        cacheFamily(render(t.key, { ...A, [field]: other })),
        family,
        `${t.file} "${t.name}": ${field} must not split the family`,
      );
    }
    // Shards never supersede each other.
    if (t.key.includes('matrix.shard'))
      assert.notEqual(
        cacheFamily(render(t.key, { ...A, shard: '2' })),
        family,
        `${t.file} "${t.name}": shards share a family`,
      );
  }
  assert.deepEqual([...covered].sort(), ['day', 'hash', 'run']);
});

test('the real key families: day snapshots, run seeds and lockfile hashes collapse; shards, OS and runner images do not', () => {
  const h = (c) => c.repeat(64);
  const same = [
    [
      `Linux-jest-transform-${h('0')}-unit-1-20261210`,
      `Linux-jest-transform-${h('1')}-unit-1-20261211`,
    ],
    [
      'Linux-jest-results-unit-3-main-48877375166',
      'Linux-jest-results-unit-3-main-48879456032',
    ],
    [
      `Linux-ubuntu-26.04-X64-modules-${h('4')}`,
      `Linux-ubuntu-26.04-X64-modules-${h('7')}`,
    ],
    [NIGHTLY_B_KEY, `Linux-jest-coverage-transform-${COVERAGE_HASH}-20261212`],
  ];
  for (const [a, b] of same) assert.equal(cacheFamily(a), cacheFamily(b));
  const apart = [
    [
      `Linux-jest-transform-${h('1')}-unit-1-20261211`,
      `Linux-jest-transform-${h('1')}-unit-2-20261211`,
    ],
    [`Linux-jest-transform-${COVERAGE_HASH}-unit-1-20261211`, NIGHTLY_B_KEY],
    [
      'Linux-jest-results-unit-1-main-48877375166',
      'Linux-jest-results-unit-1-pr-48877375166',
    ],
    [
      `Linux-ubuntu-24.04-X64-modules-${h('7')}`,
      `Linux-ubuntu-26.04-X64-modules-${h('7')}`,
    ],
  ];
  for (const [a, b] of apart) assert.notEqual(cacheFamily(a), cacheFamily(b));
});

// Rule 1: main's newest entry of every key family is never deleted.
test('rule 1: never deletes the newest entry of any key family on main', () => {
  const listing = workflowListing();
  const doomed = new Set(
    planPrune(listing, { now: NOW, openPrs: OPEN }).map((d) => d.cache.id),
  );
  assert.ok(doomed.size > 0, 'the fixture has superseded entries');
  const newest = new Map();
  for (const c of listing.filter((c) => c.ref === MAIN)) {
    const family = cacheFamily(c.key);
    const best = newest.get(family);
    if (!best || Date.parse(c.created_at) > Date.parse(best.created_at))
      newest.set(family, c);
  }
  assert.ok(newest.size >= 20);
  for (const [family, c] of newest)
    assert.ok(!doomed.has(c.id), `deletes main's newest ${family}`);
});

// Rule 2: whatever a current workflow restore would pick today stays.
test('rule 2: never deletes a key any current restore (exact key or restore-keys) picks today', () => {
  const listing = workflowListing();
  const coverage = listing.find((c) => c.key === NIGHTLY_B_KEY);
  assert.ok(coverage, 'the fixture holds the Nightly B coverage key');
  assert.equal(coverage.created_at, '2026-12-11T21:53:13.000Z');
  const doomed = new Set(
    planPrune(listing, { now: NOW, openPrs: OPEN }).map((d) => d.cache.id),
  );
  const restores = cacheSteps().filter((s) => s.restores);
  assert.ok(restores.length >= 15, `found ${restores.length} restore steps`);
  const picked = new Set();
  // Today's runs on main and on open PR 7: the 20261211 key (main pushes
  // tonight) and 20261212 (Nightly B after midnight), current lockfile hash.
  for (const day of ['20261211', '20261212'])
    for (const s of restores)
      for (const shard of ['1', '2', '3', '4'])
        for (const [scope, side] of [
          [[MAIN], 'main'],
          [['refs/pull/7/merge', MAIN], 'pr'],
        ]) {
          const v = {
            hash: COVERAGE_HASH,
            day,
            run: '49000000001',
            sha: '6'.repeat(40),
            shard,
            side,
          };
          const pick = restorePick(
            listing,
            scope,
            render(s.key, v),
            s.restoreKeys.map((k) => render(k, v)),
          );
          if (!pick) continue;
          picked.add(pick.key);
          assert.ok(
            !doomed.has(pick.id),
            `${s.file} "${s.name}" restores ${pick.ref} ${pick.key}, which is deleted`,
          );
        }
  assert.ok(picked.has(NIGHTLY_B_KEY), 'Nightly B picks the 20261211 key');
});

// Rule 3: only closed or merged PRs' caches and superseded keys go.
test('rule 3: deletes only closed-PR caches and keys older than their family newest', () => {
  const listing = workflowListing();
  const doomed = planPrune(listing, { now: NOW, openPrs: OPEN });
  const reasons = new Set();
  for (const { cache: c, reason } of doomed) {
    reasons.add(reason);
    if (reason === 'closed-pr') {
      const pr = prNumber(c.ref);
      assert.ok(pr && !OPEN.has(pr), `${c.ref} is not a closed PR`);
      continue;
    }
    assert.equal(reason, 'superseded');
    const newer = listing.some(
      (o) =>
        o.ref === c.ref &&
        cacheFamily(o.key) === cacheFamily(c.key) &&
        Date.parse(o.created_at) > Date.parse(c.created_at),
    );
    assert.ok(newer, `${c.ref} ${c.key} has no newer entry in its family`);
  }
  assert.deepEqual([...reasons].sort(), ['closed-pr', 'superseded']);
  // Every closed PR entry goes; no open PR newest does.
  const closed = listing.filter((c) => c.ref === 'refs/pull/8/merge');
  assert.ok(closed.length > 0);
  for (const c of closed)
    assert.ok(
      doomed.some((d) => d.cache.id === c.id),
      `keeps ${c.key}`,
    );
});

test('per family the newest is kept, the one before it only while used in the last day', () => {
  const day = (d) => `Linux-jest-transform-${'c'.repeat(64)}-unit-1-${d}`;
  const caches = [
    cache(day('20261209'), {
      created: NOW - 72 * HOUR,
      accessed: NOW - 47 * HOUR,
    }),
    cache(day('20261210'), {
      created: NOW - 48 * HOUR,
      accessed: NOW - 23 * HOUR,
    }),
    cache(day('20261211'), { created: NOW - 23 * HOUR, accessed: NOW - HOUR }),
    // Never read, but the newest: kept.
    cache('Linux-jest-results-unit-1-main-48800000003', {
      created: NOW - 50 * HOUR,
    }),
  ];
  assert.deepEqual(deletedKeys(caches), [day('20261209')]);
  // An idle predecessor goes: an old lockfile hash nobody restores.
  const modules = (hash) => `Windows-modules-${hash.repeat(64)}`;
  assert.deepEqual(
    deletedKeys([
      cache(modules('4'), {
        created: NOW - 500 * HOUR,
        accessed: NOW - 52 * HOUR,
      }),
      cache(modules('7'), { created: NOW - 52 * HOUR, accessed: NOW - HOUR }),
    ]),
    [modules('4')],
  );
  assert.equal(KEEP, 2);
  assert.equal(IDLE_HOURS, 24);
});

test('families are per ref: a PR entry never supersedes main, and closed PRs lose all', () => {
  const seed = (ref, run, created) =>
    cache(`Linux-jest-results-unit-1-pr-488000000${run}`, { ref, created });
  const caches = [
    cache('Linux-jest-results-unit-1-main-48800000001', {
      created: NOW - 30 * HOUR,
    }),
    seed('refs/pull/7/merge', 10, NOW - 40 * HOUR),
    seed('refs/pull/7/merge', 11, NOW - 2 * HOUR),
    seed('refs/pull/7/merge', 12, NOW - HOUR),
    seed('refs/pull/8/merge', 20, NOW - HOUR),
  ];
  assert.deepEqual(deletedKeys(caches, new Set(['7'])).sort(), [
    'Linux-jest-results-unit-1-pr-48800000010',
    'Linux-jest-results-unit-1-pr-48800000020',
  ]);
});

// One key family on several refs: the newest is per ref, not across refs.
const nextjs = (c) => `Linux-nextjs-22-${c.repeat(64)}`;

test('families are per ref within one key family: a newer same-family save on an open PR never supersedes main', () => {
  // A PR that changes the lockfile saves its own nextjs entry on its merge
  // ref, newer than main's newest in the same family: main keeps its newest.
  const mainOld = cache(nextjs('0'), {
    created: NOW - 300 * HOUR,
    accessed: NOW - 200 * HOUR,
  });
  const mainNewest = cache(nextjs('a'), {
    created: NOW - 30 * HOUR,
    accessed: NOW - 26 * HOUR,
  });
  const prNewer = cache(nextjs('b'), {
    ref: 'refs/pull/77/merge',
    created: NOW - HOUR,
  });
  assert.deepEqual(
    deletedKeys([mainOld, mainNewest, prNewer], new Set(['77'])),
    [nextjs('0')],
  );
});

test('families are per ref within one key family: another branch and a tag each keep their own newest', () => {
  // A release branch keeps its own newest and is never a closed PR; a tag
  // keeps its only entry even though both branch entries are newer.
  const release = 'refs/heads/release-1.2';
  const branchOld = cache(nextjs('1'), {
    ref: release,
    created: NOW - 50 * HOUR,
    accessed: NOW - 40 * HOUR,
  });
  const branchNewest = cache(nextjs('2'), {
    ref: release,
    created: NOW - 5 * HOUR,
  });
  const tag = cache(nextjs('3'), {
    ref: 'refs/tags/v1.2.0',
    created: NOW - 500 * HOUR,
    accessed: NOW - 500 * HOUR,
  });
  const plan = planPrune([branchOld, branchNewest, tag], {
    now: NOW,
    openPrs: new Set(),
  });
  assert.deepEqual(
    plan.map(({ cache: c, reason }) => [c.ref, c.key, reason]),
    [[release, nextjs('1'), 'superseded']],
  );
});

test('Nightly B still restores the 2026-12-11 coverage snapshot, before and after it saves', () => {
  // The coverage job is unchanged; this pins that the prune keeps its newest.
  const coverage = NIGHTLY_B_KEY.replace(/20261211$/, '');
  const nightlyA = cache(NIGHTLY_B_KEY, {
    created: Date.parse('2026-12-11T21:53:13Z'),
  });
  const older = cache(`${coverage}20261210`, {
    created: Date.parse('2026-12-10T21:00:00Z'),
    accessed: Date.parse('2026-12-11T21:00:00Z'),
  });
  assert.deepEqual(deletedKeys([older, nightlyA]), []);
  // Nightly B restored A's entry at 00:40, then saved its own at 01:00.
  const restoredByB = {
    ...nightlyA,
    last_accessed_at: '2026-12-12T00:40:00.000Z',
  };
  const nightlyB = cache(`${coverage}20261212`, {
    created: Date.parse('2026-12-12T01:00:00Z'),
  });
  const after = planPrune([older, restoredByB, nightlyB], {
    now: Date.parse('2026-12-12T03:41:00Z'),
    openPrs: new Set(),
  }).map(({ cache: c }) => c.key);
  assert.deepEqual(after, [older.key]);
});

/** A GET /rate_limit body with the GITHUB_TOKEN's core requests left. */
const rateBody = (remaining) => ({ resources: { core: { remaining } } });
/**
 * The fakes' GET /rate_limit: the body, or the Error it throws. GitHub does
 * not count it against the hourly limit, so neither the recorded calls nor
 * the fake clock see it.
 */
async function readRate(rateLimit) {
  if (rateLimit instanceof Error) throw rateLimit;
  return structuredClone(rateLimit);
}

/** A fake gh API: paged listings, recorded calls, scripted delete failures. */
function fakeGh(
  caches,
  {
    open = [],
    branches = ['main'],
    failDelete = {},
    failList = {},
    onRequest = () => {},
    rateLimit = rateBody(1000),
  } = {},
) {
  const calls = [];
  // An array scripts one error per attempt; a plain object fails every one.
  const scripted = (errors, key) =>
    Array.isArray(errors[key]) ? errors[key].shift() : errors[key];
  const request = async (endpoint, { method = 'GET' } = {}) => {
    if (endpoint === 'rate_limit') return readRate(rateLimit);
    calls.push(`${method} ${endpoint}`);
    onRequest();
    if (method === 'DELETE') {
      const id = Number(endpoint.split('/').pop());
      const error = scripted(failDelete, id);
      if (error) throw Object.assign(new Error(error.message), error);
      return null;
    }
    const url = new URL(`https://x/${endpoint}`);
    const page = Number(url.searchParams.get('page'));
    // failList keys: `caches:<page>`, `pulls:<page>` or `branches:<page>`.
    const kind = url.pathname.split('/').pop();
    const error = scripted(failList, `${kind}:${page}`);
    if (error) throw Object.assign(new Error(error.message), error);
    if (url.pathname.endsWith('/pulls'))
      return open
        .slice((page - 1) * 100, page * 100)
        .map((n) => ({ number: n }));
    if (kind === 'branches')
      return branches
        .slice((page - 1) * 100, page * 100)
        .map((name) => ({ name }));
    return { actions_caches: caches.slice((page - 1) * 100, page * 100) };
  };
  return { calls, request };
}
const quiet = { log: () => {}, warn: () => {} };

test('the runner pages through every cache, keeps open PRs and deletes only the plan', async () => {
  const seeds = Array.from({ length: 150 }, (_, i) =>
    cache(`Linux-jest-results-unit-2-main-${48800001000 + i}`, {
      created: NOW - (150 - i) * HOUR,
      accessed: NOW - (149 - i) * HOUR,
    }),
  );
  const open = cache('Linux-jest-results-unit-2-pr-48800000005', {
    ref: 'refs/pull/101/merge',
    created: NOW,
  });
  const closed = cache('Linux-jest-results-unit-2-pr-48800000006', {
    ref: 'refs/pull/200/merge',
    created: NOW,
  });
  const gh = fakeGh([...seeds, open, closed], {
    open: Array.from({ length: 101 }, (_, i) => i + 1),
  });
  const result = await pruneCaches(
    { repo: REPO },
    { request: gh.request, now: NOW, ...quiet },
  );
  assert.ok(
    gh.calls.includes(
      `GET repos/${REPO}/actions/caches?sort=created_at&direction=asc&per_page=100&page=2`,
    ),
  );
  assert.ok(
    gh.calls.includes(`GET repos/${REPO}/pulls?state=open&per_page=100&page=2`),
  );
  const deletes = gh.calls.filter((c) => c.startsWith('DELETE'));
  // 148 superseded seeds (the newest is kept, the one before it was used
  // within the day) and closed PR 200's entry.
  assert.equal(deletes.length, 149);
  for (const kept of [seeds.at(-1), seeds.at(-2), open])
    assert.ok(
      !deletes.includes(`DELETE repos/${REPO}/actions/caches/${kept.id}`),
    );
  assert.ok(
    deletes.includes(`DELETE repos/${REPO}/actions/caches/${closed.id}`),
  );
  const { families, ...counts } = result;
  assert.deepEqual(counts, {
    listed: 152,
    planned: 149,
    kept: 3,
    deleted: 149,
    gone: 0,
    failed: 0,
    stopped: null,
    left: 0,
    // 2 cache pages, 2 open-PR pages, 149 deletes.
    requests: 153,
  });
  assert.deepEqual(families['Linux-jest-results-unit-2-main-<n>'], {
    kept: 2,
    keptBytes: 2e6,
    deleted: 148,
    deletedBytes: 148e6,
  });
});

test('logging: each deletion names key, ref, size and last access; the summary gives per-family and total counts and bytes', async () => {
  const old = cache(`Linux-npm-${'1'.repeat(64)}`, {
    created: NOW - 100 * HOUR,
    accessed: NOW - 99 * HOUR,
  });
  const newest = cache(`Linux-npm-${'9'.repeat(64)}`, { created: NOW });
  const seed = cache('Linux-jest-results-unit-1-pr-48800000077', {
    ref: 'refs/pull/9/merge',
    created: NOW,
    accessed: NOW - 2 * HOUR,
  });
  for (const dryRun of [false, true]) {
    const lines = [];
    const gh = fakeGh([old, newest, seed]);
    await pruneCaches(
      { repo: REPO, dryRun },
      {
        request: gh.request,
        now: NOW,
        log: (l) => lines.push(l),
        warn: () => {},
      },
    );
    const verb = dryRun ? 'Would delete' : 'Deleted';
    for (const c of [old, seed])
      assert.ok(
        lines.includes(
          `${verb} ${c.key} ref=${c.ref} bytes=1000000 last-access=${c.last_accessed_at} (${c === old ? 'superseded' : 'closed-pr'})`,
        ),
        `${verb} line for ${c.key}`,
      );
    const v = dryRun ? 'would delete' : 'deleted';
    assert.ok(
      lines.includes(
        `Linux-npm-<hash>: ${v} 1 (1000000 B), kept 1 (1000000 B)`,
      ),
    );
    assert.ok(
      lines.includes(
        `Linux-jest-results-unit-1-pr-<n>: ${v} 1 (1000000 B), kept 0 (0 B)`,
      ),
    );
    assert.ok(lines.includes(`TOTAL: ${v} 2 (2000000 B), kept 1 (1000000 B)`));
    assert.equal(
      lines.at(-1),
      `3 listed; ${v} 2, kept 1, 0 already gone, 0 failed.`,
    );
    assert.equal(
      gh.calls.filter((c) => c.startsWith('DELETE')).length,
      dryRun ? 0 : 2,
    );
  }
});

test('404 counts as gone, a rate limit stops the run cleanly, a dry run deletes nothing', async () => {
  const doomed = [1, 2, 3].map((i) =>
    cache(`Linux-npm-${String(i).repeat(64)}`, {
      created: NOW - (100 - i) * HOUR,
      accessed: NOW - (99 - i) * HOUR,
    }),
  );
  const newest = cache(`Linux-npm-${'9'.repeat(64)}`, { created: NOW });
  const listing = [...doomed, newest];
  const gone = await pruneCaches(
    { repo: REPO },
    {
      request: fakeGh(listing, {
        failDelete: { [doomed[0].id]: { status: 404, message: 'HTTP 404' } },
      }).request,
      now: NOW,
      ...quiet,
    },
  );
  assert.deepEqual([gone.deleted, gone.gone, gone.failed], [2, 1, 0]);
  const limited = fakeGh(listing, {
    failDelete: {
      [doomed[0].id]: {
        status: 403,
        message: 'gh: API rate limit exceeded for installation (HTTP 403)',
      },
    },
  });
  const stopped = await pruneCaches(
    { repo: REPO },
    { request: limited.request, now: NOW, ...quiet },
  );
  assert.equal(limited.calls.filter((c) => c.startsWith('DELETE')).length, 1);
  // Not a failure: the next run deletes the rest.
  assert.equal(stopped.failed, 0);
  assert.equal(stopped.stopped, 'rate-limit');
  assert.equal(stopped.left, 3);
  // The stopped run's entries stay, and count as kept.
  assert.equal(stopped.kept, 4);
  const dry = fakeGh(listing);
  const planned = await pruneCaches(
    { repo: REPO, dryRun: true },
    { request: dry.request, now: NOW, ...quiet },
  );
  assert.equal(planned.planned, 3);
  assert.ok(!dry.calls.some((c) => c.startsWith('DELETE')));
});

// Five superseded npm entries, oldest first, and the family's newest.
function errorPolicyListing() {
  const doomed = [1, 2, 3, 4, 5].map((i) =>
    cache(`Linux-npm-${String(i).repeat(64)}`, {
      created: NOW - (100 - i) * HOUR,
      accessed: NOW - (99 - i) * HOUR,
    }),
  );
  return {
    doomed,
    listing: [
      ...doomed,
      cache(`Linux-npm-${'9'.repeat(64)}`, { created: NOW }),
    ],
  };
}
/** A live CLI run on the fake API; sleeps are recorded, not waited. */
async function liveRun(gh) {
  const lines = [];
  const warnings = [];
  const sleeps = [];
  const code = await runCli(
    ['--repo', REPO],
    { PRUNE_LIVE: 'true' },
    {
      request: gh.request,
      now: NOW,
      log: (l) => lines.push(l),
      warn: (l) => warnings.push(l),
      error: () => {},
      sleep: async (ms) => sleeps.push(ms),
    },
  );
  const deletes = gh.calls.filter((c) => c.startsWith('DELETE')).length;
  return { code, lines, warnings, sleeps, deletes };
}

test('error policy: a 401 or a 403 that is not a rate limit stops at once, logs what is left and exits 1', async (t) => {
  for (const [status, message] of [
    [403, 'gh: Resource not accessible by integration (HTTP 403)'],
    [401, 'gh: Bad credentials (HTTP 401)'],
  ])
    await t.test(`HTTP ${status}`, async () => {
      const { doomed, listing } = errorPolicyListing();
      const gh = fakeGh(listing, {
        failDelete: { [doomed[1].id]: { status, message } },
      });
      const run = await liveRun(gh);
      // The first delete went through; the second failed and nothing after
      // it was tried, so the run spends no more of the shared token budget.
      assert.equal(run.deletes, 2);
      assert.equal(run.code, 1, 'a permission failure turns the run red');
      assert.ok(
        run.lines.includes(
          'Stopped at a permission error (HTTP 401/403, not a rate limit) after 4 requests; 4 planned deletion(s) left for the next run.',
        ),
        run.lines.join('\n'),
      );
      assert.ok(run.warnings.some((w) => w.endsWith(`: ${message}`)));
    });
});

test('error policy: a 429 or a secondary rate limit stops cleanly, logs what is left and exits 0', async (t) => {
  for (const error of [
    { status: 429, message: 'gh: Too Many Requests (HTTP 429)' },
    {
      status: 403,
      message:
        'gh: You have exceeded a secondary rate limit. Please wait a few minutes before you try again. (HTTP 403)',
    },
    { status: 403, message: 'gh: Forbidden, retry-after: 60 (HTTP 403)' },
  ])
    await t.test(error.message, async () => {
      const { doomed, listing } = errorPolicyListing();
      const gh = fakeGh(listing, { failDelete: { [doomed[0].id]: error } });
      const run = await liveRun(gh);
      assert.equal(run.deletes, 1);
      assert.equal(run.code, 0);
      assert.ok(
        run.lines.includes(
          'Stopped at the API rate limit after 3 requests; 5 planned deletion(s) left for the next run.',
        ),
        run.lines.join('\n'),
      );
      assert.deepEqual(run.sleeps, []);
    });
});

const serverError = { status: 502, message: 'gh: Server Error (HTTP 502)' };

test('error policy: a 5xx is retried after a short backoff, and the run carries on', async () => {
  const { doomed, listing } = errorPolicyListing();
  const gh = fakeGh(listing, {
    failDelete: { [doomed[0].id]: [serverError] },
  });
  const run = await liveRun(gh);
  assert.equal(run.deletes, 6);
  assert.deepEqual(run.sleeps, [1000]);
  assert.equal(run.code, 0);
  assert.equal(
    run.lines.at(-1),
    '6 listed; deleted 5, kept 1, 0 already gone, 0 failed.',
  );
});

test('error policy: a 5xx that persists through the retries stops cleanly, logs what is left and exits 0', async () => {
  const { doomed, listing } = errorPolicyListing();
  const gh = fakeGh(listing, { failDelete: { [doomed[1].id]: serverError } });
  const run = await liveRun(gh);
  // One delete, then the second entry's first try and both retries.
  assert.equal(run.deletes, 4);
  assert.deepEqual(run.sleeps, [1000, 2000]);
  assert.equal(run.code, 0);
  assert.ok(
    run.lines.includes(
      'Stopped at a server error that persisted through 2 retries after 6 requests; 4 planned deletion(s) left for the next run.',
    ),
    run.lines.join('\n'),
  );
  assert.ok(run.warnings.some((w) => w.endsWith(`: ${serverError.message}`)));
});

test('error policy: every 5xx retry counts against the request budget', async () => {
  // Room for two requests after the listing: a 502 and its retry use both.
  const { doomed, listing } = errorPolicyListing();
  const gh = fakeGh(listing, {
    failDelete: { [doomed[0].id]: [serverError] },
  });
  const result = await pruneCaches(
    { repo: REPO, budget: 4 },
    { request: gh.request, now: NOW, ...quiet, sleep: async () => {} },
  );
  assert.equal(gh.calls.filter((c) => c.startsWith('DELETE')).length, 2);
  assert.deepEqual(
    [
      result.stopped,
      result.requests,
      result.deleted,
      result.failed,
      result.left,
    ],
    ['budget', 4, 1, 0, 4],
  );
});

test('error policy: a 5xx retry is never sent once the request budget is spent', async () => {
  // Room for one request after the listing: the first delete 502s on it,
  // and its retry would be request 4.
  const { doomed, listing } = errorPolicyListing();
  const gh = fakeGh(listing, {
    failDelete: { [doomed[0].id]: [serverError] },
  });
  const result = await pruneCaches(
    { repo: REPO, budget: 3 },
    { request: gh.request, now: NOW, ...quiet, sleep: async () => {} },
  );
  assert.equal(gh.calls.filter((c) => c.startsWith('DELETE')).length, 1);
  assert.deepEqual(
    [result.stopped, result.requests, result.deleted, result.left],
    ['budget', 3, 0, 5],
  );
});

// gh prints a non-JSON error body (a gateway's 502 page) as a bare
// "gh: HTTP 502", which ghRequest's "(HTTP nnn)" match misses: the error
// reaches the runner with only its message.
test('error policy: the HTTP status is read from the message when the error carries none', async (t) => {
  await t.test('gh: Bad Gateway (HTTP 502) is retried', async () => {
    const { doomed, listing } = errorPolicyListing();
    const gh = fakeGh(listing, {
      failDelete: {
        [doomed[0].id]: [{ message: 'gh: Bad Gateway (HTTP 502)' }],
      },
    });
    const run = await liveRun(gh);
    assert.deepEqual(run.sleeps, [1000]);
    assert.equal(run.code, 0);
    assert.equal(
      run.lines.at(-1),
      '6 listed; deleted 5, kept 1, 0 already gone, 0 failed.',
    );
  });
  await t.test(
    'a bare gh: HTTP 502 that persists stops cleanly, exit 0',
    async () => {
      const { doomed, listing } = errorPolicyListing();
      const gh = fakeGh(listing, {
        failDelete: { [doomed[1].id]: { message: 'gh: HTTP 502' } },
      });
      const run = await liveRun(gh);
      assert.equal(run.deletes, 4);
      assert.deepEqual(run.sleeps, [1000, 2000]);
      assert.equal(run.code, 0);
      assert.ok(
        run.lines.includes(
          'Stopped at a server error that persisted through 2 retries after 6 requests; 4 planned deletion(s) left for the next run.',
        ),
        run.lines.join('\n'),
      );
    },
  );
  await t.test('gh: Not Found (HTTP 404) counts as already gone', async () => {
    const { doomed, listing } = errorPolicyListing();
    const gh = fakeGh(listing, {
      failDelete: { [doomed[0].id]: { message: 'gh: Not Found (HTTP 404)' } },
    });
    const run = await liveRun(gh);
    assert.deepEqual(run.sleeps, []);
    assert.equal(run.code, 0);
    assert.equal(
      run.lines.at(-1),
      '6 listed; deleted 4, kept 1, 1 already gone, 0 failed.',
    );
  });
});

test('error policy: a status ghRequest already parsed wins over the message', async () => {
  const { doomed, listing } = errorPolicyListing();
  const gh = fakeGh(listing, {
    failDelete: { [doomed[0].id]: { status: 403, message: 'gh: HTTP 502' } },
  });
  const run = await liveRun(gh);
  // A permission stop, not a 502 retried twice.
  assert.equal(run.deletes, 1);
  assert.deepEqual(run.sleeps, []);
  assert.equal(run.code, 1);
  assert.ok(
    run.lines.includes(
      'Stopped at a permission error (HTTP 401/403, not a rate limit) after 3 requests; 5 planned deletion(s) left for the next run.',
    ),
    run.lines.join('\n'),
  );
});

test('error policy: only gh\'s own "HTTP nnn" in the message is read as a status', async (t) => {
  for (const message of [
    // execFileSync's message when gh prints nothing: the cache id is no status.
    'Command failed: gh api repos/owner/repo/actions/caches/404123 --method DELETE',
    'gh: proxy said http 502',
  ])
    await t.test(message, async () => {
      const { doomed, listing } = errorPolicyListing();
      const gh = fakeGh(listing, {
        failDelete: { [doomed[0].id]: { message } },
      });
      const run = await liveRun(gh);
      // Any other failure: not gone, not retried; logged, and the run goes on.
      assert.deepEqual(run.sleeps, []);
      assert.equal(run.code, 1);
      assert.equal(
        run.lines.at(-1),
        '6 listed; deleted 4, kept 1, 0 already gone, 1 failed.',
      );
    });
});

test('error policy: any other failure is logged, the run goes on, and it exits 1', async () => {
  const { doomed, listing } = errorPolicyListing();
  const message = 'gh: Validation Failed (HTTP 422)';
  const gh = fakeGh(listing, {
    failDelete: { [doomed[0].id]: { status: 422, message } },
  });
  const run = await liveRun(gh);
  assert.equal(run.deletes, 5);
  assert.deepEqual(run.sleeps, []);
  assert.equal(run.code, 1);
  assert.equal(
    run.lines.at(-1),
    '6 listed; deleted 4, kept 1, 0 already gone, 1 failed.',
  );
  assert.ok(run.warnings.some((w) => w.endsWith(`: ${message}`)));
});

// Listings follow the same policy as deletes (404 aside: a listing has no
// "already gone"). 150 caches, so the cache listing has two pages.
function listingPolicyFixture() {
  const caches = Array.from({ length: 150 }, (_, i) =>
    cache(`Linux-jest-transform-${String(i).padStart(64, '0')}-20261101`, {
      created: NOW - (200 - i) * HOUR,
      accessed: NOW - (199 - i) * HOUR,
    }),
  );
  return caches;
}

test('listing policy: a 429 or a secondary rate limit on a listing page stops cleanly, deletes nothing, exits 0', async (t) => {
  for (const [page, error] of [
    ['caches:2', { status: 429, message: 'gh: Too Many Requests (HTTP 429)' }],
    [
      'pulls:1',
      {
        status: 403,
        message:
          'gh: You have exceeded a secondary rate limit. Please wait a few minutes before you try again. (HTTP 403)',
      },
    ],
  ])
    await t.test(`${page}: ${error.message}`, async () => {
      const gh = fakeGh(listingPolicyFixture(), {
        failList: { [page]: error },
      });
      const run = await liveRun(gh);
      assert.equal(run.code, 0);
      assert.equal(run.deletes, 0);
      assert.deepEqual(run.sleeps, []);
      assert.ok(
        run.lines.includes(
          `Stopped at the API rate limit after ${gh.calls.length} requests while listing; nothing was deleted, the next run lists again.`,
        ),
        run.lines.join('\n'),
      );
    });
});

test('listing policy: a 5xx on a listing page is retried after a short backoff, and the run carries on', async () => {
  const gh = fakeGh(listingPolicyFixture(), {
    failList: { 'caches:2': [serverError, serverError] },
  });
  const run = await liveRun(gh);
  assert.deepEqual(run.sleeps, [1000, 2000]);
  assert.equal(run.code, 0);
  assert.equal(run.deletes, 149);
  assert.equal(
    run.lines.at(-1),
    '150 listed; deleted 149, kept 1, 0 already gone, 0 failed.',
  );
});

test('listing policy: a 5xx that persists through the retries stops cleanly, deletes nothing, exits 0', async () => {
  const gh = fakeGh(listingPolicyFixture(), {
    failList: { 'pulls:1': serverError },
  });
  const run = await liveRun(gh);
  assert.deepEqual(run.sleeps, [1000, 2000]);
  assert.equal(run.code, 0);
  assert.equal(run.deletes, 0);
  // Two cache pages, then the pulls page's first try and both retries.
  assert.ok(
    run.lines.includes(
      'Stopped at a server error that persisted through 2 retries after 5 requests while listing; nothing was deleted, the next run lists again.',
    ),
    run.lines.join('\n'),
  );
  assert.ok(run.warnings.some((w) => w.endsWith(`: ${serverError.message}`)));
});

test('listing policy: a 401 or a 403 that is not a rate limit stops at once and exits 1', async (t) => {
  for (const [status, message] of [
    [403, 'gh: Resource not accessible by integration (HTTP 403)'],
    [401, 'gh: Bad credentials (HTTP 401)'],
  ])
    await t.test(`HTTP ${status}`, async () => {
      const gh = fakeGh(listingPolicyFixture(), {
        failList: { 'caches:1': { status, message } },
      });
      const run = await liveRun(gh);
      assert.equal(run.code, 1);
      assert.equal(gh.calls.length, 1);
      assert.deepEqual(run.sleeps, []);
      assert.ok(
        run.lines.includes(
          'Stopped at a permission error (HTTP 401/403, not a rate limit) after 1 requests while listing; nothing was deleted, the next run lists again.',
        ),
        run.lines.join('\n'),
      );
      assert.ok(run.warnings.some((w) => w.endsWith(`: ${message}`)));
    });
});

/** Caches of a deleted branch, a living one, a tag and main, each once. */
function branchFixture() {
  const on = (ref) =>
    cache(nextjs('d'), { ref, created: NOW - HOUR, accessed: NOW - HOUR });
  return {
    main: on(MAIN),
    gone: on('refs/heads/w8/landing'),
    living: on('refs/heads/w8/landing-2'),
    tag: on('refs/tags/w8/landing'),
  };
}

test('deleted branches: every cache of a branch that no longer exists goes; main, living branches and tags keep theirs', async () => {
  const { main, gone, living, tag } = branchFixture();
  const names = Array.from({ length: 100 }, (_, i) => `a-${i}`);
  const gh = fakeGh([main, gone, living, tag], {
    branches: [...names, 'main', 'w8/landing-2'],
  });
  const run = await liveRun(gh);
  assert.equal(run.code, 0);
  assert.deepEqual(
    gh.calls.filter((c) => c.startsWith('DELETE')),
    [`DELETE repos/${REPO}/actions/caches/${gone.id}`],
  );
  assert.ok(run.lines.some((l) => l.endsWith('(deleted-branch)')));
});

test('deleted branches: main is never taken for a deleted branch, whatever the branch listing says', () => {
  const { main, gone } = branchFixture();
  const plan = (branches) =>
    planPrune([main, gone], { now: NOW, openPrs: new Set(), branches }).map(
      ({ cache: c }) => c.id,
    );
  assert.deepEqual(plan(new Set(['other'])), [gone.id]);
  // No listing: no branch counts as deleted.
  assert.deepEqual(plan(undefined), []);
});

test('deleted branches: a failed, empty or main-less branch listing deletes nothing at all', async (t) => {
  const superseded = cache(nextjs('0'), { created: NOW - 300 * HOUR });
  const notFound = { status: 404, message: 'gh: Not Found (HTTP 404)' };
  for (const [name, options, code] of [
    ['empty', { branches: [] }, 1],
    ['without main', { branches: ['w8/landing-2'] }, 1],
    ['404', { failList: { 'branches:1': notFound } }, 1],
    ['persistent 5xx', { failList: { 'branches:1': serverError } }, 0],
  ])
    await t.test(name, async () => {
      const { main, gone } = branchFixture();
      const gh = fakeGh([superseded, main, gone], options);
      const run = await liveRun(gh);
      assert.equal(run.code, code);
      assert.equal(run.deletes, 0);
      assert.ok(gh.calls.some((c) => c.includes('/branches?')));
    });
});

test('listing policy: any other listing failure (a 404 included) deletes nothing and exits 1', async () => {
  const message = 'gh: Not Found (HTTP 404)';
  const gh = fakeGh(listingPolicyFixture(), {
    failList: { 'caches:1': { status: 404, message } },
  });
  const errors = [];
  const code = await runCli(
    ['--repo', REPO],
    { PRUNE_LIVE: 'true' },
    {
      request: gh.request,
      now: NOW,
      ...quiet,
      error: (l) => errors.push(l),
      sleep: async () => {},
    },
  );
  assert.equal(code, 1);
  assert.deepEqual(gh.calls, [
    `GET repos/${REPO}/actions/caches?sort=created_at&direction=asc&per_page=100&page=1`,
  ]);
  assert.deepEqual(errors, [message]);
});

test('deadline: slow 5xx responses stop the run cleanly at RUN_DEADLINE_MS, before the job timeout', async () => {
  // Every request takes 30 s and every delete fails once with a 504 before
  // it succeeds: no stop rule fires, and the 250-request budget alone would
  // allow ~2 hours.
  let clock = NOW;
  const listing = listingPolicyFixture();
  const gh = fakeGh(listing, {
    failDelete: Object.fromEntries(
      listing.map((c) => [
        c.id,
        [{ status: 504, message: 'gh: Gateway Timeout (HTTP 504)' }],
      ]),
    ),
    onRequest: () => {
      clock += 30e3;
    },
  });
  const lines = [];
  const code = await runCli(
    ['--repo', REPO],
    { PRUNE_LIVE: 'true' },
    {
      request: gh.request,
      now: NOW,
      clock: () => clock,
      log: (l) => lines.push(l),
      warn: () => {},
      error: () => {},
      sleep: async (ms) => {
        clock += ms;
      },
    },
  );
  assert.equal(code, 0);
  // Without the deadline: 7,624 s, stopped by the budget after 250 requests.
  assert.equal(clock - NOW, 426e3);
  assert.ok(
    lines.includes(
      'Stopped at the run deadline (420 s) after 14 requests; 144 planned deletion(s) left for the next run.',
    ),
    lines.join('\n'),
  );
});

test('deadline: the deadline plus one slow request and job setup fits the job timeout', () => {
  const workflow = parse(
    fs.readFileSync(
      path.join(root, '.github/workflows/actions-cache-prune.yml'),
      'utf8',
    ),
  );
  const timeout = Object.values(workflow.jobs)[0]['timeout-minutes'] * 60e3;
  // GitHub ends any REST request after 10 s; allow 60 s for the one in flight
  // at the deadline and 60 s for checkout, Node startup and the summary.
  assert.equal(RUN_DEADLINE_MS, 420e3);
  assert.ok(RUN_DEADLINE_MS + 60e3 + 60e3 <= timeout, `${timeout} ms`);
});

// Only a finished daily run of PR Checks on main, in this
// repository, may start a prune from workflow_run.
const PRUNE_IF =
  "github.ref == 'refs/heads/main' && (github.event_name != 'workflow_run' ||" +
  " (github.event.workflow_run.head_branch == 'main' &&" +
  " github.event.workflow_run.event == 'schedule' &&" +
  ' github.event.workflow_run.head_repository.full_name == github.repository &&' +
  " (github.event.workflow_run.conclusion == 'success' || github.event.workflow_run.conclusion == 'failure')))";

test('workflow: PRUNE_LIVE is "true", dry run by default on dispatch, actions:write on the one job, GITHUB_TOKEN only', () => {
  const file = path.join(root, '.github/workflows/actions-cache-prune.yml');
  const text = fs.readFileSync(file, 'utf8');
  const workflow = parse(text);
  assert.deepEqual(Object.keys(workflow.on).sort(), [
    'schedule',
    'workflow_dispatch',
    'workflow_run',
  ]);
  // The cron stays as a backstop; main's PR Checks completions are the
  // reliable trigger.
  assert.deepEqual(workflow.on.schedule, [{ cron: '41 */3 * * *' }]);
  assert.deepEqual(workflow.on.workflow_run, {
    workflows: ['PR Checks'],
    types: ['completed'],
    branches: ['main'],
  });
  assert.deepEqual(workflow.on.workflow_dispatch.inputs, {
    dry_run: {
      description: 'List what would be deleted, delete nothing',
      type: 'boolean',
      default: true,
    },
  });
  // Nothing elevated at the workflow level; write only on the one job.
  assert.deepEqual(workflow.permissions, {});
  assert.deepEqual(workflow.concurrency, {
    group: 'actions-cache-prune',
    'cancel-in-progress': false,
  });
  const jobs = Object.values(workflow.jobs);
  assert.equal(jobs.length, 1);
  const [job] = jobs;
  // Main only (the next test evaluates it). The go-live switch is an in-repo
  // constant at workflow level, which neither the job nor the step
  // overrides; no repository settings.
  assert.equal(job.if, PRUNE_IF);
  // Live since row 2.3.96; 'false' is the kill switch (next test proves it).
  assert.equal(workflow.env.PRUNE_LIVE, 'true');
  assert.deepEqual(Object.keys(workflow.env), ['PRUNE_LIVE']);
  assert.equal(job.env, undefined);
  assert.doesNotMatch(text, /\bvars\./);
  assert.deepEqual(job.permissions, {
    actions: 'write',
    contents: 'read',
    'pull-requests': 'read',
  });
  assert.doesNotMatch(text, /secrets\./);
  const checkout = job.steps.find((s) =>
    s.uses?.startsWith('actions/checkout'),
  );
  assert.equal(checkout.with['persist-credentials'], false);
  // Main's commit, never the triggering run's head: no ref, no head_sha.
  assert.deepEqual(Object.keys(checkout.with).sort(), [
    'persist-credentials',
    'sparse-checkout',
    'sparse-checkout-cone-mode',
  ]);
  assert.doesNotMatch(text, /head_sha/);
  // The checkout carries the script and everything it imports.
  const sparse = checkout.with['sparse-checkout'].trim().split('\n');
  const source = fs.readFileSync(
    path.join(root, 'scripts/ci/actions-cache-prune.mjs'),
    'utf8',
  );
  for (const [, imported] of source.matchAll(/from '\.\/([^']+)'/g))
    assert.ok(
      sparse.includes(`scripts/ci/${imported}`),
      `${imported} is checked out`,
    );
  const step = job.steps.find((s) =>
    s.run?.includes('actions-cache-prune.mjs'),
  );
  // A dispatch passes --dry-run unless dry_run is unticked; whether anything
  // deletes is then up to PRUNE_LIVE (next test).
  assert.equal(
    step.run,
    `node scripts/ci/actions-cache-prune.mjs --repo "$REPO" \${{ github.event_name == 'workflow_dispatch' && inputs.dry_run && '--dry-run' || '' }}`,
  );
  assert.deepEqual(step.env, {
    GH_TOKEN: '${{ github.token }}',
    REPO: '${{ github.repository }}',
  });
});

const truthy = (v) =>
  !(v === false || v === 0 || v === '' || v == null || Number.isNaN(v));
/**
 * A GitHub Actions expression subset: string, boolean and null literals,
 * context paths, ==, !=, !, &&, || and parentheses. A missing path reads
 * null and strings compare case-insensitively, as on GitHub.
 */
function evaluate(expression, context) {
  const tokens = expression.match(
    /'(?:[^']|'')*'|[A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)*|==|!=|&&|\|\||[!()]|\S/g,
  );
  let i = 0;
  const equal = (a, b) =>
    typeof a === 'string' && typeof b === 'string'
      ? a.toLowerCase() === b.toLowerCase()
      : a === b;
  const primary = () => {
    const t = tokens[i++];
    if (t === '(') {
      const value = or();
      assert.equal(tokens[i++], ')', expression);
      return value;
    }
    if (t === '!') return !truthy(primary());
    if (t.startsWith("'")) return t.slice(1, -1).replaceAll("''", "'");
    if (t === 'true' || t === 'false' || t === 'null') return JSON.parse(t);
    if (/^[A-Za-z_]/.test(t))
      return t.split('.').reduce((o, k) => o?.[k] ?? null, context);
    throw new Error(`Unexpected ${t} in ${expression}`);
  };
  const comparison = () => {
    let value = primary();
    while (tokens[i] === '==' || tokens[i] === '!=') {
      const op = tokens[i++];
      value = equal(value, primary()) === (op === '==');
    }
    return value;
  };
  const and = () => {
    let value = comparison();
    while (tokens[i] === '&&') {
      i++;
      const right = comparison();
      value = truthy(value) ? right : value;
    }
    return value;
  };
  const or = () => {
    let value = and();
    while (tokens[i] === '||') {
      i++;
      const right = and();
      value = truthy(value) ? value : right;
    }
    return value;
  };
  const value = or();
  assert.equal(i, tokens.length, `parsed all of ${expression}`);
  return value;
}

test('expression evaluator: literals, paths, comparisons, precedence and null paths', () => {
  const context = { github: { ref: 'refs/heads/main', event: {} }, n: 0 };
  assert.equal(evaluate("github.ref == 'refs/heads/main'", context), true);
  assert.equal(evaluate("github.ref != 'refs/heads/main'", context), false);
  assert.equal(evaluate("github.ref == 'REFS/HEADS/MAIN'", context), true);
  assert.equal(evaluate('github.event.workflow_run.event', context), null);
  assert.equal(
    evaluate("github.event.workflow_run.event == 'push'", context),
    false,
  );
  assert.equal(evaluate("'it''s'", context), "it's");
  // && binds tighter than ||; parentheses override it.
  assert.equal(evaluate('true || false && false', context), true);
  assert.equal(evaluate('(true || false) && false', context), false);
  assert.equal(evaluate('!n && !null', context), true);
  assert.equal(evaluate("false && 'x' || 'y'", context), 'y');
  assert.equal(evaluate("true && 'x' || 'y'", context), 'x');
  assert.throws(() => evaluate('github.ref ==', context));
});

test("guard: workflow_run starts a prune only for main's finished daily PR Checks in this repository", () => {
  const workflow = parse(
    fs.readFileSync(
      path.join(root, '.github/workflows/actions-cache-prune.yml'),
      'utf8',
    ),
  );
  const job = Object.values(workflow.jobs)[0];
  const run = (overrides) => ({
    head_branch: 'main',
    head_sha: 'f'.repeat(40),
    event: 'schedule',
    conclusion: 'success',
    head_repository: { full_name: REPO },
    ...overrides,
  });
  // workflow_run's ref is always the default branch, whatever triggered it.
  const context = (event_name, workflow_run, ref = MAIN) => ({
    github: {
      ref,
      event_name,
      repository: REPO,
      event: workflow_run ? { workflow_run } : {},
    },
  });
  const cases = [
    ['schedule on main', context('schedule'), true],
    ['dispatch on main', context('workflow_dispatch'), true],
    [
      'dispatch from another branch',
      context('workflow_dispatch', null, 'refs/heads/feature'),
      false,
    ],
    ['main daily run, success', context('workflow_run', run()), true],
    [
      'main daily run, failure',
      context('workflow_run', run({ conclusion: 'failure' })),
      true,
    ],
    ['main push run', context('workflow_run', run({ event: 'push' })), false],
    [
      'pull_request run whose head branch is main',
      context('workflow_run', run({ event: 'pull_request' })),
      false,
    ],
    [
      'pull_request run from a feature branch',
      context(
        'workflow_run',
        run({ event: 'pull_request', head_branch: 'feature' }),
      ),
      false,
    ],
    [
      'pull_request_target run',
      context('workflow_run', run({ event: 'pull_request_target' })),
      false,
    ],
    [
      'manual PR Checks run on main',
      context('workflow_run', run({ event: 'workflow_dispatch' })),
      false,
    ],
    [
      'daily run of another branch',
      context('workflow_run', run({ head_branch: 'feature' })),
      false,
    ],
    [
      'fork head repository',
      context(
        'workflow_run',
        run({ head_repository: { full_name: 'fork/repo' } }),
      ),
      false,
    ],
    [
      'fork head repository on a pull_request run',
      context(
        'workflow_run',
        run({
          event: 'pull_request',
          head_repository: { full_name: 'fork/repo' },
        }),
      ),
      false,
    ],
    [
      'no head repository',
      context('workflow_run', run({ head_repository: null })),
      false,
    ],
    ...['cancelled', 'skipped', 'timed_out', 'action_required', null].map(
      (conclusion) => [
        `main push run, ${conclusion}`,
        context('workflow_run', run({ conclusion })),
        false,
      ],
    ),
  ];
  for (const [name, ctx, expected] of cases)
    assert.equal(truthy(evaluate(job.if, ctx)), expected, name);
});

/** A stateful cache API: deletes really remove entries from later listings. */
function liveGh(initial, { rateLimit = rateBody(1000) } = {}) {
  const state = { caches: [...initial], deletes: 0, requests: 0, rateReads: 0 };
  const request = async (endpoint, { method = 'GET' } = {}) => {
    if (endpoint === 'rate_limit') {
      state.rateReads++;
      return readRate(rateLimit);
    }
    state.requests++;
    const url = new URL(`https://x/${endpoint}`);
    if (method === 'DELETE') {
      const id = Number(url.pathname.split('/').pop());
      const before = state.caches.length;
      state.caches = state.caches.filter((c) => c.id !== id);
      if (state.caches.length === before)
        throw Object.assign(new Error('HTTP 404'), { status: 404 });
      state.deletes++;
      return null;
    }
    const page = Number(url.searchParams.get('page'));
    if (url.pathname.endsWith('/pulls')) return [];
    return {
      actions_caches: state.caches.slice((page - 1) * 100, page * 100),
    };
  };
  return { state, request };
}
const seeds = (n) =>
  Array.from({ length: n + 1 }, (_, i) =>
    cache(`Linux-jest-results-unit-1-main-${48000000000 + i}`, {
      created: NOW - (2000 - i) * HOUR,
    }),
  );

test('PRUNE_LIVE gate: nothing deletes unless it is "true", from the schedule, PR Checks or either dispatch', async () => {
  const workflow = parse(
    fs.readFileSync(
      path.join(root, '.github/workflows/actions-cache-prune.yml'),
      'utf8',
    ),
  );
  const step = Object.values(workflow.jobs)[0].steps.find((s) =>
    s.run?.includes('actions-cache-prune.mjs'),
  );
  assert.equal(step.env.PRUNE_LIVE, undefined);
  // The CLI arguments the workflow's run line gives each trigger.
  const expr = /\$\{\{\s*(.*?)\s*\}\}/.exec(step.run)[1];
  const argsFor = (event, dryRunInput) => {
    const js = expr
      .replaceAll('==', '===')
      .replaceAll('github.event_name', JSON.stringify(event))
      .replaceAll('inputs.dry_run', JSON.stringify(dryRunInput));
    const flag = new Function(`return (${js});`)();
    return step.run
      .replace(/\$\{\{.*?\}\}/, flag)
      .replace('"$REPO"', REPO)
      .trim()
      .split(/\s+/)
      .slice(2);
  };
  // workflow_run has no inputs: like the schedule it passes no flag, under
  // GitHub's own evaluation too.
  assert.equal(
    evaluate(expr, { github: { event_name: 'workflow_run' }, inputs: {} }),
    '',
  );
  assert.equal(
    evaluate(expr, {
      github: { event_name: 'workflow_dispatch' },
      inputs: { dry_run: true },
    }),
    '--dry-run',
  );
  assert.equal(
    evaluate(expr, {
      github: { event_name: 'workflow_dispatch' },
      inputs: { dry_run: false },
    }),
    '',
  );
  const paths = {
    schedule: argsFor('schedule', null),
    workflow_run: argsFor('workflow_run', null),
    'dispatch dry_run=true': argsFor('workflow_dispatch', true),
    'dispatch dry_run=false': argsFor('workflow_dispatch', false),
  };
  assert.deepEqual(paths.schedule, ['--repo', REPO]);
  assert.deepEqual(paths.workflow_run, ['--repo', REPO]);
  assert.deepEqual(paths['dispatch dry_run=true'], [
    '--repo',
    REPO,
    '--dry-run',
  ]);
  assert.deepEqual(paths['dispatch dry_run=false'], ['--repo', REPO]);
  for (const live of [
    workflow.env.PRUNE_LIVE,
    'false',
    undefined,
    'TRUE',
    'true',
  ])
    for (const [name, argv] of Object.entries(paths)) {
      const gh = liveGh(seeds(5));
      const lines = [];
      const code = await runCli(
        argv,
        { ...workflow.env, PRUNE_LIVE: live },
        {
          request: gh.request,
          now: NOW,
          log: (l) => lines.push(l),
          warn: () => {},
          error: () => {},
        },
      );
      const deletes =
        live === 'true' && name !== 'dispatch dry_run=true' ? 5 : 0;
      assert.equal(gh.state.deletes, deletes, `PRUNE_LIVE=${live} ${name}`);
      assert.equal(code, 0, `PRUNE_LIVE=${live} ${name} exits 0`);
      // A dry run still lists and logs the full plan.
      if (!deletes)
        assert.equal(
          lines.filter((l) => l.startsWith('Would delete ')).length,
          5,
        );
    }
});

test('budget: a live run stops cleanly at 250 requests, exits 0, and later runs resume until done', async () => {
  // A quarter of the GITHUB_TOKEN's 1,000 requests an hour, which every
  // workflow in the repository shares; raising it is a reviewed change here.
  assert.equal(REQUEST_BUDGET, 250);
  const all = seeds(700);
  const newest = all.at(-1);
  const gh = liveGh(all);
  const run = async () => {
    const lines = [];
    const code = await runCli(
      ['--repo', REPO],
      { PRUNE_LIVE: 'true' },
      {
        request: gh.request,
        now: NOW,
        log: (l) => lines.push(l),
        warn: () => {},
        error: () => {},
      },
    );
    return { code, lines };
  };
  // Run 1: 8 listing pages and 1 PR page, then 241 deletes.
  const first = await run();
  assert.equal(first.code, 0);
  assert.equal(gh.state.deletes, 241);
  assert.ok(
    first.lines.includes(
      'Stopped at the request budget (250) after 250 requests; 459 planned deletion(s) left for the next run.',
    ),
  );
  // Oldest first, and the family's newest is never touched mid-way.
  assert.deepEqual(
    gh.state.caches.map((c) => c.id),
    all.slice(241).map((c) => c.id),
  );
  // Run 2 plans afresh from the shorter listing (5 + 1 pages).
  const second = await run();
  assert.equal(second.code, 0);
  assert.equal(gh.state.deletes, 241 + 244);
  assert.ok(
    second.lines.includes(
      'Stopped at the request budget (250) after 250 requests; 215 planned deletion(s) left for the next run.',
    ),
  );
  // Run 3 finishes.
  const third = await run();
  assert.equal(third.code, 0);
  assert.equal(gh.state.deletes, 700);
  assert.ok(!third.lines.some((l) => l.startsWith('Stopped')));
  assert.deepEqual(gh.state.caches, [newest]);
  // Run 4 has nothing left to do: idempotent.
  const fourth = await run();
  assert.equal(fourth.code, 0);
  assert.equal(gh.state.deletes, 700);
  assert.deepEqual(gh.state.caches, [newest]);
});

/**
 * One live CLI run over a 700-entry backlog (8 listing pages and 1 PR page)
 * after the given GET /rate_limit answer.
 */
async function floorRun(rateLimit) {
  const gh = liveGh(seeds(700), { rateLimit });
  const lines = [];
  const warnings = [];
  const code = await runCli(
    ['--repo', REPO],
    { PRUNE_LIVE: 'true' },
    {
      request: gh.request,
      now: NOW,
      log: (l) => lines.push(l),
      warn: (l) => warnings.push(l),
      error: () => {},
    },
  );
  return { code, lines, warnings, state: gh.state };
}

test('rate floor: remaining well above the floor gives the full 250-request budget', async () => {
  for (const remaining of [1000, 5000]) {
    const run = await floorRun(rateBody(remaining));
    assert.equal(run.state.rateReads, 1, `${remaining}: one read`);
    assert.ok(
      run.lines.includes(
        `Rate limit: ${remaining} core requests remaining, floor 750: budget 250 requests.`,
      ),
      run.lines.join('\n'),
    );
    assert.equal(run.code, 0);
    // The read is not one of the 250: 9 listing pages and 241 deletes.
    assert.equal(run.state.requests, 250);
    assert.equal(run.state.deletes, 241);
  }
});

test('rate floor: remaining just above the floor gives remaining - 750', async () => {
  for (const [remaining, budget] of [
    [760, 10],
    [999, 249],
  ]) {
    const run = await floorRun(rateBody(remaining));
    assert.ok(
      run.lines.includes(
        `Rate limit: ${remaining} core requests remaining, floor 750: budget ${budget} requests.`,
      ),
      run.lines.join('\n'),
    );
    assert.equal(run.code, 0);
    assert.equal(run.state.requests, budget);
    assert.equal(run.state.deletes, budget - 9);
    assert.ok(
      run.lines.includes(
        `Stopped at the request budget (${budget}) after ${budget} requests; ${700 - (budget - 9)} planned deletion(s) left for the next run.`,
      ),
      run.lines.join('\n'),
    );
  }
});

test('rate floor: remaining at or below the floor deletes nothing, lists nothing and exits 0', async () => {
  for (const remaining of [751, 750, 749, 0]) {
    const run = await floorRun(rateBody(remaining));
    const line = `Rate limit: ${remaining} core requests remaining, at or below the floor of 750: no deletes this run.`;
    if (remaining > 750) {
      // One over the floor still runs, on a one-request budget.
      assert.ok(!run.lines.includes(line));
      assert.equal(run.state.requests, 1);
      continue;
    }
    assert.ok(run.lines.includes(line), run.lines.join('\n'));
    assert.equal(run.code, 0);
    assert.equal(run.state.requests, 0, 'not even a listing page');
    assert.equal(run.state.deletes, 0);
  }
});

test('rate floor: a failed or unusable read falls back to a 25-request budget and logs it', async () => {
  for (const [name, rateLimit, why] of [
    [
      'HTTP 502',
      Object.assign(new Error('gh: Bad Gateway (HTTP 502)'), { status: 502 }),
      'gh: Bad Gateway (HTTP 502)',
    ],
    ['no core resource', { resources: {} }, 'no core remaining count'],
    ['a string count', rateBody('900'), 'no core remaining count'],
    ['a negative count', rateBody(-1), 'no core remaining count'],
  ]) {
    const run = await floorRun(rateLimit);
    assert.ok(
      run.lines.includes(
        `Rate limit unknown (${why}): fallback budget of 25 requests.`,
      ),
      `${name}\n${run.lines.join('\n')}`,
    );
    assert.equal(run.code, 0, name);
    assert.equal(run.state.requests, 25, name);
    assert.equal(run.state.deletes, 16, name);
  }
});

test('budget: a full run fits the job timeout even if every delete needs both 5xx retries', () => {
  const workflow = parse(
    fs.readFileSync(
      path.join(root, '.github/workflows/actions-cache-prune.yml'),
      'utf8',
    ),
  );
  const timeout = Object.values(workflow.jobs)[0]['timeout-minutes'] * 60e3;
  // gh api takes ~0.8 s a call on a Windows desktop; count 1 s.
  const calls = REQUEST_BUDGET * 1000;
  const backoff =
    Math.floor(REQUEST_BUDGET / (RETRY_DELAYS_MS.length + 1)) *
    RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);
  assert.equal(calls + backoff, 499e3);
  assert.ok(calls + backoff < timeout, `${calls + backoff} ms of ${timeout}`);
});
