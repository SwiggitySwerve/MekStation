// Shared extraction for the scheduling seed updater and advisory CI reports.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { toRepoPath } = require('../../config/jest/shard-planner.js');

export function mergeFileDurations(target, incoming) {
  for (const [file, ms] of Object.entries(incoming))
    target[file] = Math.max(target[file] ?? 0, ms);
}

export function measureJestFiles(parsed, root) {
  const durations = {};
  let filesSeen = 0;
  if (Array.isArray(parsed?.testResults)) {
    for (const result of parsed.testResults) {
      const ms = result.endTime - result.startTime;
      if (!Number.isFinite(ms)) continue;
      filesSeen += 1;
      const file = toRepoPath(root, result.name);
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
      filesSeen += 1;
      const file = rawFile.replace(/\\/g, '/').replace(/^\.\//, '');
      mergeFileDurations(durations, { [file]: ms });
    }
    return { filesSeen, durations };
  }
  throw new Error(
    'no testResults array or timingFiles map; is it a jest --json or cached-tests report?',
  );
}
