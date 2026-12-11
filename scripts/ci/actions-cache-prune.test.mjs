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
  pruneCaches,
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

// Every actions/cache key template in every workflow and composite action.
function cacheKeyTemplates() {
  const files = [
    ...fs
      .readdirSync(path.join(root, '.github/workflows'))
      .map((f) => `.github/workflows/${f}`),
    ...fs
      .readdirSync(path.join(root, '.github/actions'))
      .map((d) => `.github/actions/${d}/action.yml`),
  ].filter((f) => /\.ya?ml$/.test(f) && fs.existsSync(path.join(root, f)));
  const templates = [];
  for (const file of files) {
    const doc = parse(fs.readFileSync(path.join(root, file), 'utf8'));
    const jobs = doc.jobs ? Object.values(doc.jobs) : [doc.runs ?? {}];
    for (const job of jobs)
      for (const step of job.steps ?? [])
        if (/^actions\/cache(\/(save|restore))?@/.test(step.uses ?? ''))
          templates.push({ file, name: step.name, key: step.with.key });
  }
  return templates;
}

/** Render a key template; `v` picks the values that may differ between saves. */
function render(template, v) {
  return template.replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_, expr) => {
    if (expr.startsWith('hashFiles(')) return v.hash;
    if (expr === 'steps.jest-transform-day.outputs.day') return v.day;
    if (expr === 'github.run_id') return v.run;
    if (expr === 'github.sha') return v.sha;
    if (expr === 'matrix.shard') return v.shard;
    if (expr.includes("'pr' || 'main'")) return 'main';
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

test('every cache key that changes per day, run, commit or lockfile keeps its family', () => {
  const templates = cacheKeyTemplates().filter(
    (t) => !t.key.includes('cache-primary-key'),
  );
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
  assert.deepEqual([...covered].sort(), ['day', 'hash', 'run', 'sha']);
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
      `Linux-ubuntu-26.04-X64-node22-modules-${h('4')}`,
      `Linux-ubuntu-26.04-X64-node22-modules-${h('7')}`,
    ],
    [
      `Linux-storybook-${h('8')}-${'1'.repeat(40)}`,
      `Linux-storybook-${h('8')}-${'2'.repeat(40)}`,
    ],
  ];
  for (const [a, b] of same) assert.equal(cacheFamily(a), cacheFamily(b));
  const apart = [
    [
      `Linux-jest-transform-${h('1')}-unit-1-20261211`,
      `Linux-jest-transform-${h('1')}-unit-2-20261211`,
    ],
    [
      `Linux-jest-transform-${h('1')}-unit-1-20261211`,
      `Linux-jest-coverage-transform-${h('1')}-20261211`,
    ],
    [
      'Linux-jest-results-unit-1-main-48877375166',
      'Linux-jest-results-unit-1-pr-48877375166',
    ],
    [
      `Linux-ubuntu-24.04-X64-node22-modules-${h('7')}`,
      `Linux-ubuntu-26.04-X64-node22-modules-${h('7')}`,
    ],
    [
      `electron-native-Linux-ubuntu26-20261129.15.1-${h('f')}-${h('b')}`,
      `electron-native-Linux-ubuntu26-20261207.23.1-${h('f')}-${h('b')}`,
    ],
  ];
  for (const [a, b] of apart) assert.notEqual(cacheFamily(a), cacheFamily(b));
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
  const modules = (hash) => `Windows-node22-modules-${hash.repeat(64)}`;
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

test('Nightly B still restores the 2026-12-11 coverage snapshot, before and after it saves', () => {
  // The coverage job is unchanged; this pins that the prune keeps its newest.
  const coverage =
    'Linux-jest-coverage-transform-1cad4c4b0540661ce43f92df13f661591e2c09353ad32770677a146529256cc4-';
  const nightlyA = cache(`${coverage}20261211`, {
    created: Date.parse('2026-12-11T21:53:13Z'),
  });
  const older = cache(`${coverage}20261210`, {
    created: Date.parse('2026-12-10T21:00:00Z'),
    accessed: Date.parse('2026-12-11T21:00:00Z'),
  });
  assert.deepEqual(deletedKeys([older, nightlyA]), []);
  assert.equal(cacheFamily(`${coverage}20261212`), cacheFamily(nightlyA.key));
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

/** A fake gh API: paged listings, recorded calls, scripted delete failures. */
function fakeGh(caches, { open = [], failDelete = {} } = {}) {
  const calls = [];
  const request = async (endpoint, { method = 'GET' } = {}) => {
    calls.push(`${method} ${endpoint}`);
    if (method === 'DELETE') {
      const id = Number(endpoint.split('/').pop());
      const error = failDelete[id];
      if (error) throw Object.assign(new Error(error.message), error);
      return null;
    }
    const url = new URL(`https://x/${endpoint}`);
    const page = Number(url.searchParams.get('page'));
    if (url.pathname.endsWith('/pulls'))
      return open
        .slice((page - 1) * 100, page * 100)
        .map((n) => ({ number: n }));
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
  assert.deepEqual(
    { ...result },
    { listed: 152, planned: 149, deleted: 149, gone: 0, failed: 0 },
  );
});

test('404 counts as gone, a rate limit stops the run red, a dry run deletes nothing', async () => {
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
  assert.equal(stopped.failed, 1);
  const dry = fakeGh(listing);
  const planned = await pruneCaches(
    { repo: REPO, dryRun: true },
    { request: dry.request, now: NOW, ...quiet },
  );
  assert.equal(planned.planned, 3);
  assert.ok(!dry.calls.some((c) => c.startsWith('DELETE')));
});

test('Actions Cache Prune runs on a schedule from main only, with actions:write', () => {
  const workflow = parse(
    fs.readFileSync(
      path.join(root, '.github/workflows/actions-cache-prune.yml'),
      'utf8',
    ),
  );
  assert.deepEqual(Object.keys(workflow.on).sort(), [
    'schedule',
    'workflow_dispatch',
  ]);
  assert.deepEqual(workflow.on.schedule, [{ cron: '41 */3 * * *' }]);
  assert.deepEqual(workflow.permissions, {});
  assert.deepEqual(workflow.concurrency, {
    group: 'actions-cache-prune',
    'cancel-in-progress': false,
  });
  const jobs = Object.values(workflow.jobs);
  assert.equal(jobs.length, 1);
  const [job] = jobs;
  assert.equal(job.if, "github.ref == 'refs/heads/main'");
  assert.deepEqual(job.permissions, {
    actions: 'write',
    contents: 'read',
    'pull-requests': 'read',
  });
  const checkout = job.steps.find((s) =>
    s.uses?.startsWith('actions/checkout'),
  );
  assert.equal(checkout.with['persist-credentials'], false);
  // The checkout carries the script and everything it imports.
  const sparse = checkout.with['sparse-checkout'].trim().split('\n');
  const source = fs.readFileSync(
    path.join(root, 'scripts/ci/actions-cache-prune.mjs'),
    'utf8',
  );
  for (const [, file] of source.matchAll(/from '\.\/([^']+)'/g))
    assert.ok(sparse.includes(`scripts/ci/${file}`), `${file} is checked out`);
  const step = job.steps.find((s) =>
    s.run?.includes('actions-cache-prune.mjs'),
  );
  assert.equal(
    step.run,
    'node scripts/ci/actions-cache-prune.mjs --repo "$REPO"',
  );
  assert.equal(step.env.GH_TOKEN, '${{ github.token }}');
});
