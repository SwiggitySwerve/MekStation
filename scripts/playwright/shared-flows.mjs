// Owns the shared-flow map: its validation, and the flow-keyed PR selection
// that Detect Changes runs. Detect Changes has no node_modules, so selection
// uses only Node built-ins and picomatch loads inside the guard alone.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { srcPath } from '../lib/package-roots.cjs';

export const SHARED_FLOWS = 'config/playwright/shared-flows.json';

// Selection's matcher. The guard proves it matches exactly the tracked files
// picomatch (the documented glob dialect) matches, for every glob in the map.
// Globs name product source as `src/`, in whichever package it is.
const matchesGlob = (file, glob) =>
  path.posix.matchesGlob(srcPath(file), srcPath(glob));

const prFlows = (map) => map.flows.filter(({ tier }) => tier === 'pr');

// Files the built app never loads, so they cannot change a browser flow.
const NOT_IN_APP = [
  /(^|\/)__tests__\//,
  /\.test\.[cm]?[jt]sx?$/,
  /\.stories\.[cm]?[jt]sx?$/,
  /\.mdx?$/,
];
const appFilesOf = (changed) =>
  changed.filter((file) => !NOT_IN_APP.some((pattern) => pattern.test(file)));
// The first changed app file that matches one of the flow's globs.
const firstHit = (flow, appFiles) =>
  appFiles.find((file) => flow.paths.some((glob) => matchesGlob(file, glob)));
// What a map change must re-run: notes, owner or key order alone change nothing.
const selectionOf = (flow) =>
  flow && JSON.stringify([flow.tier, flow.paths, flow.specs]);

/**
 * The PR-tier flows a change hits and the specs they select. A changed file
 * the app can load hits a flow when it matches one of the flow's globs; an
 * edited PR-tier spec selects itself. Only specs in a head-map PR-tier flow
 * are ever selected: nightly-tier flows, the by-design list and env-gated
 * tooling never run on PRs.
 * When the map itself changed, every PR-tier flow whose entry differs between
 * the base and head maps is hit, and the specs of both versions are selected,
 * so a spec moved between flows still runs. A spec the change removes from PR
 * selection altogether is returned in `dropped` for the log, not run.
 */
