/**
 * Backup text for a browser snapshot. Parsing re-checks every proof, so a
 * truncated or edited backup is refused before anything is restored from it.
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import { findProofMismatches } from './browserSnapshotProofs';
import {
  BROWSER_SNAPSHOT_FORMAT,
  BROWSER_SNAPSHOT_FORMAT_VERSION,
  BrowserRefusalCode,
  type CaptureResult,
  type IBrowserStoreSnapshot,
} from './browserStoreTypes';

export function serializeBrowserSnapshot(
  snapshot: IBrowserStoreSnapshot,
): string {
  return JSON.stringify(snapshot);
}

export function parseBrowserSnapshot(text: string): CaptureResult {
  let parsed: IBrowserStoreSnapshot;
  try {
    parsed = JSON.parse(text) as IBrowserStoreSnapshot;
  } catch (error) {
    return {
      ok: false,
      refusals: [
        {
          code: BrowserRefusalCode.InvalidSnapshot,
          location: 'snapshot',
          detail: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
  if (
    !parsed ||
    parsed.format !== BROWSER_SNAPSHOT_FORMAT ||
    parsed.formatVersion !== BROWSER_SNAPSHOT_FORMAT_VERSION ||
    !Array.isArray(parsed.databases) ||
    !Array.isArray(parsed.localStorage?.entries)
  ) {
    return {
      ok: false,
      refusals: [
        {
          code: BrowserRefusalCode.InvalidSnapshot,
          location: 'snapshot',
          detail: 'Unknown snapshot format or version',
        },
      ],
    };
  }
  const mismatches = findProofMismatches(parsed);
  if (mismatches.length > 0) {
    return {
      ok: false,
      refusals: mismatches.map((location) => ({
        code: BrowserRefusalCode.ProofMismatch,
        location,
        detail: 'Content does not match its recorded proof',
      })),
    };
  }
  return { ok: true, snapshot: parsed };
}
