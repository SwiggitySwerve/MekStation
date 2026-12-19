/* eslint-disable @typescript-eslint/no-require-imports -- Jest loads this file as CommonJS */
/**
 * Duration-weighted shard planning shared by the Jest sequencer
 * (duration-sequencer.js) and the durations updater
 * (scripts/jest/update-test-durations.mjs).
 *
 * Pure and deterministic: every shard process computes the same plan from the
 * same file list and the same committed durations, so the shards partition the
 * run with no gaps and no overlap without talking to each other.
 */
const fs = require('fs');
const path = require('path');

/** Weight (ms) for a file with no recorded duration, e.g. a brand-new test. */
const UNKNOWN_FILE_MS = 400;

const DEFAULT_DURATIONS_FILE = path.join(__dirname, 'test-durations.json');

/** Absolute test path -> repo-relative POSIX path (the durations file's keys). */
function toRepoPath(rootDir, absolutePath) {
  return path.relative(rootDir, absolutePath).split(path.sep).join('/');
}

/**
 * Read the committed { "<repo path>": <ms> } map. A missing or unreadable file
 * is not an error: with no durations every file weighs the same and the plan
 * degrades to an even split by count.
 */
function loadDurations(
  file = process.env.JEST_TEST_DURATIONS_FILE || DEFAULT_DURATIONS_FILE,
) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Work a CI job does besides its Jest shard, in the unit of the recorded durations
 * (committed ms), so the Jest share of the busiest job is smaller. Keyed
 * `<project>/<shardCount>`; a project and count with no entry get an even plan.
 *
 * `unit/4` follows the pr-checks.yml job layout: shards 1 and 2 also run a corpus
 * shard (medians 46 s and 60 s), shard 3 the Validate Combat Suite (median 75 s),
 * measured on main pushes 44380502881, 44382241623, 44384341452, 44387833172 and
 * 44389999021 (2026-11-18), and shard 4 the roadmap tooling tests (median 120 s
 * over the 33 Static Checks runs that ran them, 2026-11-18/19) and then the
 * miniature pack fetch and model tests (19 s and 25 s, the mean of the only two
 * runs that had them, PR runs 50464441675 and 50468668582, 2026-12-19). Seconds
 * become weight at 4,157 committed ms per second, the rate measured for the
 * earlier 3-shard layout (its unit steps ran 231 s for a planned 960,000 each).
 * Each preload is weighed whether or not its gate is on. Re-measure these when
 * the job layout changes.
 */
const SHARD_PRELOAD_MS = { 'unit/4': [191000, 249000, 312000, 682000] };

/**
 * The preload for a shard plan over tests of the given projects (their display
 * names, one per test), or undefined for an even plan. Only a plan over ONE project
 * is loaded: a run that mixes projects (a local `jest --shard 1/3`) lists them in an
 * order that can differ between shard processes, and a plan that depended on it
 * could run a file twice or never.
 */
function projectKey(displayNames, shardCount) {
  const names = new Set(
    displayNames.map((d) => (d && typeof d === 'object' ? d.name : d)),
  );
  return names.size === 1 ? `${[...names][0]}/${shardCount}` : undefined;
}

function preloadFor(displayNames, shardCount) {
  const preload = SHARD_PRELOAD_MS[projectKey(displayNames, shardCount)];
  return Array.isArray(preload) && preload.length === shardCount
    ? preload
    : undefined;
}

// Only the third unit job in pr-checks.yml installs pinned mm-data. Reserve
// these suites there before distributing the rest of the load. Other project
// layouts (including a mixed local run) keep the normal duration-based plan.
const PAPER_SUITES = new Map([
  ...[
    'bipedPipFidelity',
    'bipedPipGeometry',
    'capitalTemplated',
    'recordSheetPart3',
    'smallUnitInventory',
  ].map((name) => [`src/__tests__/service/printing/${name}.test.ts`, 2]),
  ['src/__tests__/service/printing/recordSheetCrafts.test.tsx', 2],
  [
    'src/services/printing/svgRecordSheetRenderer/vehicle/__tests__/vehicleAdapter.test.ts',
    2,
  ],
]);

function fixedShardsFor(displayNames, shardCount) {
  return projectKey(displayNames, shardCount) === 'unit/4'
    ? PAPER_SUITES
    : undefined;
}

function weightOf(file, durations) {
  const ms = durations[file];
  return Number.isFinite(ms) && ms > 0 ? ms : UNKNOWN_FILE_MS;
}

/**
 * Longest-processing-time-first bin packing: heaviest file first, each onto
 * the currently lightest shard. Ties break on path then shard index so the
 * result never depends on input order.
 *
 * `preload` is each shard's work outside this plan (see SHARD_PRELOAD_MS): the shards
 * start at those loads, so `loads` includes them.
 *
 * @returns {{ shardOf: Map<string, number>, loads: number[] }} zero-based
 */
function planShards(files, durations, shardCount, preload, fixed) {
  if (!Number.isInteger(shardCount) || shardCount < 1) {
    throw new Error(`shardCount must be a positive integer, got ${shardCount}`);
  }
  const items = [...new Set(files)]
    .map((file) => ({ file, weight: weightOf(file, durations) }))
    .sort(
      (a, b) =>
        b.weight - a.weight || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0),
    );
  const loads =
    preload && preload.length === shardCount
      ? [...preload]
      : new Array(shardCount).fill(0);
  const shardOf = new Map();
  if (fixed) {
    for (const { file, weight } of items) {
      const target = fixed.get(file);
      if (target === undefined) continue;
      shardOf.set(file, target);
      loads[target] += weight;
    }
  }
  for (const { file, weight } of items) {
    if (shardOf.has(file)) continue;
    let target = 0;
    for (let i = 1; i < shardCount; i += 1) {
      if (loads[i] < loads[target]) target = i;
    }
    shardOf.set(file, target);
    loads[target] += weight;
  }
  return { shardOf, loads };
}

module.exports = {
  fixedShardsFor,
  UNKNOWN_FILE_MS,
  DEFAULT_DURATIONS_FILE,
  toRepoPath,
  loadDurations,
  weightOf,
  planShards,
  preloadFor,
  SHARD_PRELOAD_MS,
};
