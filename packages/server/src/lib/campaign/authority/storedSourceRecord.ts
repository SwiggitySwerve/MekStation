import type Database from 'better-sqlite3';

import {
  isSourceInstance,
  parseCampaignAuthority,
} from '@/lib/campaign/authority/campaignAuthority';

export function asRecord(
  value: unknown,
): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : null;
}

/**
 * True when the stored record's authority PARSES as something other than
 * source - the one state this command must not write into.
 *
 * Deliberately `parsed-and-not-source`, never `not-parsed-as-source`: a
 * record predating D2 carries no `authority` at all, `parseCampaignAuthority`
 * answers `failed` for it, and refusing those would refuse every legacy row.
 * `saveCampaign` can afford the stricter reading because it re-stamps the
 * authority it writes; this command only reads, so it declines to invent a
 * verdict about a record that never claimed one.
 */
function storedRecordIsNotSource(
  storedRecord: Readonly<Record<string, unknown>>,
): boolean {
  const parsed = parseCampaignAuthority(storedRecord.authority);
  return parsed.kind === 'ok' && !isSourceInstance(parsed.authority);
}

interface IStoredSourceRecord {
  /** The row's version, the compare-and-swap token. */
  readonly version: number;
  readonly storedRecord: Readonly<Record<string, unknown>>;
  readonly storedBody: Readonly<Record<string, unknown>>;
}

/**
 * A campaign's stored record and body, read on the caller's own handle. Null
 * for no row, an unreadable payload, or a record this machine is not the
 * source of (D2's source-mutation gate): the hire and the acceptance both
 * write `campaigns`, and neither may be a door into it that skips the gate.
 */
export function readStoredSourceRecord(
  db: Database.Database,
  campaignId: string,
): IStoredSourceRecord | null {
  const row = db
    .prepare('SELECT version, payload FROM campaigns WHERE id = ?')
    .get(campaignId) as
    | { readonly version: number; readonly payload: string }
    | undefined;
  if (row === undefined) return null;
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(row.payload);
  } catch {
    return null;
  }
  const storedRecord = asRecord(parsedJson);
  const storedBody = storedRecord === null ? null : asRecord(storedRecord.body);
  if (storedRecord === null || storedBody === null) return null;
  if (storedRecordIsNotSource(storedRecord)) return null;
  return { version: row.version, storedRecord, storedBody };
}
