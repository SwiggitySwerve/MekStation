#!/usr/bin/env node
// Adds the passes of a pull request run to main's saved Jest results.
//
// A push to main that repeats a finished pull request run (tested-tree.mjs)
// runs no tests, so it would save no results either, and the next pull request
// would run again what this one already passed. GitHub does not let main read a
// pull request's caches, so the passes come from the reports that run uploaded.
//
// Usage: node scripts/ci/keep-jest-results.mjs <report.json> <cache-dir>
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import cachedTests from '../jest/cached-tests.js';

const KEY = /^[0-9a-f]{64}$/;

/** Record the report's passes in `store`; throws, adding none, on any doubt. */
export function keepPasses({ exitCode, passes }, store) {
  if (exitCode !== 0 || !Array.isArray(passes))
    throw new Error('Not the report of a passed run');
  for (const { file, key } of passes)
    if (typeof file !== 'string' || !KEY.test(key))
      throw new Error(`Not a pass: ${file} ${key}`);
  const passedAt = new Date().toISOString();
  for (const { file, key } of passes) store.put(key, { file, passedAt });
  return passes.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [report, dir] = process.argv.slice(2);
  const kept = keepPasses(
    JSON.parse(fs.readFileSync(report, 'utf8')),
    cachedTests.createStore(dir),
  );
  console.log(`Kept ${kept} passes of ${report} for main.`);
}
