/**
 * Server-only proof of what a solo review staged. The review's transaction
 * digests the rows it actually persisted: the encounter, each force with its
 * slots in order, and each opposing pilot with its history rows. Cancel then
 * withdraws a record only while its rows still match exactly; timestamps
 * prove nothing because an edit can share the staging millisecond. A review
 * saved before this proof existed has none, so cancel keeps its records.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/encounter-system/spec.md
 */
import type Database from 'better-sqlite3';

import { z } from 'zod';

import { hashState } from '@/utils/events/hashUtils';

export type StagedRecordKind = 'encounter' | 'force' | 'pilot';

export interface IStagedRecordIds {
  readonly encounterId: string;
  readonly forceIds: readonly string[];
  readonly pilotIds: readonly string[];
}

/** Answers whether a staged record is still exactly as the review left it. */
export type StagingProof = (kind: StagedRecordKind, id: string) => boolean;

const digests = z.record(z.string(), z.string().length(64));
const evidenceSchema = z.strictObject({
  encounter: digests,
  force: digests,
  pilot: digests,
});
type Evidence = z.infer<typeof evidenceSchema>;

/** Every row a staged record owns, ordered so equal content hashes equally. */
const RECORD_ROWS: Record<
  StagedRecordKind,
  { readonly owner: string; readonly children: readonly string[] }
> = {
  encounter: { owner: 'SELECT * FROM encounters WHERE id=?', children: [] },
  force: {
    owner: 'SELECT * FROM forces WHERE id=?',
    children: [
      'SELECT * FROM force_assignments WHERE force_id=? ORDER BY slot,id',
    ],
  },
  pilot: {
    owner: 'SELECT * FROM pilots WHERE id=?',
    children: [
      'SELECT * FROM pilot_abilities WHERE pilot_id=? ORDER BY id',
      'SELECT * FROM pilot_kills WHERE pilot_id=? ORDER BY id',
      'SELECT * FROM pilot_missions WHERE pilot_id=? ORDER BY id',
    ],
  },
};

function recordDigest(
  db: Database.Database,
  kind: StagedRecordKind,
  id: string,
): string | undefined {
  const { owner, children } = RECORD_ROWS[kind];
  const row = db.prepare(owner).get(id);
  if (row === undefined) return;
  return hashState([row, ...children.map((sql) => db.prepare(sql).all(id))]);
}

function install(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS solo_operation_staging(
    campaign_id TEXT NOT NULL,
    command_id TEXT NOT NULL,
    evidence TEXT NOT NULL,
    PRIMARY KEY (campaign_id,command_id)
  )`);
}

/** Runs in the transaction that saves the review, after staging wrote. */
export function captureSoloStagingEvidence(
  db: Database.Database,
  campaignId: string,
  commandId: string,
  staged: IStagedRecordIds,
): void {
  if (!db.inTransaction)
    throw new Error('Staging evidence requires the review transaction');
  const capture = (kind: StagedRecordKind, ids: readonly string[]) =>
    Object.fromEntries(
      ids.map((id) => {
        const digest = recordDigest(db, kind, id);
        if (!digest) throw new Error('Missing staged ' + kind);
        return [id, digest];
      }),
    );
  const evidence: Evidence = {
    encounter: capture('encounter', [staged.encounterId]),
    force: capture('force', staged.forceIds),
    pilot: capture('pilot', staged.pilotIds),
  };
  install(db);
  db.prepare(
    'INSERT INTO solo_operation_staging(campaign_id,command_id,evidence) VALUES(?,?,?)',
  ).run(campaignId, commandId, JSON.stringify(evidence));
}

/** Undefined when the review predates staging evidence. */
export function readSoloStagingProof(
  db: Database.Database,
  campaignId: string,
  commandId: string,
): StagingProof | undefined {
  const installed = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solo_operation_staging'",
    )
    .get();
  if (!installed) return;
  const json = db
    .prepare(
      'SELECT evidence FROM solo_operation_staging WHERE campaign_id=? AND command_id=?',
    )
    .pluck()
    .get(campaignId, commandId);
  if (json === undefined) return;
  if (typeof json !== 'string') throw new Error('Invalid staging evidence');
  const evidence = evidenceSchema.parse(JSON.parse(json));
  return (kind, id) =>
    Object.hasOwn(evidence[kind], id) &&
    recordDigest(db, kind, id) === evidence[kind][id];
}
