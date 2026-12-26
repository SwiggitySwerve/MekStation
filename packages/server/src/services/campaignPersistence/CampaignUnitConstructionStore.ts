/**
 * Immutable construction assigned to a campaign roster unit.
 *
 * The owner of `campaign_unit_construction` (migration 36). Each roster
 * unit keeps the exact JSON bytes of the design it received, with the
 * design reference, its source and, for a custom design, the pinned
 * version. Later edits or pruning of the source design cannot reach it.
 *
 * - Only a unit without an assignment or a copy reads as null.
 * - Every read recomputes the sha256 over identity, version and bytes;
 *   a mismatch throws `corrupt` rather than handing back altered bytes.
 * - Writing the same record again is a no-op; any other record for a
 *   recorded unit throws `conflict`.
 * - Only a finished refit replaces a unit's copy, with the copy held for its
 *   order (`captureAssignedConstructions.ts`). A replaced built-in copy is kept,
 *   because earlier battles record only its digest.
 *
 * The caller supplies the SQLite handle (its own transaction included);
 * this module never opens or looks up another.
 */

import type Database from 'better-sqlite3';

import { createHash } from 'node:crypto';

import type { AssignedDesignUnit } from '@/types/campaign/AssignedDesign';
import type { RosterUnitSource } from '@/types/campaign/RosterUnitSource';

import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { logger } from '@/utils/logger';

export interface ICampaignUnitConstruction {
  readonly campaignId: string;
  readonly unitId: string;
  readonly unitRef: string;
  readonly unitSource: RosterUnitSource;
  /** Pinned custom design version; absent for a canonical design. */
  readonly sourceVersion?: number;
  /** The exact JSON bytes the roster unit received. */
  readonly data: string;
}

export type CampaignUnitConstructionErrorCode =
  | 'invalid'
  | 'conflict'
  | 'corrupt';

export class CampaignUnitConstructionError extends Error {
  constructor(
    readonly code: CampaignUnitConstructionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CampaignUnitConstructionError';
  }
}

interface IRow {
  readonly campaign_id: string;
  readonly unit_id: string;
  readonly unit_ref: string;
  readonly unit_source: string;
  readonly source_version: number | null;
  readonly data: string;
  readonly digest: string;
}

const DIGEST_DOMAIN = 'mekstation.campaign-unit-construction.v1';

/**
 * The JSON array framing keeps the fields unambiguous: `data` is a string
 * member, so no choice of ids can make two records hash alike.
 */
export function digestOf(record: ICampaignUnitConstruction): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        DIGEST_DOMAIN,
        record.campaignId,
        record.unitId,
        record.unitRef,
        record.unitSource,
        record.sourceVersion ?? null,
        record.data,
      ]),
      'utf8',
    )
    .digest('hex');
}

function invalid(key: string, reason: string): CampaignUnitConstructionError {
  return new CampaignUnitConstructionError(
    'invalid',
    `campaign unit construction ${key}: ${reason}`,
  );
}

function isNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function keyOf(campaignId: unknown, unitId: unknown): string {
  return `${String(campaignId)}/${String(unitId)}`;
}

