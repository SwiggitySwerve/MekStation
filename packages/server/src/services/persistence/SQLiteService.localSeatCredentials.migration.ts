import { nonempty, safeIntegerRange } from './migrationChecks';

/**
 * Keys of the local guest seats; only the password-encrypted key is stored. The
 * generation goes up with each change and fences a mint begun earlier. Failures
 * are stored so a restart does not reopen guessing, and operation rows make
 * retries safe. Integer columns check `typeof` because INTEGER affinity keeps
 * non-numeric text.
 */

const SEAT_IDS = "('local-seat-1', 'local-seat-2')";

export const LOCAL_SEAT_CREDENTIALS_MIGRATION = {
  version: 33,
  name: 'local_seat_credentials_schema',
  up: `
    CREATE TABLE IF NOT EXISTS local_seat_credentials (
      seat_id TEXT PRIMARY KEY NOT NULL CHECK (seat_id IN ${SEAT_IDS}),
      label TEXT NOT NULL CHECK (${nonempty('label')} AND length(label) <= 64),
      public_key TEXT NOT NULL CHECK (${nonempty('public_key')}),
      encrypted_private_key TEXT NOT NULL CHECK (
        json_valid(encrypted_private_key)
        AND json_type(encrypted_private_key) IS 'object'
        AND json_type(encrypted_private_key, '$.ciphertext') IS 'text'
        AND json_type(encrypted_private_key, '$.iv') IS 'text'
        AND json_type(encrypted_private_key, '$.salt') IS 'text'
        AND json_type(encrypted_private_key, '$.algorithm') IS 'text'
        AND length(json_extract(encrypted_private_key, '$.ciphertext')) > 0
        AND length(json_extract(encrypted_private_key, '$.iv')) > 0
        AND length(json_extract(encrypted_private_key, '$.salt')) > 0
        AND json_remove(encrypted_private_key,
          '$.ciphertext', '$.iv', '$.salt', '$.algorithm') IS '{}'
      ),
      generation INTEGER NOT NULL CHECK (${safeIntegerRange('generation', 1)}),
      revoked_at TEXT CHECK (revoked_at IS NULL OR ${nonempty('revoked_at')}),
      failed_attempts INTEGER NOT NULL DEFAULT 0
        CHECK (${safeIntegerRange('failed_attempts', 0)}),
      locked_until_ms INTEGER NOT NULL DEFAULT 0
        CHECK (${safeIntegerRange('locked_until_ms', 0)}),
      updated_at TEXT NOT NULL CHECK (${nonempty('updated_at')})
    );

    CREATE TABLE IF NOT EXISTS local_seat_credential_operations (
      operation_id TEXT PRIMARY KEY NOT NULL
        CHECK (${nonempty('operation_id')} AND length(operation_id) <= 128),
      seat_id TEXT NOT NULL CHECK (seat_id IN ${SEAT_IDS}),
      kind TEXT NOT NULL CHECK (kind IN ('provision', 'revoke')),
      fingerprint TEXT NOT NULL
        CHECK (length(fingerprint) = 64 AND fingerprint NOT GLOB '*[^0-9a-f]*'),
      result_generation INTEGER NOT NULL
        CHECK (${safeIntegerRange('result_generation', 1)}),
      created_at TEXT NOT NULL CHECK (${nonempty('created_at')})
    );

    CREATE UNIQUE INDEX IF NOT EXISTS local_seat_credential_operations_seat_generation
      ON local_seat_credential_operations (seat_id, result_generation);
  `,
};
