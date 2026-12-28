/** Reads the replay index; an entry of an unknown source is left out. */

import type { IReplayManifestEntry } from '@/lib/replay-library/types';

import { logger } from '@/utils/logger';

import {
  hasRecognizedReplaySource,
  lacksForces,
  lacksTurns,
  readStoredIndex,
  repairStoredManifest,
  resolveIndexPath,
} from './index-writer';
import { replayLibraryRoot } from './libraryRoot';

export interface IReadReplayIndexOptions {
  /** Another folder than the library root. */
  readonly cwd?: string;
  /** Library listing opts in; persistence dedup reads must remain read-only. */
  readonly repairStored?: boolean;
}

/**
 * The entries of `replay-index.json`, or of a scan of the recordings when the
 * file is missing. Any other read or parse error propagates.
 */
export async function readReplayIndex(
  options: IReadReplayIndexOptions = {},
): Promise<readonly IReplayManifestEntry[]> {
  const cwd = replayLibraryRoot(options.cwd);
  const indexPath = resolveIndexPath(cwd);

  const stored = await readStoredIndex(indexPath);
  if (stored === null) {
    logger.debug(
      '[replay-library] replay-index.json missing — falling back to backfill scan',
      { indexPath },
    );
    // Keep the scanner lazy so normal replay API bundles do not trace the
    // developer's entire simulation-reports/ tree during standalone builds.
    const { scanReplayDirectory } = await import('./backfill-scan');
    return scanReplayDirectory({ cwd });
  }

  const recognized: IReplayManifestEntry[] = [];
  for (const candidate of stored) {
    if (hasRecognizedReplaySource(candidate)) {
      recognized.push(candidate);
    } else {
      logger.debug(
        '[replay-library] skipping replay-index entry with unrecognized replaySource',
        candidate,
      );
    }
  }

  if (
    options.repairStored &&
    recognized.some(
      (entry) =>
        lacksTurns(entry) ||
        lacksForces(entry) ||
        (entry.bvTotal === 0 && entry.bvTotalRecorded !== true),
    )
  ) {
    return (await repairStoredManifest({ cwd })).filter(
      hasRecognizedReplaySource,
    );
  }
  return recognized;
}
