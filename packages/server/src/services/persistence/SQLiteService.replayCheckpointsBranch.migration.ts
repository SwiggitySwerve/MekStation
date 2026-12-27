import type Database from 'better-sqlite3';

import { keepTriggersAndIndexes, rebuildTable, tableSql } from './sqliteSchema';

/**
 * Accepts any branch name, as the journal does since migration 26: a rewound
 * stream needs its own branch checkpoints. No table refers to this one, so
 * nothing is set aside; DDL and trigger come from the stored text.
 */

const OLD_CHECK = "CHECK (branch_id = 'root')";
const NEW_CHECK = 'CHECK (length(trim(branch_id)) > 0)';

const TABLE = 'replay_checkpoints';

export const REPLAY_CHECKPOINTS_BRANCH_MIGRATION = {
  version: 27,
  name: 'replay_checkpoints_branch_pin_lift',
  up: (db: Database.Database): void => {
    // Idempotent: a re-run after a lost migrations record must not fail.
    if (!tableSql(db, TABLE).includes(OLD_CHECK)) return;

    const restore = keepTriggersAndIndexes(db, TABLE);
    rebuildTable(db, TABLE, `${TABLE}__branch27`, OLD_CHECK, NEW_CHECK);
    restore();
  },
};
