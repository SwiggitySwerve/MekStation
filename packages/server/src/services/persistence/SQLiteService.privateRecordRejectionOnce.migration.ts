/**
 * One rejection detail per command: only rejection details are unique per command
 * and need one. No UPDATE guard, since erasing must keep working.
 */
export const PRIVATE_RECORD_REJECTION_ONCE_MIGRATION = {
  version: 29,
  name: 'private_record_rejection_detail_once',
  up: `
    CREATE UNIQUE INDEX IF NOT EXISTS idx_private_record_rejection_detail
      ON private_record (campaign_session_id, command_id)
      WHERE record_kind = 'rejection-detail';

    CREATE TRIGGER IF NOT EXISTS private_record_rejection_detail_requires_command
      BEFORE INSERT ON private_record
      WHEN NEW.record_kind = 'rejection-detail'
        AND (NEW.command_id IS NULL OR length(trim(NEW.command_id)) = 0)
      BEGIN
        SELECT RAISE(ABORT, 'rejection-detail rows require a nonempty command_id');
      END;
  `,
};
