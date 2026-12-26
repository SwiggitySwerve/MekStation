/**
 * What this process has already proven of each stored record, so that handing
 * it out again checks only what was added since. The restart check does not
 * use it.
 */

import type Database from 'better-sqlite3';

export interface IProvenRecord {
  readonly headerDigest: string;
  /** The newest entry whose signature was checked, with all before it. */
  readonly sequence: number;
  /** Its chain digest, which stands for every event up to it. */
  readonly digest: string | null;
  /** How many entries may leave this device; absent until that was worked out. */
  open?: number;
  /** The chain digest of the last of them; null without any. */
  openDigest?: string | null;
  /** One of the entries ends the game; absent until that was worked out. */
  ended?: boolean;
}

const records = new WeakMap<Database.Database, Map<string, IProvenRecord>>();

export function provenRecords(
  db: Database.Database,
): Map<string, IProvenRecord> {
  let known = records.get(db);
  if (!known) records.set(db, (known = new Map()));
  return known;
}
