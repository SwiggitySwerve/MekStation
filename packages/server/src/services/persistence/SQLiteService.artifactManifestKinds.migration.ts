/**
 * SQLite cannot change a check in place, so the entries table is rebuilt from its
 * stored DDL and the old rows stay.
 */

import type Database from 'better-sqlite3';

import type { EventHistoryArtifactKind } from '@/lib/events/journal/EventHistoryArtifactTypes';

import { keepTriggersAndIndexes, rebuildTable, tableSql } from './sqliteSchema';

const TABLE = 'event_history_artifact_manifest_entries';

const OLD_KIND_IN =
  "artifact_kind IN ('replay', 'export', 'checkpoint', 'projection')";

export const EVENT_HISTORY_ARTIFACT_KINDS = Object.keys({
  replay: true,
  export: true,
  checkpoint: true,
  projection: true,
  scenario: true,
  encounter: true,
  salvage: true,
  contract: true,
  'external-effect': true,
} satisfies Record<EventHistoryArtifactKind, true>);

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
