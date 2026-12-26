import type {
  IMatchRecordEntry,
  IMatchRecordHeader,
  IMatchRecordStretch,
} from '@/lib/multiplayer/server/matchRecordTypes';

import type { DurableMatchStore } from '../DurableMatchStore';

import { matchRecordHeaderDigest } from '../matchRecord';

/**
 * The entries of a match from `from` on, straight from the rows: what a
 * device would send that passed its record on before the battle is over.
 */
export function storedRecord(
  store: DurableMatchStore,
  matchId: string,
  from = 0,
): IMatchRecordStretch & { readonly header: IMatchRecordHeader } {
  const header = store.matchRecordHeader(matchId);
  if (header === null) throw new Error(`${matchId} has no signed record`);
  const rows = store
    .getDatabase()
    .prepare(
      `SELECT * FROM mp_match_events
        WHERE match_id = ? AND sequence >= ? ORDER BY sequence`,
    )
    .all(matchId, from) as Record<string, string>[];
  return {
    header,
    headerDigest: matchRecordHeaderDigest(header),
    entries: rows.map(
      (row): IMatchRecordEntry => ({
        sequence: Number(row.sequence),
        event: JSON.parse(row.event_json!),
        digest: row.digest!,
        stateDigest: row.state_digest!,
        signer: row.signer!,
        signature: row.signature!,
      }),
    ),
  };
}
