/**
 * Adds an index and a second update guard; both repeat what version 11 enforces.
 * Version 11 is untouched, and the guard shares its condition text.
 */
import { actionAuditIdentityUnchanged } from './SQLiteService.actionAudit.migration';

export const ACTION_AUDIT_SESSION_IDENTITY_MIGRATION = {
  version: 28,
  name: 'action_audit_session_command_identity',
  up: `
    CREATE UNIQUE INDEX IF NOT EXISTS idx_action_audit_session_command
      ON action_audit (campaign_session_id, command_id);

    CREATE TRIGGER IF NOT EXISTS action_audit_no_update
      BEFORE UPDATE ON action_audit
      WHEN NOT (
        OLD.lifecycle_state = 'accepted'
        AND NEW.lifecycle_state = 'published'
        AND OLD.published_receipt_id IS NULL
        AND NEW.published_receipt_id IS NOT NULL
        AND length(trim(NEW.published_receipt_id)) > 0
        AND ${actionAuditIdentityUnchanged}
      )
      BEGIN
        SELECT RAISE(ABORT, 'action_audit rows are append-once; only accepted may stamp published once');
      END;
  `,
};
