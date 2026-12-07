// Shared extraction for the scheduling seed updater and advisory CI reports.
import { createRequire } from 'node:module';
import * as path from 'node:path';

const require = createRequire(import.meta.url);
const { toRepoPath } = require('../../config/jest/shard-planner.js');

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function mergeFileDurations(target, incoming) {
  for (const [file, ms] of Object.entries(incoming)) {
    if (BLOCKED_KEYS.has(file)) continue;
    const prev = Object.hasOwn(target, file) ? target[file] : 0;
    target[file] = Math.max(prev, ms);
  }
}

export function measureJestFiles(parsed, root) {
  const durations = {};
  let filesSeen = 0;
  if (Array.isArray(parsed?.testResults)) {
    for (const result of parsed.testResults) {
      const ms = result.endTime - result.startTime;
      if (!Number.isFinite(ms)) continue;
      const file = toRepoPath(root, result.name);
      if (!file || file === '.' || BLOCKED_KEYS.has(file)) continue;
      filesSeen += 1;
      // Preserve the existing updater's slower-measurement and zero-clamp policy.
      mergeFileDurations(durations, { [file]: ms });
    }
    return { filesSeen, durations };
  }
  if (
    parsed?.timingFiles &&
    typeof parsed.timingFiles === 'object' &&
    !Array.isArray(parsed.timingFiles)
  ) {
    for (const [rawFile, ms] of Object.entries(parsed.timingFiles)) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) continue;
      const file =
        path.isAbsolute(rawFile) && root
          ? toRepoPath(root, rawFile)
          : rawFile.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
      if (!file || file === '.' || BLOCKED_KEYS.has(file)) continue;
      filesSeen += 1;
      mergeFileDurations(durations, { [file]: ms });
    }
    return { filesSeen, durations };
  }
  throw new Error(
    'no testResults array or timingFiles map; is it a jest --json or cached-tests report?',
  );
}
