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
const crypto = require('crypto');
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

function weightOf(file, durations) {
  const ms = durations[file];
  return Number.isFinite(ms) && ms > 0 ? ms : UNKNOWN_FILE_MS;
}

/**
 * The file's shards in its own fixed order of preference (rendezvous hashing):
 * the order depends on nothing but the path and the shard count.
 */
function preferredShards(file, shardCount) {
  return Array.from({ length: shardCount }, (_, shard) => ({
    shard,
    rank: crypto.createHash('sha1').update(`${file}\0${shard}`).digest('hex'),
  }))
    .sort((a, b) => (a.rank < b.rank ? -1 : 1))
    .map(({ shard }) => shard);
}

/**
 * Heaviest file first, each onto the first of its preferred shards that still has
 * room under the level load, or onto the lightest shard when none has. So the
 * shards end level, and one new or re-weighed file moves few others. That matters
 * because each CI shard keeps its own saved passes: always taking the lightest shard
 * moved 9 of 10 files when main gained two test files, and all of them ran again
 * (run 51282292819). Ties break on path, so the result never depends on input order.
 *
 * @returns {{ shardOf: Map<string, number>, loads: number[] }} zero-based
 */
function planShards(files, durations, shardCount) {
  if (!Number.isInteger(shardCount) || shardCount < 1) {
    throw new Error(`shardCount must be a positive integer, got ${shardCount}`);
  }
  const items = [...new Set(files)]
    .map((file) => ({ file, weight: weightOf(file, durations) }))
    .sort(
      (a, b) =>
        b.weight - a.weight || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0),
    );
  const loads = new Array(shardCount).fill(0);
  const shardOf = new Map();
  const level = items.reduce((sum, { weight }) => sum + weight, 0) / shardCount;
  for (const { file, weight } of items) {
    const target =
      preferredShards(file, shardCount).find(
        (shard) => loads[shard] + weight <= level,
      ) ?? loads.indexOf(Math.min(...loads));
    shardOf.set(file, target);
    loads[target] += weight;
  }
  return { shardOf, loads };
}

module.exports = {
  UNKNOWN_FILE_MS,
  DEFAULT_DURATIONS_FILE,
  toRepoPath,
  loadDurations,
  weightOf,
  planShards,
};