export function flowSpecsForChanges(head, changed, base = head) {
  const selectable = new Set(prFlows(head).flatMap((flow) => flow.specs));
  const specs = new Set(changed.filter((file) => selectable.has(file)));
  const appFiles = appFilesOf(changed);
  const hits = new Map();
  for (const flow of prFlows(head)) {
    const file = firstHit(flow, appFiles);
    if (file === undefined) continue;
    hits.set(flow.id, file);
    for (const spec of flow.specs) specs.add(spec);
  }
  const dropped = new Set();
  if (changed.includes(SHARED_FLOWS)) {
    const before = new Map(prFlows(base).map((flow) => [flow.id, flow]));
    const after = new Map(prFlows(head).map((flow) => [flow.id, flow]));
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const [old, next] = [before.get(id), after.get(id)];
      if (selectionOf(old) === selectionOf(next)) continue;
      if (!hits.has(id)) hits.set(id, SHARED_FLOWS);
      for (const spec of [...(old?.specs ?? []), ...(next?.specs ?? [])])
        (selectable.has(spec) ? specs : dropped).add(spec);
    }
  }
  return {
    flows: [...hits]
      .map(([id, file]) => ({ id, file }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
    specs: [...specs].sort(),
    dropped: [...dropped].sort(),
  };
}

/**
 * The nightly-tier flows a change hits. They never select a PR spec; Detect
 * Changes logs them because §69 asks for a branch Nightly dispatch before merge.
 */
export function nightlyFlowHits(head, changed) {
  const appFiles = appFilesOf(changed);
  return head.flows
    .filter(({ tier }) => tier === 'nightly')
    .map((flow) => ({ id: flow.id, file: firstHit(flow, appFiles) }))
    .filter(({ file }) => file !== undefined)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/**
 * Live specs that never run on PRs: those only in nightly-tier flows, and the
 * nightly-only-by-design list. Other triggers drop them and ask for a branch
 * Nightly instead (§69).
 */
export function nightlyOnlySpecs(map) {
  const selectable = new Set(prFlows(map).flatMap((flow) => flow.specs));
  return new Set(
    [
      ...map.flows
        .filter(({ tier }) => tier === 'nightly')
        .flatMap((flow) => flow.specs),
      ...map['nightly-only-by-design'].map(({ spec }) => spec),
    ].filter((spec) => !selectable.has(spec)),
  );
}

// These tooling projects require explicit env selection and do not run nightly.
export const ENV_GATED_TOOLING = new Set([
  'e2e/flow-audits.spec.ts', // MEKSTATION_FLOW_ID
  'e2e/scenario-pack-minting.spec.ts', // MEKSTATION_MINT_PACK_ID
]);
const isSpec = (value) =>
  typeof value === 'string' && /^e2e\/.*\.spec\.ts$/.test(value);
const LINUX_CASE = !['win32', 'darwin'].includes(process.platform);
const nonEmpty = (value) =>
  typeof value === 'string' && value.trim().length > 0;
const checkOwner = (owner) =>
  assert.ok(
    ['C1', 'C2', 'C3', 'C4'].includes(owner),
    `owner must be C1-C4: ${owner}`,
  );

export function checkSharedFlows(root) {
  const picomatch = createRequire(import.meta.url)('picomatch');
  const map = JSON.parse(
    fs.readFileSync(path.join(root, SHARED_FLOWS), 'utf8'),
  );
  const tracked = execFileSync('git', ['-C', root, 'ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean)
    .map(srcPath);
  // Read the working tree as well as the index so even a new, untracked spec
  // forces an explicit coverage decision. No Playwright collection is needed.
  const specs = new Set(
    fs
      .readdirSync(path.join(root, 'e2e'), {
        recursive: true,
        withFileTypes: true,
      })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.spec.ts'))
      .map((entry) =>
        path
          .relative(root, path.join(entry.parentPath, entry.name))
          .replaceAll('\\', '/'),
      ),
  );
  const mapped = new Set();
  const pending = new Set();
  const ids = new Set();
  assert.ok(
    Array.isArray(map.flows) && map.flows.length > 0,
    'flows must be a non-empty array',
  );
  const checkSpec = (spec) =>
    assert.ok(isSpec(spec) && specs.has(spec), `Missing spec: ${spec}`);
  for (const flow of map.flows) {
    assert.ok(
      nonEmpty(flow.id) && !ids.has(flow.id),
      `Invalid or duplicate flow id: ${flow.id}`,
    );
    ids.add(flow.id);
    checkOwner(flow.owner);
    assert.ok(
      ['pr', 'nightly'].includes(flow.tier),
      `Invalid tier: ${flow.id}`,
    );
    assert.ok(nonEmpty(flow.notes), `Missing notes: ${flow.id}`);
    assert.ok(
      Array.isArray(flow.paths) && flow.paths.length > 0,
      `Missing paths: ${flow.id}`,
    );
    for (const written of flow.paths) {
      assert.ok(
        nonEmpty(written) && !written.startsWith('!'),
        `Invalid path glob: ${written}`,
      );
      const glob = srcPath(written);
      // Neither dialect can match a file outside the glob's literal prefix.
      const prefix = glob.slice(0, glob.search(/[*?[{}()!+@\\]|$/));
      const candidates = tracked.filter((file) => file.startsWith(prefix));
      // Node's matcher ignores case in wildcard segments on Windows and macOS,
      // so there the guard compares case-insensitively (stricter than Node on
      // literal segments, which can only raise a false alarm). Selection runs
      // on Linux CI, where both matchers are case-sensitive and must agree.
      const matches = picomatch(glob, { dot: true, nocase: !LINUX_CASE });
      const documented = candidates.filter((file) => matches(file));
      assert.ok(
        documented.length > 0,
        `${flow.id}: glob matches no tracked file: ${glob}`,
      );
      const selected = candidates.filter((file) => matchesGlob(file, glob));
      assert.deepEqual(
        selected,
        documented,
        `${flow.id}: selection and the guard disagree on glob: ${glob}`,
      );
    }
    assert.ok(Array.isArray(flow.specs), `Missing specs array: ${flow.id}`);
    assert.ok(
      flow.pendingSpecs === undefined || Array.isArray(flow.pendingSpecs),
      `Invalid pendingSpecs: ${flow.id}`,
    );
    assert.ok(
      flow.specs.length > 0 || flow.pendingSpecs?.length > 0,
      `${flow.id} needs specs or pendingSpecs`,
    );
    assert.equal(
      new Set(flow.specs).size,
      flow.specs.length,
      `Duplicate specs: ${flow.id}`,
    );
    for (const spec of flow.specs) {
      checkSpec(spec);
      assert.ok(
        !ENV_GATED_TOOLING.has(spec),
        `Env-gated tooling cannot be mapped: ${spec}`,
      );
      mapped.add(spec);
    }
    for (const entry of flow.pendingSpecs ?? []) {
      assert.ok(isSpec(entry.spec), `Invalid pending spec: ${entry.spec}`);
      checkOwner(entry.owner);
      assert.ok(
        nonEmpty(entry.reason),
        `Pending spec needs a non-empty reason: ${entry.spec}`,
      );
      assert.ok(
        !fs.existsSync(path.join(root, entry.spec)),
        `Pending spec now exists; move it into specs: ${entry.spec}`,
      );
      assert.ok(
        !pending.has(entry.spec),
        `Duplicate pending spec: ${entry.spec}`,
      );
      pending.add(entry.spec);
    }
  }
  const byDesign = new Set();
  assert.ok(
    Array.isArray(map['nightly-only-by-design']),
    'Missing nightly-only-by-design array',
  );
  for (const { spec, reason } of map['nightly-only-by-design']) {
    checkSpec(spec);
    assert.ok(
      nonEmpty(reason),
      `By-design spec needs a non-empty reason: ${spec}`,
    );
    assert.ok(!mapped.has(spec), `Spec is both mapped and by-design: ${spec}`);
    assert.ok(!byDesign.has(spec), `Duplicate by-design spec: ${spec}`);
    assert.ok(
      !ENV_GATED_TOOLING.has(spec),
      `Env-gated tooling is not nightly: ${spec}`,
    );
    byDesign.add(spec);
  }
  for (const spec of specs) {
    assert.ok(
      mapped.has(spec) || byDesign.has(spec) || ENV_GATED_TOOLING.has(spec),
      `Unclassified E2E spec: ${spec}`,
    );
  }
  // A map change runs every affected flow's specs from both the base and head
  // maps (flowSpecsForChanges); a by-design-only change selects nothing.
  return {
    flows: ids.size,
    mapped: mapped.size,
    byDesign: byDesign.size,
    pending: pending.size,
  };
}
