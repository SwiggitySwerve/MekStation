import { hex32, nonempty } from './migrationChecks';

/** Scopes are pinned too, so a holder cannot widen a grant. */
const identityUnchanged = [
  'OLD.grant_id = NEW.grant_id',
  'OLD.campaign_id = NEW.campaign_id',
  'OLD.participant_id = NEW.participant_id',
  'OLD.issuer_public_key = NEW.issuer_public_key',
  'OLD.scopes = NEW.scopes',
  'OLD.issued_at = NEW.issued_at',
  'OLD.expires_at = NEW.expires_at',
  'OLD.created_at = NEW.created_at',
].join('\n      AND ');

/**
 * Source-instance campaign grants. `scopes` is the canonical JSON array the grant
 * token signs. A grant may be revoked once: the first revocation stands and a
 * second is refused. Rows are never deleted.
 */
export const CAMPAIGN_GRANTS_MIGRATION = {
  version: 14,
  name: 'campaign_grants_schema',
  up: `
    CREATE TABLE IF NOT EXISTS campaign_grant (
      grant_id TEXT PRIMARY KEY NOT NULL CHECK (${hex32('grant_id')}),
      campaign_id TEXT NOT NULL CHECK (${nonempty('campaign_id')}),
      participant_id TEXT NOT NULL CHECK (${nonempty('participant_id')}),
      -- The issuing identity's Ed25519 public key, pinned at issue time.
      -- Verification checks a presented token against THIS key, never
      -- against a key the token carries: an unbound trust anchor would
      -- reduce the whole grant to a bearer secret, since anyone holding
      -- a grant id could sign with their own keypair and pass.
      issuer_public_key TEXT NOT NULL CHECK (${nonempty('issuer_public_key')}),
      scopes TEXT NOT NULL CHECK (
        json_valid(scopes)
        AND json_array_length(scopes) >= 1
      ),
      issued_at TEXT NOT NULL CHECK (${nonempty('issued_at')}),
      expires_at TEXT NOT NULL CHECK (
        ${nonempty('expires_at')}
        AND expires_at > issued_at
      ),
      revoked_at TEXT CHECK (
        revoked_at IS NULL OR ${nonempty('revoked_at')}
      ),
      created_at TEXT NOT NULL CHECK (${nonempty('created_at')})
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_grant_campaign_id
      ON campaign_grant (campaign_id);

    CREATE TRIGGER IF NOT EXISTS campaign_grant_insert_active
      BEFORE INSERT ON campaign_grant
      WHEN NEW.revoked_at IS NOT NULL
      BEGIN
        SELECT RAISE(ABORT, 'campaign_grant inserts must be active; revoke is a later UPDATE');
      END;

    CREATE TRIGGER IF NOT EXISTS campaign_grant_no_delete
      BEFORE DELETE ON campaign_grant
      BEGIN
        SELECT RAISE(ABORT, 'campaign_grant rows are audit facts and may not be deleted');
      END;

    CREATE TRIGGER IF NOT EXISTS campaign_grant_revoke_only
      BEFORE UPDATE ON campaign_grant
      WHEN NOT (
        OLD.revoked_at IS NULL
        AND NEW.revoked_at IS NOT NULL
        AND length(trim(NEW.revoked_at)) > 0
        AND ${identityUnchanged}
      )
      BEGIN
        SELECT RAISE(ABORT, 'campaign_grant updates may only revoke an active grant; identity columns are immutable');
      END;
  `,
};
