/**
 * SQLite replay checkpoint repository (replay-safety PR 15B).
 *
 * Borrowed-handle adapter (same idiom as the SQLite event journal)
 * over the PR-15A `replay_checkpoints` table. Checkpoints stay
 * DISPOSABLE CACHES:
 *
 * - `record` verifies the state bytes hash to the claimed
 *   `stateDigest` BEFORE writing (typed `state-digest-mismatch`
 *   otherwise), then performs a single plain INSERT - never
 *   INSERT OR REPLACE (the 15A integrity review pinned that REPLACE
 *   is delete-then-insert and must not masquerade as update). A slot
 *   collision is a typed `duplicate-checkpoint`; re-recording is an
 *   explicit `discard` followed by a fresh `record`.
 * - `selectRecoveryBase` reads candidate rows newest-revision-first
 *   for the expected pipeline identity and admits only fully written,
 *   digest-true, compatible rows. Digest verification is HONEST on
 *   both axes: the state digest is proven against the stored bytes,
 *   and the source-tail digest is compared against a CALLER-SUPPLIED
 *   expectation (required by the signature) computed from the journal
 *   tail - it is never defaulted from the row's own claim, which
 *   would self-satisfy the comparison and forge the PR-14
 *   `digestsVerified` flag. Corrupt or incompatible rows are
 *   skipped and reported by id - never returned, never repaired, and
 *   NOT auto-deleted (discard is the caller's explicit move). When
 *   nothing qualifies the decision is `full-replay`.
 * - Reads and selection are SELECT-only: journal authority rows, the
 *   store high-water, and the full-replay fallback are untouched (the
 *   contract test snapshots and proves it).
 *
 * @spec openspec/specs/event-store/spec.md
 */

import type Database from 'better-sqlite3';

import type {
  IReplayCheckpointExpectation,
  IReplayCheckpointMetadata,
} from '@/lib/events/replay/ReplayCheckpointCompatibility';

import {
  ReplayCheckpointError,
  createReplayCheckpointMetadata,
  digestReplayCheckpointState,
  evaluateReplayCheckpointCompatibility,
} from '@/lib/events/replay/ReplayCheckpointCompatibility';
import { isSqliteUniqueConstraintError } from '@/services/persistence/sqliteConstraintErrors';

export interface IRecordedReplayCheckpoint {
  readonly checkpointId: string;
  readonly metadata: IReplayCheckpointMetadata;
  readonly stateJson: string;
}

export type ReplayCheckpointRecoveryBase =
  | {
      readonly kind: 'checkpoint';
      readonly checkpoint: IRecordedReplayCheckpoint;
      readonly skippedCheckpointIds: readonly string[];
    }
  | {
      readonly kind: 'full-replay';
      readonly skippedCheckpointIds: readonly string[];
    };

interface ICheckpointMetadataRow {
  readonly checkpoint_id: string;
  readonly stream_id: string;
  readonly branch_id: string;
  readonly revision: number;
  readonly schema_pipeline_fingerprint: string;
  readonly projector_id: string;
  readonly projector_version: number;
  readonly source_tail_digest: string;
  readonly state_digest: string;
}

type RevisionFilter =
  | { readonly kind: 'all' }
  | { readonly kind: 'through'; readonly revision: number }
  | { readonly kind: 'exact'; readonly revision: number };

const METADATA_COLUMNS =
  'checkpoint_id, stream_id, branch_id, revision, schema_pipeline_fingerprint, projector_id, projector_version, source_tail_digest, state_digest';

/** The one error a taken identity slot raises, wherever it is detected. */
export function duplicateCheckpointError(): ReplayCheckpointError {
  return new ReplayCheckpointError(
    'duplicate-checkpoint',
    `A checkpoint already occupies this identity slot; discard it before re-recording`,
  );
}

export class SQLiteReplayCheckpointRepository {
  public constructor(private readonly db: Database.Database) {}

