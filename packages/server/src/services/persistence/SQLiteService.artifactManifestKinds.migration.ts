/**
 * Widen the artifact-manifest kind CHECK (umbrella 16.4-a).
 *
 * Migration 25 stored four combat kinds. Campaign rewind now has real
 * identities to seal — scenario drafts, encounters, salvage rolls,
 * contracts, and unprojected time-cascade refs — and SQLite cannot
 * ALTER a CHECK in place. This rebuilds the entries table from its
 * stored DDL (copy, drop, rename) so existing combat rows stay and
 * unknown kinds stay refused.
 *
 * Version 30 is contiguous after 29: the ledger suite pins the head
 * by exact number, so a hole would fail COUNT(*) = MAX(version).
 */

import type Database from 'better-sqlite3';

import type { EventHistoryArtifactKind } from '@/lib/events/journal/EventHistoryArtifactTypes';

import { keepTriggersAndIndexes, rebuildTable, tableSql } from './sqliteSchema';

const TABLE = 'event_history_artifact_manifest_entries';

const OLD_KIND_IN =
  "artifact_kind IN ('replay', 'export', 'checkpoint', 'projection')";

/**
 * Closed kind set an activation may invalidate. Combat four stay;
 * the five campaign kinds are the identities that already exist.
 */
export const EVENT_HISTORY_ARTIFACT_KINDS = [
  'replay',
  'export',
  'checkpoint',
  'projection',
  'scenario',
  'encounter',
  'salvage',
  'contract',
  'external-effect',
] as const satisfies readonly EventHistoryArtifactKind[];

export type EventHistoryArtifactKindName =
  (typeof EVENT_HISTORY_ARTIFACT_KINDS)[number];

/**
 * LAW-40 pin: a kind added to the union without a pin member is a
 * compile error, so the CHECK list and the TypeScript set cannot drift
 * by forgetting one.
 */
export const EVENT_HISTORY_ARTIFACT_KIND_PIN: Record<
  EventHistoryArtifactKindName,
  true
> = {
  replay: true,
  export: true,
  checkpoint: true,
  projection: true,
  scenario: true,
  encounter: true,
  salvage: true,
  contract: true,
  'external-effect': true,
} satisfies Record<EventHistoryArtifactKind, true>;

const NEW_KIND_IN = `artifact_kind IN (${EVENT_HISTORY_ARTIFACT_KINDS.map(
  (kind) => `'${kind}'`,
).join(', ')})`;

export const EVENT_HISTORY_ARTIFACT_MANIFEST_KINDS_MIGRATION = {
  version: 30,
  name: 'event_history_artifact_manifest_campaign_kinds',
  up: (db: Database.Database): void => {
    // Re-apply after a lost record must not rebuild twice.
    if (!tableSql(db, TABLE).includes(OLD_KIND_IN)) return;

    const restore = keepTriggersAndIndexes(db, TABLE);
    rebuildTable(db, TABLE, `${TABLE}__kinds30`, OLD_KIND_IN, NEW_KIND_IN);
    restore();
  },
};
