/**
 * Backup text for a browser snapshot. Parsing re-checks every proof, so a
 * truncated or edited backup is refused before anything is restored from it.
 */

import { snapshotRefusals } from './browserSnapshotProofs';
import {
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
  // The proofs walk both lists, so they must be lists first.
  if (
    !Array.isArray(parsed?.databases) ||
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
  const refusals = snapshotRefusals(parsed);
  if (refusals.length > 0) return { ok: false, refusals };
  return { ok: true, snapshot: parsed };
}