  /**
   * Records one checkpoint. The state bytes must hash to the claimed
   * digest before anything is written; the insert itself is a single
   * atomic statement, so a torn write can never leave a half-admitted
   * record.
   */
  public record(
    checkpointId: string,
    metadata: IReplayCheckpointMetadata,
    stateJson: string,
    recordedAt: string,
  ): void {
    if (checkpointId.trim().length === 0)
      throw new ReplayCheckpointError(
        'invalid-checkpoint-metadata',
        'checkpointId must not be empty',
      );
    const validated = createReplayCheckpointMetadata(metadata);
    let parsedState: unknown;
    try {
      parsedState = JSON.parse(stateJson);
    } catch {
      throw new ReplayCheckpointError(
        'invalid-checkpoint-metadata',
        `Checkpoint ${checkpointId} state bytes are not valid JSON`,
      );
    }
    const actualDigest = digestReplayCheckpointState(parsedState);
    if (actualDigest !== validated.stateDigest)
      throw new ReplayCheckpointError(
        'state-digest-mismatch',
        `Checkpoint ${checkpointId} state bytes hash to ${actualDigest}, not the claimed ${validated.stateDigest}`,
      );
    try {
      this.db
        .prepare(
          `INSERT INTO replay_checkpoints (
            checkpoint_id, stream_id, branch_id, revision,
            schema_pipeline_fingerprint, projector_id, projector_version,
            source_tail_digest, state_digest, state_json, recorded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          checkpointId,
          validated.streamId,
          validated.branchId,
          validated.revision,
          validated.schemaPipelineFingerprint,
          validated.projectorId,
          validated.projectorVersion,
          validated.sourceTailDigest,
          validated.stateDigest,
          stateJson,
          recordedAt,
        );
    } catch (error) {
      if (isSqliteUniqueConstraintError(error))
        throw duplicateCheckpointError();
      throw error;
    }
  }

  /**
   * Whether `record` would collide: a row already holds this checkpoint id
   * or this identity tuple (the table's two uniqueness constraints).
   * Writes nothing, so a caller can learn a write's fate before making it.
   */
  public occupiesSlot(
    checkpointId: string,
    identity: Pick<
      IReplayCheckpointMetadata,
      | 'streamId'
      | 'branchId'
      | 'projectorId'
      | 'projectorVersion'
      | 'schemaPipelineFingerprint'
      | 'revision'
    >,
  ): boolean {
    return (
      this.db
        .prepare(
          `SELECT 1 FROM replay_checkpoints
            WHERE checkpoint_id = ?
               OR (stream_id = ? AND branch_id = ? AND projector_id = ?
                   AND projector_version = ? AND schema_pipeline_fingerprint = ?
                   AND revision = ?)
            LIMIT 1`,
        )
        .get(
          checkpointId,
          identity.streamId,
          identity.branchId,
          identity.projectorId,
          identity.projectorVersion,
          identity.schemaPipelineFingerprint,
          identity.revision,
        ) !== undefined
    );
  }

  /** Explicit disposal of one cache row. Never touches the journal. */
  public discard(checkpointId: string): void {
    this.db
      .prepare(`DELETE FROM replay_checkpoints WHERE checkpoint_id = ?`)
      .run(checkpointId);
  }

  /**
   * Selects the newest fully-written, digest-true, compatible
   * checkpoint at or below `throughRevision`, or full replay. Corrupt
   * and incompatible rows are skipped (reported by id) - a corrupt
   * cache can only cost acceleration, never correctness.
   */
  public selectRecoveryBase(
    expected: IReplayCheckpointExpectation & {
      readonly sourceTailDigest: string;
    },
    throughRevision?: number,
  ): ReplayCheckpointRecoveryBase {
    return this.selectMatchingRecoveryBase(
      expected,
      throughRevision === undefined
        ? { kind: 'all' }
        : { kind: 'through', revision: throughRevision },
    );
  }

  /**
   * Selects the fully-written, digest-true, compatible checkpoint at
   * exactly `revision`, or full replay. Shares the exact same metadata
   * validation, compatibility evaluation, and state-digest verification
   * as `selectRecoveryBase` without scanning earlier revisions.
   */
  public selectRecoveryBaseAtRevision(
    expected: IReplayCheckpointExpectation & {
      readonly sourceTailDigest: string;
    },
    revision: number,
  ): ReplayCheckpointRecoveryBase {
    return this.selectMatchingRecoveryBase(expected, {
      kind: 'exact',
      revision,
    });
  }

  private selectMatchingRecoveryBase(
    expected: IReplayCheckpointExpectation & {
      readonly sourceTailDigest: string;
    },
    revisionFilter: RevisionFilter,
  ): ReplayCheckpointRecoveryBase {
    const revisionClause =
      revisionFilter.kind === 'all'
        ? ''
        : revisionFilter.kind === 'through'
          ? ' AND revision <= ?'
          : ' AND revision = ?';
    const parameters: unknown[] = [
      expected.streamId,
      expected.branchId,
      expected.projectorId,
      expected.projectorVersion,
      expected.schemaPipelineFingerprint,
    ];
    if (revisionFilter.kind !== 'all') parameters.push(revisionFilter.revision);
    const rows = this.db
      .prepare(
        `SELECT ${METADATA_COLUMNS} FROM replay_checkpoints
         WHERE stream_id = ? AND branch_id = ? AND projector_id = ?
           AND projector_version = ? AND schema_pipeline_fingerprint = ?${revisionClause}
         ORDER BY revision DESC`,
      )
      .all(...parameters) as ICheckpointMetadataRow[];

    const skipped: string[] = [];
    for (const row of rows) {
      const metadata = this.validateMetadata(row);
      if (metadata === null) {
        skipped.push(row.checkpoint_id);
        continue;
      }
      // Check metadata & caller's journal-derived source-tail digest
      // compatibility BEFORE loading/parsing/hashing state_json so
      // stale rows skip payload work. State bytes are NEVER trusted
      // until `hydrateVerifiedState` proves they hash to `stateDigest`.
      const verdict = evaluateReplayCheckpointCompatibility(metadata, {
        ...expected,
        stateDigest: metadata.stateDigest,
      });
      if (!verdict.compatible || !verdict.digestsVerified) {
        skipped.push(row.checkpoint_id);
        continue;
      }
      const recorded = this.hydrateVerifiedState(row.checkpoint_id, metadata);
      if (recorded === null) {
        skipped.push(row.checkpoint_id);
        continue;
      }
      return Object.freeze({
        kind: 'checkpoint',
        checkpoint: recorded,
        skippedCheckpointIds: Object.freeze(skipped),
      });
    }
    return Object.freeze({
      kind: 'full-replay',
      skippedCheckpointIds: Object.freeze(skipped),
    });
  }

  /**
   * Validates stored metadata columns, returning null when the metadata
   * fails validation so selection classifies the row as corrupt and
   * skips it without aborting.
   */
  private validateMetadata(
    row: ICheckpointMetadataRow,
  ): IReplayCheckpointMetadata | null {
    try {
      return createReplayCheckpointMetadata({
        streamId: row.stream_id,
        branchId: row.branch_id,
        revision: row.revision,
        schemaPipelineFingerprint: row.schema_pipeline_fingerprint,
        projectorId: row.projector_id,
        projectorVersion: row.projector_version,
        sourceTailDigest: row.source_tail_digest,
        stateDigest: row.state_digest,
      });
    } catch {
      return null;
    }
  }

  /**
   * Loads and verifies the cached state bytes for one metadata-compatible
   * row, returning null when the stored bytes are missing, unparseable,
   * non-canonicalizable, or do not hash to the stored digest.
   */
  private hydrateVerifiedState(
    checkpointId: string,
    metadata: IReplayCheckpointMetadata,
  ): IRecordedReplayCheckpoint | null {
    // One guard around the WHOLE body: reading the payload, JSON.parse,
    // and the canonicalizing digest (which throws on non-JCS values like
    // lone surrogates) all classify the row as corrupt on failure - a
    // corrupt cache row may only cost acceleration, never abort selection.
    try {
      const blob = this.db
        .prepare(
          `SELECT state_json FROM replay_checkpoints WHERE checkpoint_id = ?`,
        )
        .get(checkpointId) as { readonly state_json: string } | undefined;
      if (blob === undefined) return null;
      const parsedState: unknown = JSON.parse(blob.state_json);
      if (digestReplayCheckpointState(parsedState) !== metadata.stateDigest)
        return null;
      return Object.freeze({
        checkpointId,
        metadata,
        stateJson: blob.state_json,
      });
    } catch {
      return null;
    }
  }
}