/** Fail closed on anything the table or a later reader cannot trust. */
function assertValid(record: ICampaignUnitConstruction): void {
  const key = keyOf(record.campaignId, record.unitId);
  if (
    !isNonEmpty(record.campaignId) ||
    !isNonEmpty(record.unitId) ||
    !isNonEmpty(record.unitRef)
  ) {
    throw invalid(key, 'campaign, unit and design ids must be non-empty');
  }
  if (record.unitSource === 'canonical') {
    if (record.sourceVersion !== undefined) {
      throw invalid(key, 'a canonical design carries no source version');
    }
  } else if (record.unitSource === 'custom') {
    if (!isSavedDesignVersion(record.sourceVersion)) {
      throw invalid(key, 'a custom design needs a safe positive version');
    }
  } else {
    throw invalid(key, `unknown source ${String(record.unitSource)}`);
  }
  if (typeof record.data !== 'string') {
    throw invalid(key, 'data must be a JSON string');
  }
  // A lone surrogate would be stored as U+FFFD: not the bytes received.
  if (Buffer.from(record.data, 'utf8').toString('utf8') !== record.data) {
    throw invalid(key, 'data is not well-formed UTF-16');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(record.data);
  } catch {
    throw invalid(key, 'data is not JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw invalid(key, 'data is not a JSON object');
  }
}

function selectRow(
  db: Database.Database,
  campaignId: string,
  unitId: string,
): IRow | undefined {
  const row = db
    .prepare(
      `SELECT c.*, a.digest AS expected
         FROM (SELECT ? AS campaign_id, ? AS unit_id) k
         LEFT JOIN campaign_unit_assignment a USING (campaign_id, unit_id)
         LEFT JOIN campaign_unit_construction c USING (campaign_id, unit_id)`,
    )
    .get(campaignId, unitId) as IRow & { expected: string | null };
  if (row.expected === null && row.digest === null) return undefined;
  if (row.expected !== row.digest) {
    throw new CampaignUnitConstructionError(
      'corrupt',
      `campaign unit construction ${keyOf(campaignId, unitId)}: assignment or copy is missing or inconsistent`,
    );
  }
  return row;
}

/** The verified record for a row, or `corrupt` when it fails its digest. */
function toRecord(row: IRow): ICampaignUnitConstruction {
  const record: ICampaignUnitConstruction =
    row.source_version === null
      ? {
          campaignId: row.campaign_id,
          unitId: row.unit_id,
          unitRef: row.unit_ref,
          unitSource: row.unit_source as RosterUnitSource,
          data: row.data,
        }
      : {
          campaignId: row.campaign_id,
          unitId: row.unit_id,
          unitRef: row.unit_ref,
          unitSource: row.unit_source as RosterUnitSource,
          sourceVersion: row.source_version,
          data: row.data,
        };
  if (digestOf(record) !== row.digest) {
    throw new CampaignUnitConstructionError(
      'corrupt',
      `campaign unit construction ${keyOf(row.campaign_id, row.unit_id)}: stored row fails its digest`,
    );
  }
  return record;
}

export function matchesAssignment(
  record: ICampaignUnitConstruction,
  unit: AssignedDesignUnit,
): boolean {
  return (
    record.unitId === unit.unitId &&
    record.unitRef === unit.unitRef &&
    record.unitSource === (unit.unitSource ?? 'canonical') &&
    (record.unitSource === 'canonical' ||
      record.sourceVersion === unit.sourceVersion)
  );
}

function sameRecord(
  a: ICampaignUnitConstruction,
  b: ICampaignUnitConstruction,
): boolean {
  return matchesAssignment(a, b) && a.data === b.data;
}

/** The recorded construction, or null when this roster unit has none. */
export function readCampaignUnitConstruction(
  db: Database.Database,
  campaignId: string,
  unitId: string,
): ICampaignUnitConstruction | null {
  return readVerifiedAssignment(db, campaignId, unitId)?.record ?? null;
}

export function readVerifiedAssignment(
  db: Database.Database,
  campaignId: string,
  unitId: string,
): { record: ICampaignUnitConstruction; digest: string } | null {
  const row = selectRow(db, campaignId, unitId);
  return row === undefined
    ? null
    : { record: toRecord(row), digest: row.digest };
}

/**
 * Record the construction a roster unit received, once. A repeat of the
 * identical record is a no-op; anything else for that unit throws.
 */
export function writeCampaignUnitConstruction(
  db: Database.Database,
  record: ICampaignUnitConstruction,
): void {
  assertValid(record);
  db.transaction((): void => {
    const existing = selectRow(db, record.campaignId, record.unitId);
    if (existing !== undefined) {
      if (sameRecord(toRecord(existing), record)) return;
      throw new CampaignUnitConstructionError(
        'conflict',
        `campaign unit construction ${keyOf(record.campaignId, record.unitId)}: a different construction is already recorded`,
      );
    }
    const digest = digestOf(record);
    db.prepare(
      'INSERT INTO campaign_unit_assignment (campaign_id, unit_id, digest) VALUES (?, ?, ?)',
    ).run(record.campaignId, record.unitId, digest);
    db.prepare(
      `INSERT INTO campaign_unit_construction
         (campaign_id, unit_id, unit_ref, unit_source, source_version, data, digest)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      record.campaignId,
      record.unitId,
      record.unitRef,
      record.unitSource,
      record.sourceVersion ?? null,
      record.data,
      digest,
    );
  })();
}

/**
 * Plan once for the warning and the write. A later refit may have replaced
 * the original, so a fallback must match the assignment kept with the save.
 */
export function repairDesigns(
  db: Database.Database,
  campaignId: string,
  designs: Readonly<Record<string, readonly unknown[]>>,
  units: readonly AssignedDesignUnit[],
): {
  readonly records: readonly ICampaignUnitConstruction[];
  readonly missing: readonly string[];
} {
  // A damaged row can lose even its identity. Read both tables separately
  // so the intact assignment still identifies the copy to recover.
  const byUnit = (raw: readonly unknown[] | undefined) => {
    const indexed = new Map<string, IRow>();
    for (const row of (Array.isArray(raw) ? raw : []) as IRow[]) {
      if (isNonEmpty(row?.unit_id)) indexed.set(row.unit_id, row);
    }
    return indexed;
  };
  const rows = byUnit(designs.campaign_unit_construction);
  const expected = byUnit(designs.campaign_unit_assignment);
  const records: ICampaignUnitConstruction[] = [];
  const missing: string[] = [];
  // The saved roster still names its design if both evidence tables were lost.
  const assigned = new Map(
    units.filter((unit) => unit.unitRef).map((unit) => [unit.unitId, unit]),
  );
  for (const unitId of new Set([
    ...expected.keys(),
    ...rows.keys(),
    ...assigned.keys(),
  ])) {
    const row = rows.get(unitId);
    const unit = assigned.get(unitId);
    const digest = expected.get(unitId)?.digest ?? row?.digest;
    const matchesRoster = (record: ICampaignUnitConstruction) =>
      !unit || matchesAssignment(record, unit);
    if (row && row.campaign_id === campaignId && row.digest === digest) {
      try {
        const record = toRecord(row);
        assertValid(record);
        if (matchesRoster(record)) {
          records.push(record);
          continue;
        }
      } catch (error) {
        logger.warn('[CampaignRepair] a kept design was damaged', error);
      }
    }
    try {
      const original = readVerifiedAssignment(db, campaignId, unitId);
      if (
        original &&
        matchesRoster(original.record) &&
        (digest !== undefined ? original.digest === digest : !!unit)
      ) {
        assertValid(original.record);
        records.push(original.record);
        continue;
      }
    } catch (error) {
      if (!(error instanceof CampaignUnitConstructionError)) throw error;
    }
    missing.push(unitId);
  }
  return { records, missing };
}

/** Where a unit's built-in copy stays after a refit replaced it. */
const replacedId = (unitId: string): string => `before-refit:${unitId}`;

/**
 * Move a unit's built-in copy aside for the battles that recorded it. A custom
 * copy is not kept: a battle holds its own snapshot of a custom design.
 */
export function keepReplacedConstruction(
  db: Database.Database,
  record: ICampaignUnitConstruction,
): void {
  if (record.unitSource !== 'canonical') return;
  writeCampaignUnitConstruction(db, {
    ...record,
    unitId: replacedId(record.unitId),
  });
}

/** The copy kept from before the unit's refit, under the unit's own id. */
export function readReplacedConstruction(
  db: Database.Database,
  campaignId: string,
  unitId: string,
): ICampaignUnitConstruction | null {
  const kept = readCampaignUnitConstruction(db, campaignId, replacedId(unitId));
  return kept && { ...kept, unitId };
}

/** Remove one recorded construction, with its assignment. */
export function deleteCampaignUnitConstruction(
  db: Database.Database,
  campaignId: string,
  unitId: string,
): void {
  db.transaction(() => {
    for (const table of [
      'campaign_unit_construction',
      'campaign_unit_assignment',
    ])
      db.prepare(
        `DELETE FROM ${table} WHERE campaign_id = ? AND unit_id = ?`,
      ).run(campaignId, unitId);
  })();
}

/** Remove every recorded construction for a campaign. */
export function deleteCampaignUnitConstructions(
  db: Database.Database,
  campaignId: string,
): void {
  db.transaction(() => {
    db.prepare(
      'DELETE FROM campaign_unit_construction WHERE campaign_id = ?',
    ).run(campaignId);
    db.prepare(
      'DELETE FROM campaign_unit_assignment WHERE campaign_id = ?',
    ).run(campaignId);
  })();
}
